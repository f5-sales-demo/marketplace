import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import type { CePlatformService } from '../../../platform/src/ce/service';
import type { InstalledGcpCleanupExecution } from '../../../terraform/src/installed-cleanup-service';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from '../../../terraform/src/original-input-monitor';
import type { CaptureCleanupInspection, Deployment } from '../../../terraform/src/runner';
import type { CeTerraformService, TerraformSession } from '../../../terraform/src/service';
import { withFinalCheck, withTerraformSession } from '../../../terraform/src/session-lifetime';
import { type GcloudExecApi, GcloudExecError } from '../gcloud/exec';
import type { GcpDeploymentSources } from './deployment-review';
import { fingerprint } from './discovery';
import { retainInitialGcpPlanFailure } from './initial-plan-diagnostics';
import { assertInitialGcpQualificationScope } from './initial-qualification';
import {
  openInitialGcpAppliedCleanupRuntime,
  resumeInitialGcpAppliedCleanupRuntime,
} from './initial-qualification-applied-cleanup';
import { applyInitialGcpQualification, readInitialGcpQualificationReview } from './initial-qualification-apply';
import {
  openInitialGcpCapturedCleanupRuntime,
  openInitialGcpClosedCleanupRuntime,
  resumeInitialGcpCapturedCleanupRuntime,
  resumeInitialGcpClosedCleanupRuntime,
} from './initial-qualification-captured-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from './initial-qualification-cleanup';
import { readInitialGcpCleanupAuthority } from './initial-qualification-cleanup-origin';
import type { InitialGcpQualificationRuntime } from './initial-qualification-plan';
import { runInitialGcpUnsubmittedCleanup } from './initial-unsubmitted-cleanup';
import { GcpTerraformSetupRequired } from './runtime-prerequisites';
import type { GcpCeIntent } from './types';

