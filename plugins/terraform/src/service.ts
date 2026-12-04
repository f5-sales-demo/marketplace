import { join } from 'node:path';
import type { CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import type { CeEventBus, CePlatformService } from '../../platform/src/ce/service';
import { type ClosedGcpCreateReaders, readClosedGcpCreateReaderReference } from './closed-gcp-create-readers';
import type { ClosedGcpCreateRecovery } from './closed-gcp-create-recovery';
import type { InstalledGcpCleanupOrigin } from './durable-gcp-create-source';
import type {
  GcpCampaignAccessBinding,
  GcpCampaignAccessRequest,
  GcpCampaignPublicAccess,
} from './gcp-campaign-access';
import { type GoogleAdcLease, openGoogleAdcSession } from './google-adc-session';
import { type InstalledGcpCleanupExecution, openInstalledGcpCleanupExecution } from './installed-cleanup-service';
import {
  type AppliedResourceProjection,
  type ApplyAttemptResourceProjection,
  type ApplyCheckpoint,
  type CaptureCleanupRecovery,
  type CurrentResourcePlanSnapshot,
  type Deployment,
  type Executor,
  type NoChangeResourceProjection,
  type PlannedStateResourceProjection,
  type PlanReceipt,
  type TerraformActionIntent,
  TerraformRunner,
} from './runner';
import { withFinalCheck } from './session-lifetime';
import { type AbsentGcpCreateSource, assertAbsentGcpCreateSource } from './unreleased-gcp-create';
import { readUnsubmittedGcpCreateReference } from './unsubmitted-gcp-create';

export const TERRAFORM_SERVICE_CHANNEL = 'xcsh:ce-terraform:v1:service';
export interface TerraformSession {
  /** Original no-submission statement after producer retirement, not applied state or action authority. */
  readUnsubmittedGcpCreateReference?(receipt: PlanReceipt): Promise<CeImmutableRecord>;
  /** Source-owned original creation reader reference after independent closure; no action authority. */
  readClosedGcpCreateReaderReference?(receipt: PlanReceipt): Promise<CeImmutableRecord>;
  /** Trusted mutation prerequisites; cloud adapters call this before recording submission. Older runtimes retain their path. */
  assertApplyReady?(): Promise<void>;
  /** Present only when a trusted original-lifetime ADC policy is configured. */
  googleAdcEnvironment?(): Promise<Readonly<{ GOOGLE_APPLICATION_CREDENTIALS: string }>>;
  /** Retire new provider calls; disposal requires no in-flight call and independent original group closure. */
  closeGoogleAdc?(): Promise<void>;
  /** Optional on older installed runners; required before recording post-apply ownership. */
  readStateIdentity?(): Promise<{ sha256: string; lineage: string; serial: number }>;
  assertApplied?(receipt: PlanReceipt): Promise<void>;
  /** Current private configuration identity, used to reconcile an interrupted revision. */
  readConfigurationSha256?(): Promise<string>;
  /** Sensitive internal snapshot, bound to the caller's expected revision. */
  readConfiguration(expectedSha256: string): Promise<string>;
  /** Restricted ownership projection; explicit dotted paths must be nonsensitive. Array .length exports only count. */
  readPlannedResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, Record<string, unknown> | null>>;
  /** Optional for older installed runtimes; exact applied receipt and nonsensitive state identities required. */
  readAppliedResourceFields?(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<AppliedResourceProjection>;
  /** Restricted interrupted-attempt inspection; never permits resubmission or implies success. */
  readApplyAttemptResourceFields?(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<ApplyAttemptResourceProjection>;
  /** Optional on older runtimes; a planned no-change receipt and stable nonsensitive state are required. */
  readNoChangeResourceFields?(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<NoChangeResourceProjection>;
  /** Optional on older runtimes; inspects current state behind a resource-only planned receipt. */
  readPlannedStateResourceFields?(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<PlannedStateResourceProjection>;
  /** Recover a current unconsumed receipt only after saved binary inspection; never authorizes submission. */
  readCurrentResourcePlanReceipt?(
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<CurrentResourcePlanSnapshot>;
  readApplyCheckpoint?(receipt: PlanReceipt): Promise<ApplyCheckpoint>;
  readPlannedResourceIds(
    receipt: PlanReceipt,
    addresses: string[],
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, string | null>>;
  readOutputs(
    names: string[],
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>>;
  reviseConfiguration(expectedSha256: string, configuration: string): Promise<string>;
  /** Resolve an interrupted apply only after the cloud adapter persists exact outcome evidence. */
  reconcileApplyFromEvidence(receipt: PlanReceipt, evidenceSha256: string): Promise<void>;
  planDestroy(env: Record<string, string | undefined>, signal?: AbortSignal): Promise<PlanReceipt>;
  planAction(
    intent: TerraformActionIntent,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<PlanReceipt>;
  plan(env: Record<string, string | undefined>, signal?: AbortSignal): Promise<PlanReceipt>;
  apply(receipt: PlanReceipt, env: Record<string, string | undefined>, signal?: AbortSignal): Promise<void>;
}
export interface CeTerraformService {
  /** Reopen from existing immutable original authority; current destroy files cannot substitute for create. */
  resumeGcpCleanupExecution?(
    owner: CeOwner,
    deployment: Deployment,
    receipt: PlanReceipt,
    original: InstalledGcpCleanupOrigin,
  ): Promise<InstalledGcpCleanupExecution>;
  /** Installed source recovers its own closed original readers and executor; never tool-supplied callbacks. */
  openGcpCleanupExecution?(
    owner: CeOwner,
    deployment: Deployment,
    receipt: PlanReceipt,
  ): Promise<InstalledGcpCleanupExecution>;
  /** Installed source generates one campaign key set; only public data leaves the service. */
  prepareGcpCaptureAccess?(
    owner: CeOwner,
    request: GcpCampaignAccessRequest,
  ): Promise<Readonly<GcpCampaignPublicAccess>>;
  /** Bind existing private keys to one exact intent before preparing its configuration. */
  bindGcpCaptureAccess?(owner: CeOwner, binding: GcpCampaignAccessBinding): Promise<void>;
  /** Source-owned prerequisite inspection before new cloud adapters create their local preparation receipts. */
  assertNewRuntime?(provider: 'aws' | 'azure' | 'gcp'): Promise<void>;
  open(owner: CeOwner, deployment: Deployment, resume: boolean | 'current'): Promise<TerraformSession>;
}
export interface GoogleAdcPolicy {
  /** The same owning factory must close a failed admission that did not return a lease. */
  closeFailedAcquisition?(): Promise<void>;
  readonly accountSha256: string;
  readonly audienceSha256: string;
  readonly qualificationSha256: string;
  /** Review, freeze and monitor the original snapshot; never return raw credentials. */
  acquire(request: {
    owner: CeOwner;
    deployment: Deployment;
    directory: string;
    resume: boolean | 'current';
  }): Promise<GoogleAdcLease>;
}
export interface CeTerraformRuntimeOptions {
  /** Source-branded empty destroy verification; cannot create state or submit an apply. */
  readonly unsubmittedGcpCreate?: AbsentGcpCreateSource;
  readonly closedGcpCreateReaders?: ClosedGcpCreateReaders;
  /** Compiled original GCP cleanup admission only; never supplied by tool arguments.
   * The runner preserves original failed claims and reviewed delete-only authority. */
  readonly captureCleanup?: CaptureCleanupRecovery;
  /** Trusted opt-in read channel; does not grant execution or alter historical executor selection. */
  readonly planSource?: 'gcp-resource-plan-v1';
  /** Source-owned preflight before consuming a saved plan; invocation release still rechecks live capture. */
  readonly assertApplyReady?: () => Promise<void>;
  /** Opt-in trusted policy; legacy stored sessions retain their original behavior. */
  readonly googleAdc?: GoogleAdcPolicy;
  /** Trusted execution policy; the runner retains ownership, saved-plan and recovery checks. */
  readonly execute?: Executor;
}
export interface CeTerraformRuntimeRequest {
  /** Compiled service recovery only; cannot be supplied through ordinary open/tool parameters. */
  readonly cleanupSource?: ClosedGcpCreateRecovery;
  /** Source-issued read-only absence verification; no apply authority. */
  readonly absenceSource?: AbsentGcpCreateSource;
  readonly owner: CeOwner;
  readonly deployment: Deployment;
  readonly directory: string;
  readonly resume: boolean | 'current';
  readonly platform: CePlatformService;
}
export interface CeTerraformServiceOptions extends CeTerraformRuntimeOptions {
  /** Installed server code selects the owning context; conversational callers cannot provide a resolver. */
  readonly resolveRuntime?: (request: CeTerraformRuntimeRequest) => Promise<CeTerraformRuntimeOptions>;
}
function snapshotCaptureCleanup(input: CaptureCleanupRecovery | undefined, execute: Executor | undefined) {
  if (!input) return undefined;
  if (!execute || typeof input.assertIndependentClosure !== 'function')
    throw new Error('Captured cleanup requires a compiled original executor and closure capability');
  const { assertIndependentClosure, ...fields } = input;
  const snapshot = structuredClone(fields);
  const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') {
      for (const row of Object.values(value)) freeze(row);
      Object.freeze(value);
    }
    return value;
  };
  return Object.freeze({ ...freeze(snapshot), assertIndependentClosure: assertIndependentClosure.bind(input) });
}
function assertCaptureCleanupSession(
  cleanup: CaptureCleanupRecovery | undefined,
  owner: CeOwner,
  deployment: Deployment,
  resume: boolean | 'current',
) {
  if (
    cleanup &&
    (!resume ||
      owner.provider !== 'gcp' ||
      deployment.stage !== undefined ||
      cleanup.deploymentId !== owner.deploymentId)
  )
    throw new Error('Captured cleanup requires its original GCP owning workspace and resume');
}

function freezeRuntime(options: CeTerraformRuntimeOptions): CeTerraformRuntimeOptions {
  const execute = options.execute;
  const unsubmittedGcpCreate = options.unsubmittedGcpCreate;
  if (unsubmittedGcpCreate) {
    assertAbsentGcpCreateSource(
      unsubmittedGcpCreate,
      unsubmittedGcpCreate.owner,
      unsubmittedGcpCreate.deployment,
      unsubmittedGcpCreate.createReceipt as PlanReceipt,
    );
    if (!execute || options.captureCleanup)
      throw new Error('No-submission verification requires its own qualified read-only executor');
  }
  const captureCleanup = snapshotCaptureCleanup(options.captureCleanup, execute);
  const planSource = options.planSource;
  if (planSource !== undefined && (planSource !== 'gcp-resource-plan-v1' || !execute))
    throw new Error('Qualified versioned plan source requires its original executor');
  const assertApplyReady = options.assertApplyReady;
  const googleAdc = options.googleAdc
    ? Object.freeze({ ...options.googleAdc, acquire: options.googleAdc.acquire })
    : undefined;
  if (googleAdc && !execute) throw new Error('Google ADC policy requires a qualified original-lifetime executor');
  const closedGcpCreateReaders =
    options.closedGcpCreateReaders &&
    Object.freeze({
      assertIndependentClosure: options.closedGcpCreateReaders.assertIndependentClosure.bind(
        options.closedGcpCreateReaders,
      ),
      readReference: options.closedGcpCreateReaders.readReference.bind(options.closedGcpCreateReaders),
      ...(options.closedGcpCreateReaders.readUnsubmittedReference
        ? {
            readUnsubmittedReference: options.closedGcpCreateReaders.readUnsubmittedReference.bind(
              options.closedGcpCreateReaders,
            ),
          }
        : {}),
    });
  if (closedGcpCreateReaders && (!googleAdc || !execute))
    throw new Error('Original closed GCP reader capability requires its owning installed runtime');
  return Object.freeze({
    execute,
    googleAdc,
    assertApplyReady,
    planSource,
    captureCleanup,
    closedGcpCreateReaders,
    unsubmittedGcpCreate,
  });
}

/** Cloud adapters translate intent; the runner owns isolated execution and exact saved-plan application. */
export function createCeTerraformService(
  platform: () => Promise<CePlatformService>,
  options: CeTerraformServiceOptions = {},
): CeTerraformService {
  // Capture the policy once so mutation of the options object cannot redirect later sessions.
  const defaults = freezeRuntime(options);
  const resolveRuntime = options.resolveRuntime;
  if (
    resolveRuntime &&
    (defaults.execute ||
      defaults.googleAdc ||
      defaults.assertApplyReady ||
      defaults.planSource ||
      defaults.captureCleanup ||
      defaults.closedGcpCreateReaders)
  )
    throw new Error('Select one trusted runtime policy source');
  return {
    ...(resolveRuntime
      ? {
          resumeGcpCleanupExecution: async (
            owner: CeOwner,
            deployment: Deployment,
            receipt: PlanReceipt,
            original: InstalledGcpCleanupOrigin,
          ) =>
            openInstalledGcpCleanupExecution({
              owner,
              deployment,
              receipt,
              original,
              platform: await platform(),
              resolveRuntime: async (request) => freezeRuntime(await resolveRuntime(request)),
            }),
          openGcpCleanupExecution: async (owner: CeOwner, deployment: Deployment, receipt: PlanReceipt) =>
            openInstalledGcpCleanupExecution({
              owner,
              deployment,
              receipt,
              platform: await platform(),
              resolveRuntime: async (request) => freezeRuntime(await resolveRuntime(request)),
            }),
        }
      : {}),
    async open(owner, deployment, resume) {
      owner = structuredClone(owner);
      deployment = structuredClone(deployment);
      if (
        owner.engine !== 'terraform' ||
        deployment.engine !== 'terraform' ||
        owner.deploymentId !== deployment.deploymentId ||
        owner.provider !== deployment.scope.cloud ||
        owner.account !== deployment.scope.account ||
        owner.region !== deployment.scope.region
      )
        throw new Error('Terraform deployment and cloud ownership differ');
      assertCaptureCleanupSession(defaults.captureCleanup, owner, deployment, resume);
      const shared = await platform();
      const store = await shared.storage(owner);
      if (deployment.stage !== undefined && !/^[a-z][a-z0-9-]{0,62}$/.test(deployment.stage))
        throw new Error('Invalid Terraform stage identity');
      const directory = deployment.stage
        ? join(store.directory, 'terraform-stages', deployment.stage)
        : store.directory;
      const {
        execute,
        googleAdc,
        assertApplyReady,
        planSource,
        captureCleanup,
        closedGcpCreateReaders,
        unsubmittedGcpCreate,
      } = resolveRuntime
        ? freezeRuntime(
            await resolveRuntime({
              owner: structuredClone(owner),
              deployment: structuredClone(deployment),
              directory,
              resume,
              platform: shared,
            }),
          )
        : defaults;
      assertCaptureCleanupSession(captureCleanup, owner, deployment, resume);
      if (unsubmittedGcpCreate) {
        if (!resume || owner.provider !== 'gcp') throw new Error('Original no-submission GCP resume required');
        assertAbsentGcpCreateSource(
          unsubmittedGcpCreate,
          owner,
          deployment,
          unsubmittedGcpCreate.createReceipt as PlanReceipt,
        );
      }
      let adcSession: Promise<Awaited<ReturnType<typeof openGoogleAdcSession>>> | undefined;
      let originalLease: GoogleAdcLease | undefined;
      if (closedGcpCreateReaders && (owner.provider !== 'gcp' || deployment.stage !== undefined))
        throw new Error('Original closed reader capability requires its owning GCP creation scope');
      let closureRequested = false;
      let retiring = false;
      let inFlight = 0;
      let disposal: Promise<void> | undefined;
      const policy = owner.provider === 'gcp' ? googleAdc : undefined;
      const acquireAdc = () =>
        (adcSession ??= (async () => {
          if (!policy) throw new Error('Trusted Google ADC policy unavailable');
          await shared.storage(owner);
          const lease = await policy.acquire({
            owner: structuredClone(owner),
            deployment: structuredClone(deployment),
            directory,
            resume,
          });
          originalLease = Object.freeze({ ...lease, owner: structuredClone(lease.owner) });
          return openGoogleAdcSession(originalLease, {
            owner,
            directory,
            accountSha256: policy.accountSha256,
            audienceSha256: policy.audienceSha256,
            qualificationSha256: policy.qualificationSha256,
          });
        })());
      const withAdc = async <T>(operation: (adc: Awaited<ReturnType<typeof openGoogleAdcSession>>) => Promise<T>) => {
        if (retiring) throw new Error('Original Google ADC session is retired');
        inFlight++;
        try {
          return await operation(await acquireAdc());
        } finally {
          inFlight--;
        }
      };
      const guardedExecute: Executor | undefined =
        policy && execute
          ? (request) =>
              withAdc(async (adc) => {
                const environment = { ...request.env, ...adc.environment() };
                if (
                  request.env.GOOGLE_APPLICATION_CREDENTIALS !== undefined &&
                  request.env.GOOGLE_APPLICATION_CREDENTIALS !== environment.GOOGLE_APPLICATION_CREDENTIALS
                )
                  throw new Error('Original Google ADC source changed');
                await adc.verify(environment);
                return withFinalCheck(
                  () => execute({ ...request, env: environment }),
                  () => adc.verify(environment),
                  'Original Terraform invocation and ADC verification failed',
                );
              })
          : execute;
      const runner = new TerraformRunner(directory, guardedExecute, captureCleanup, planSource, unsubmittedGcpCreate);
      if (resume) await runner.resume(deployment.deploymentId, deployment, resume === 'current' ? 'current' : 'exact');
      else await runner.prepare(deployment);
      const checkOwner = async () => {
        await shared.storage(owner);
        await captureCleanup?.assertIndependentClosure();
      };
      const checkApplyReady = async () => {
        await checkOwner();
        if (retiring) throw new Error('Original Google ADC session is retired');
        await assertApplyReady?.();
      };
      return {
        ...(closedGcpCreateReaders
          ? {
              readClosedGcpCreateReaderReference: async (receipt: PlanReceipt) => {
                if (!closureRequested || inFlight)
                  throw new Error('Original installed GCP runtime retirement required');
                await disposal?.catch(() => undefined);
                await checkOwner();
                return readClosedGcpCreateReaderReference({
                  store,
                  owner,
                  deployment,
                  receipt,
                  capture: closedGcpCreateReaders,
                });
              },
            }
          : {}),
        ...(closedGcpCreateReaders?.readUnsubmittedReference
          ? {
              readUnsubmittedGcpCreateReference: async (receipt: PlanReceipt) => {
                if (!closureRequested || inFlight)
                  throw new Error('Original installed GCP runtime retirement required');
                await disposal?.catch(() => undefined);
                await checkOwner();
                return readUnsubmittedGcpCreateReference({
                  store,
                  owner,
                  deployment,
                  receipt,
                  capture: closedGcpCreateReaders,
                });
              },
            }
          : {}),
        ...(assertApplyReady || captureCleanup ? { assertApplyReady: checkApplyReady } : {}),
        ...(policy
          ? {
              googleAdcEnvironment: () =>
                withAdc(async (adc) => {
                  await checkOwner();
                  const environment = adc.environment();
                  await adc.verify(environment);
                  return environment;
                }),
              closeGoogleAdc: () => {
                retiring = true;
                closureRequested = true;
                if (inFlight) return Promise.reject(new Error('Original Google ADC invocation is in flight'));
                if (!disposal)
                  disposal = (async () => {
                    await checkOwner();
                    if (!adcSession) return;
                    let adc: Awaited<ReturnType<typeof openGoogleAdcSession>>;
                    try {
                      adc = await adcSession;
                    } catch {
                      // Admission can fail after the trusted factory starts its monitor.
                      // Only that same owner's independent closure callback can release it.
                      if (!originalLease && policy.closeFailedAcquisition) {
                        await policy.closeFailedAcquisition();
                        return;
                      }
                      if (
                        !originalLease ||
                        originalLease.owner.deploymentId !== owner.deploymentId ||
                        originalLease.owner.engine !== owner.engine ||
                        originalLease.owner.provider !== owner.provider ||
                        originalLease.owner.account !== owner.account ||
                        originalLease.owner.region !== owner.region ||
                        typeof originalLease.closeAfterExecutorExit !== 'function'
                      )
                        throw new Error('Original Google ADC lease closure ownership unavailable');
                      await originalLease.closeAfterExecutorExit();
                      return;
                    }
                    await adc.close();
                  })().catch((error) => {
                    disposal = undefined;
                    throw error;
                  });
                return disposal;
              },
            }
          : {}),
        async readStateIdentity() {
          await checkOwner();
          return runner.readStateIdentity();
        },
        async assertApplied(receipt) {
          await checkOwner();
          return runner.assertApplied(receipt);
        },
        async readConfigurationSha256() {
          await checkOwner();
          return runner.readConfigurationSha256();
        },
        async readPlannedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceFields(receipt, selections, env, signal);
        },
        async readAppliedResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readAppliedResourceFields(receipt, selections, env, signal);
        },
        async readNoChangeResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readNoChangeResourceFields(receipt, selections, env, signal);
        },
        async readPlannedStateResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readPlannedStateResourceFields(receipt, selections, env, signal);
        },
        async readCurrentResourcePlanReceipt(env, signal) {
          await checkOwner();
          return runner.readCurrentResourcePlanReceipt(env, signal);
        },
        async readApplyCheckpoint(receipt) {
          await checkOwner();
          return runner.readApplyCheckpoint(receipt);
        },
        async readApplyAttemptResourceFields(receipt, selections, env, signal) {
          await checkOwner();
          return runner.readApplyAttemptResourceFields(receipt, selections, env, signal);
        },
        async readPlannedResourceIds(receipt, addresses, env, signal) {
          await checkOwner();
          return runner.readPlannedResourceIds(receipt, addresses, env, signal);
        },
        async readConfiguration(expectedSha256) {
          await checkOwner();
          return runner.readConfiguration(expectedSha256);
        },
        async readOutputs(names, env, signal) {
          await checkOwner();
          return runner.readOutputs(names, env, signal);
        },
        async reviseConfiguration(expectedSha256, configuration) {
          await checkOwner();
          return runner.reviseConfiguration(expectedSha256, configuration);
        },
        async reconcileApplyFromEvidence(receipt, evidenceSha256) {
          await checkOwner();
          return runner.reconcileApplyFromEvidence(receipt, evidenceSha256);
        },
        async planDestroy(env, signal) {
          await checkOwner();
          return runner.planDestroy(env, signal);
        },
        async planAction(intent, env, signal) {
          await checkOwner();
          return runner.planAction(intent, env, signal);
        },
        async plan(env, signal) {
          await checkOwner();
          return runner.plan(env, signal);
        },
        async apply(receipt, env, signal) {
          signal?.throwIfAborted();
          await checkApplyReady();
          signal?.throwIfAborted();
          await runner.apply(receipt, env, signal);
        },
      };
    },
  };
}
export function registerCeTerraformService(bus: CeEventBus, service: CeTerraformService): () => void {
  return bus.on(TERRAFORM_SERVICE_CHANNEL, (data) => {
    if (!data || typeof data !== 'object') return;
    const request = data as { version?: unknown; resolve?: unknown };
    if (request.version === 1 && typeof request.resolve === 'function') request.resolve(service);
  });
}

export function requestPlatform(bus: CeEventBus): Promise<CePlatformService> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Platform CE service is required for Terraform ownership')), 5000);
    try {
      bus.emit('xcsh:ce-platform:v2:service', {
        version: 2,
        resolve: (service: CePlatformService) => {
          clearTimeout(timer);
          resolve(service);
        },
      });
    } catch {
      clearTimeout(timer);
      reject(new Error('Platform CE service is unavailable'));
    }
  });
}