export interface InitialGcpWorkflowRequest {
  phase: 'apply' | 'cleanup-plan' | 'cleanup-apply';
  project: string;
  region: string;
  deploymentName: string;
  platformContext: string;
  engine?: 'native' | 'terraform';
  intent: GcpCeIntent;
  approvedPlanHash?: string;
}
interface Services {
  platform(): Promise<CePlatformService>;
  api(): GcloudExecApi;
  terraform(signal?: AbortSignal): Promise<CeTerraformService>;
  sources(intent: GcpCeIntent, signal?: AbortSignal): Promise<GcpDeploymentSources>;
  runtime(intent: GcpCeIntent, signal?: AbortSignal): Promise<InitialGcpQualificationRuntime>;
  onApplyRequested?(): void;
}
export class InitialGcpWorkflowUnavailable extends Error {
  constructor(readonly required: readonly string[]) {
    super('Installed original initial execution or cleanup evidence unavailable');
  }
}
export const INITIAL_GCP_APPLY_STAGES = ['platform-sources', 'terraform-runtime', 'apply-controller'] as const;
export class InitialGcpApplyFailure extends Error {
  readonly code = 'initial_apply_execution_unavailable';
  readonly phase = 'apply';
  constructor(
    readonly stage: (typeof INITIAL_GCP_APPLY_STAGES)[number],
    original: unknown,
    readonly failureEvidence: CeImmutableRecord,
  ) {
    super(original instanceof Error ? original.message : 'Original initial apply failed', { cause: original });
  }
}
export class InitialGcpCleanupFailure extends Error {
  readonly code = 'initial_cleanup_execution_unavailable';
  constructor(
    readonly phase: 'cleanup-plan' | 'cleanup-apply',
    original: unknown,
    readonly failureEvidence: CeImmutableRecord,
  ) {
    super(original instanceof Error ? original.message : 'Original initial cleanup failed', { cause: original });
  }
}
const hash = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
async function optional<T>(store: InitialGcpQualificationRuntime['store'], name: string): Promise<T | undefined> {
  try {
    return (await store.read(name)) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
function bindApply(session: TerraformSession, notify: () => void): TerraformSession {
  const apply = session.apply.bind(session);
  return Object.freeze({
    ...session,
    apply: async (...args: Parameters<TerraformSession['apply']>) => {
      notify();
      return apply(...args);
    },
  });
}
/** Registered-tool implementation; all service/runtime functions are selected by
 * the installed server, never conversational arguments. Source authorization and
 * exact original resource checks remain in the shared reviewed controllers. */
export function createInitialGcpQualificationWorkflow(services: Services) {
  const platformFor = services.platform.bind(services),
    apiFor = services.api.bind(services),
    terraformFor = services.terraform.bind(services),
    sourcesFor = services.sources.bind(services),
    runtimeFor = services.runtime.bind(services),
    notify = services.onApplyRequested?.bind(services) ?? (() => {});
  return async (request: InitialGcpWorkflowRequest, signal?: AbortSignal): Promise<Record<string, unknown>> => {
    const input = structuredClone(request),
      intent = input.intent;
    signal?.throwIfAborted();
    if (!['apply', 'cleanup-plan', 'cleanup-apply'].includes(input.phase))
      throw new Error('Invalid initial workflow operation');
    if (input.engine !== 'terraform' || intent?.engine !== 'terraform')
      throw new Error('Initial execution requires explicit owning Terraform engine');
    assertInitialGcpQualificationScope(intent);
    if (
      input.project !== intent.project ||
      input.region !== intent.region ||
      input.deploymentName !== intent.deploymentName ||
      input.platformContext !== intent.platformContext
    )
      throw new Error('Initial execution request and intent scope differ');
    if (input.phase !== 'cleanup-plan' && !/^sha256:[a-f0-9]{64}$/.test(input.approvedPlanHash ?? ''))
      throw new Error('Exact reviewed initial plan approval required');
    const platform = await platformFor(),
      api = apiFor(),
      terraform = await terraformFor(signal);
    if (!terraform.openGcpCleanupExecution || !terraform.resumeGcpCleanupExecution || !terraform.bindGcpCaptureAccess)
      throw new InitialGcpWorkflowUnavailable([
        'installed original reader/cleanup session capabilities',
        'xcsh plugin upgrade terraform',
        'xcsh plugin setup terraform',
      ]);
    const openCleanup = terraform.openGcpCleanupExecution.bind(terraform),
      resumeCleanup = terraform.resumeGcpCleanupExecution.bind(terraform);
    const owner = {
      provider: 'gcp' as const,
      engine: 'terraform' as const,
      account: intent.project,
      region: intent.region,
      deploymentId: intent.deploymentName,
    };
    const store = await platform.storage(owner);
    const check = async () => {
      signal?.throwIfAborted();
      const current = await platform.storage(owner);
      if (current.directory !== store.directory || fingerprint(current.owner) !== fingerprint(owner))
        throw new Error('Original initial workflow storage differs');
      await store.verify();
      const saved = (await store.read('gcp-terraform-input-identity.json')) as {
        intent: unknown;
        intentFingerprint: string;
        platformContext: string;
      };
      if (
        saved.intentFingerprint !== fingerprint(intent) ||
        fingerprint(saved.intent) !== fingerprint(intent) ||
        saved.platformContext !== intent.platformContext
      )
        throw new Error('Original initial workflow stored intent differs');
    };
    await check();
    const authorization = await optional<CeImmutableRecord>(store, 'gcp-initial-authorization-source.json');
    let originalHash: string;
    if (input.phase === 'apply') originalHash = input.approvedPlanHash as string;
    else {
      if (!authorization)
        throw new InitialGcpWorkflowUnavailable([
          'original consumed initial deployment authority',
          'original closed executor/reader evidence',
        ]);
      const data = JSON.parse((await store.readImmutableBytes(authorization)).toString());
      originalHash = data.planHash;
      if (!/^sha256:[a-f0-9]{64}$/.test(originalHash ?? ''))
        throw new Error('Original initial authority plan identity missing');
    }
    const reviewRecord = (await store.read(
      `gcp-initial-review-source-${originalHash.slice(7)}.json`,
    )) as CeImmutableRecord;
    const review = await readInitialGcpQualificationReview({ store }, intent, reviewRecord, originalHash);
    if (input.phase === 'apply') {
      if (authorization) {
        await readInitialGcpCleanupAuthority({
          runtime: { store },
          intent,
          review: reviewRecord,
          approvedPlanHash: originalHash,
        });
        const applied = await optional<CeImmutableRecord>(store, 'gcp-initial-applied-source-reference.json');
        const captured = await optional<CeImmutableRecord>(store, 'gcp-initial-captured-source-reference.json');
        const closed = await optional<CeImmutableRecord>(store, 'gcp-initial-closed-source-reference.json');
        const unsubmitted = await optional<CeImmutableRecord>(store, 'gcp-initial-unsubmitted-source-reference.json');
        const unreleased = await optional<CeImmutableRecord>(store, 'gcp-initial-unreleased-source-reference.json');
        if ([applied, captured, closed, unsubmitted, unreleased].filter(Boolean).length > 1)
          throw new Error('Ambiguous original initial cleanup source');
        if (!applied && !captured && !closed && !unsubmitted && !unreleased) {
          const path = join(store.directory, intent.deploymentName, 'plan-receipt.json');
          const file = await readOwnedInstalledInput(path, 65536);
          const monitor = await monitorOriginalInputs({ checkpoint: file.binding });
          try {
            const journal = JSON.parse(file.bytes.toString());
            if (
              !['applying', 'applied'].includes(journal.state) ||
              fingerprint(journal.receipt) !== fingerprint(review.savedPlan)
            )
              throw new Error('Original initial submitted checkpoint differs');
            await monitor.assertOriginal();
            await check();
            return {
              state: 'original-submission-inspected',
              checkpoint: { state: journal.state, planSha256: review.savedPlan.planSha256 },
              executionSubmitted: false,
              resumeRequired: true,
              publicationQualified: false,
            };
          } finally {
            monitor.close();
          }
        }
        await check();
        return {
          state: 'original-submission-retained',
          executionSubmitted: false,
          resumeRequired: true,
          cleanupRequired: true,
          publicationQualified: false,
        };
      }
      const age = Date.now() - Date.parse(review.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000)
        throw new Error('Original initial qualification review is stale');
      let stage: (typeof INITIAL_GCP_APPLY_STAGES)[number] = 'platform-sources';
      try {
        const sources = await sourcesFor(intent, signal);
        stage = 'terraform-runtime';
        const runtime = await runtimeFor(intent, signal);
        stage = 'apply-controller';
        const session = bindApply(runtime.session, notify);
        const selected = { ...runtime, session };
        return await withTerraformSession(session, async () => {
          await check();
          return applyInitialGcpQualification(selected, intent, reviewRecord, originalHash, sources, signal);
        });
      } catch (error) {
        if (
          error instanceof InitialGcpWorkflowUnavailable ||
          error instanceof GcpTerraformSetupRequired ||
          error instanceof GcloudExecError
        )
          throw error;
        let failureEvidence: CeImmutableRecord;
        try {
          failureEvidence = await retainInitialGcpPlanFailure(store, error, fingerprint(intent), {
            phase: 'apply',
            stage,
          });
        } catch (persistence) {
          throw new AggregateError(
            [error, persistence],
            'Original initial apply failure and private evidence persistence failed',
          );
        }
        throw new InitialGcpApplyFailure(stage, error, failureEvidence);
      }
    }
    const directory = join(store.directory, intent.deploymentName);
    const files: Record<string, Awaited<ReturnType<typeof readOwnedInstalledInput>>> = await (async () => {
      try {
        return Object.fromEntries(
          await Promise.all(
            [
              'deployment.json',
              'main.tf.json',
              '.terraform.lock.hcl',
              'deployment.tfrc',
              'plan-receipt.json',
              'saved.tfplan',
            ].map(async (name) => [
              name,
              await readOwnedInstalledInput(
                join(directory, name),
                name === 'saved.tfplan' || name === 'terraform.tfstate' || name === 'main.tf.json'
                  ? 16 * 1024 * 1024
                  : 65536,
              ),
            ]),
          ),
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
          throw new InitialGcpWorkflowUnavailable([
            'original saved create/state and closed reader evidence',
            'independent 21-resource outcome reconciliation',
          ]);
        throw error;
      }
    })();
    const stateFile = await readOwnedInstalledInput(join(directory, 'terraform.tfstate'), 16 * 1024 * 1024).catch(
      (error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      },
    );
    if (stateFile) files['terraform.tfstate'] = stateFile;
    const manifest = JSON.parse(files['deployment.json'].bytes.toString());
    const { configurationSha256, providerLockSha256, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: files['main.tf.json'].bytes.toString(),
      providerLock: files['.terraform.lock.hcl'].bytes.toString(),
    } as Deployment;
    if (configurationSha256 !== hash(deployment.configuration) || providerLockSha256 !== hash(deployment.providerLock))
      throw new Error('Original initial cleanup configuration differs');
    const applied = await optional<CeImmutableRecord>(store, 'gcp-initial-applied-source-reference.json');
    const captured = await optional<CeImmutableRecord>(store, 'gcp-initial-captured-source-reference.json');
    const closed = await optional<CeImmutableRecord>(store, 'gcp-initial-closed-source-reference.json');
    const unsubmitted = await optional<CeImmutableRecord>(store, 'gcp-initial-unsubmitted-source-reference.json');
    const unreleased = await optional<CeImmutableRecord>(store, 'gcp-initial-unreleased-source-reference.json');
    if ([applied, captured, closed, unsubmitted, unreleased].filter(Boolean).length > 1)
      throw new Error('Ambiguous original initial cleanup source');
    const originalReference = applied ?? closed ?? captured ?? unsubmitted ?? unreleased;
    let execution: InstalledGcpCleanupExecution | undefined;
    let opened:
      | Awaited<ReturnType<typeof openInitialGcpAppliedCleanupRuntime>>
      | Awaited<ReturnType<typeof openInitialGcpCapturedCleanupRuntime>>
      | undefined;
    try {
      return await withFinalCheck(
        async () => {
          execution = originalReference
            ? await resumeCleanup(owner, deployment, review.savedPlan, {
                reference: originalReference,
                review: reviewRecord,
                approvedPlanHash: originalHash,
              })
            : await openCleanup(owner, deployment, review.savedPlan);
          const originalExecution = execution;
          if (!stateFile || unsubmitted || unreleased) {
            if (
              applied ||
              captured ||
              closed ||
              !(execution.unsubmittedReference || execution.unreleasedReference) ||
              !execution.readAbsentState ||
              (execution.unsubmittedReference && execution.unreleasedReference)
            )
              throw new InitialGcpWorkflowUnavailable([
                'original source-issued no-submission proof and absent-state verification',
              ]);
            if (!unsubmitted && !unreleased)
              await store.write(
                execution.unreleasedReference
                  ? 'gcp-initial-unreleased-source-reference.json'
                  : 'gcp-initial-unsubmitted-source-reference.json',
                execution.unreleasedReference ?? execution.unsubmittedReference,
              );
            const sources = await sourcesFor(intent, signal),
              policy = await sources.policy();
            await check();
            return runInitialGcpUnsubmittedCleanup(
              {
                phase: input.phase as 'cleanup-plan' | 'cleanup-apply',
                intent,
                platform,
                api,
                execution,
                review: reviewRecord,
                approvedCreateHash: originalHash,
                approvedCleanupHash: input.approvedPlanHash,
                policy,
              },
              signal,
            );
          }

          const selectedExecution = {
            execute: execution.execute,
            openSession: async (...args: Parameters<InstalledGcpCleanupExecution['openSession']>) =>
              bindApply(await originalExecution.openSession(...args), notify),
          };
          const common = {
            intent,
            platform,
            review: reviewRecord,
            approvedPlanHash: originalHash,
            api,
            execution: selectedExecution,
          };
          let cleanupReview: { record: CeImmutableRecord; captureReviewReference?: CeImmutableRecord } | undefined;
          if (input.phase === 'cleanup-plan')
            cleanupReview = await optional(store, 'gcp-initial-cleanup-current-review-source.json');
          if (input.phase === 'cleanup-apply') {
            cleanupReview = (await store.read(
              `gcp-initial-cleanup-review-source-${input.approvedPlanHash?.slice(7)}.json`,
            )) as typeof cleanupReview;
            if (!cleanupReview?.record) throw new Error('Original reviewed initial cleanup source missing');
          }
          if (originalReference) {
            const resume = applied
              ? resumeInitialGcpAppliedCleanupRuntime
              : closed
                ? resumeInitialGcpClosedCleanupRuntime
                : resumeInitialGcpCapturedCleanupRuntime;
            opened = await resume(
              {
                ...common,
                reference: originalReference,
                executionDirectory: directory,
                ...(cleanupReview?.captureReviewReference
                  ? { reviewReference: cleanupReview.captureReviewReference }
                  : {}),
                assertIndependentClosure: async () => {
                  await originalExecution.assertIndependentClosure();
                },
              },
              signal,
            );
          } else {
            const journal = JSON.parse(files['plan-receipt.json'].bytes.toString());
            if (
              !['applying', 'applied'].includes(journal.state) ||
              fingerprint(journal.receipt) !== fingerprint(review.savedPlan)
            )
              throw new Error('Original initial create checkpoint required for first cleanup');
            const record = JSON.parse((await store.readImmutableBytes(execution.readerReference)).toString());
            if (
              record.kind !== 'original-installed-reader-inputs' ||
              fingerprint(record.owner) !== fingerprint(owner) ||
              fingerprint(record.createReceipt) !== fingerprint(review.savedPlan) ||
              !record.readerInputs
            )
              throw new Error('Original source-issued initial cleanup readers differ');
            const failure = await readOwnedInstalledInput(
              join(directory, '.terraform-executor-lock', 'capture-unresolved.json'),
              65536,
            ).catch((error) => {
              if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
              throw error;
            });
            const successful = journal.state === 'applied' && !failure;
            const inputs: Record<string, OriginalInputBinding> = Object.fromEntries(
              Object.entries(files).map(([name, file]) => [name, file.binding]),
            );
            if (failure) {
              for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
                inputs[`lock:${name}`] = (
                  await readOwnedInstalledInput(join(directory, '.terraform-executor-lock', name), 65536)
                ).binding;
            }
            const observations = await platform.gcpObservations?.(owner, intent.platformContext, signal);
            if (!observations?.terraformEnvironment)
              throw new Error('Normal Platform initial cleanup credentials required');
            const environment = {
              ...(await observations.terraformEnvironment()),
              ...(await execution.googleAdcEnvironment()),
            };
            const inspection: CaptureCleanupInspection = {
              directory,
              inputs,
              receipt: review.savedPlan,
              selections: {},
              environment,
              execute: execution.execute,
              assertIndependentClosure: execution.assertIndependentClosure,
            };
            const open = successful
              ? openInitialGcpAppliedCleanupRuntime
              : failure
                ? openInitialGcpCapturedCleanupRuntime
                : openInitialGcpClosedCleanupRuntime;
            opened = await open({ ...common, inspection, readerInputs: record.readerInputs }, signal);
          }
          const sources = await sourcesFor(intent, signal),
            policy = await sources.policy();
          await check();
          if (input.phase === 'cleanup-plan') {
            const planned = await planInitialGcpQualificationCleanup(
              opened.runtime,
              intent,
              opened.origin,
              policy,
              signal,
            );
            const reviewSource = {
              record: planned.record,
              ...(planned.captureReviewReference ? { captureReviewReference: planned.captureReviewReference } : {}),
            };
            // Replanning needs the current immutable review to reconstruct its
            // saved destroy. This pointer grants no execution authority.
            await store.write('gcp-initial-cleanup-current-review-source.json', reviewSource);
            await store.write(
              `gcp-initial-cleanup-review-source-${planned.review.planHash.slice(7)}.json`,
              reviewSource,
            );
            return {
              state: 'initial-cleanup-review-required',
              plan: planned.review,
              executionSubmitted: false,
              publicationQualified: false,
            };
          }
          return await applyInitialGcpQualificationCleanup(
            opened.runtime,
            intent,
            opened.origin,
            policy,
            (cleanupReview as { record: CeImmutableRecord }).record,
            input.approvedPlanHash as string,
            signal,
          );
        },
        async () => {
          opened?.close();
          await execution?.close();
        },
        'Original initial workflow and source closure failed',
      );
    } catch (error) {
      let evidence: CeImmutableRecord;
      try {
        evidence = await retainInitialGcpPlanFailure(store, error, fingerprint(intent), {
          phase: input.phase as 'cleanup-plan' | 'cleanup-apply',
        });
      } catch (persistence) {
        throw new AggregateError([error, persistence], 'Original cleanup failure and evidence persistence failed');
      }
      if (error instanceof InitialGcpWorkflowUnavailable) throw error;
      throw new InitialGcpCleanupFailure(input.phase as 'cleanup-plan' | 'cleanup-apply', error, evidence);
    }
  };
}
