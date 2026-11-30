import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import type { CePlatformService } from '../../../platform/src/ce/service';
import { decodeEvidenceObject } from '../../../terraform/src/evidence-json';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from '../../../terraform/src/original-input-monitor';
import type { CaptureCleanupInspection, Deployment, Executor } from '../../../terraform/src/runner';
import { createCeTerraformService } from '../../../terraform/src/service';
import { withFinalCheck } from '../../../terraform/src/session-lifetime';
import type { GcloudExecApi } from '../gcloud/exec';
import { openGcpCaptureCleanupAdmission } from './capture-cleanup-admission';
import {
  type GcpCaptureCleanupResumeInput,
  persistGcpCaptureCleanupOrigin,
  persistGcpCaptureCleanupReview,
  resumeGcpCaptureCleanupOrigin,
} from './capture-cleanup-durable';
import { fingerprint } from './discovery';
import type { InitialGcpQualificationCleanupReview } from './initial-qualification-cleanup';
import {
  type InitialGcpCleanupOrigin,
  openInitialGcpCleanupOrigin,
  readInitialGcpCleanupOrigin,
  resumeInitialGcpCleanupOrigin,
} from './initial-qualification-cleanup-origin';
import type { InitialGcpQualificationRuntime } from './initial-qualification-plan';
import { publicTerraformContextHash } from './terraform-context';
import type { GcpCeIntent } from './types';

interface InitialCleanupBase {
  readonly intent: GcpCeIntent;
  readonly platform: CePlatformService;
  readonly review: CeImmutableRecord;
  readonly approvedPlanHash: string;
  readonly api: GcloudExecApi;
  readonly execute: Executor;
}
interface InitialCapturedOpen extends InitialCleanupBase {
  readonly inspection: CaptureCleanupInspection;
  readonly readerInputs: Readonly<Record<string, OriginalInputBinding>>;
}
interface InitialCapturedResume extends InitialCleanupBase {
  readonly executionDirectory: string;
  readonly reference: CeImmutableRecord;
  readonly reviewReference?: CeImmutableRecord;
  assertIndependentClosure(readerInputs: Readonly<Record<string, OriginalInputBinding>>): Promise<void>;
}

/** Normal Platform observations and the shared cleanup runner compose only
 * source-bound inputs. Original captures, locks and public holds are preserved. */
async function compose(input: InitialCapturedOpen | InitialCapturedResume, signal?: AbortSignal) {
  const intent = structuredClone(input.intent),
    review = structuredClone(input.review);
  const original = 'inspection' in input;
  const platform = input.platform,
    execute = input.execute,
    api = input.api;
  const directory = original ? input.inspection.directory : input.executionDirectory;
  const assertClosure = original ? input.inspection.assertIndependentClosure.bind(input.inspection) : undefined;
  const owner = {
    provider: 'gcp' as const,
    engine: 'terraform' as const,
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  if (
    intent.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    typeof execute !== 'function' ||
    (original
      ? typeof assertClosure !== 'function' || !Object.keys(input.readerInputs).length
      : typeof input.assertIndependentClosure !== 'function')
  )
    throw new Error('Original initial captured cleanup scope, readers and compiled executor required');
  await assertClosure?.();
  if (!platform.gcpObservations) throw new Error('Normal Platform cleanup observations required');
  const store = await platform.storage(owner);
  const checkStore = async () => {
    const current = await platform.storage(owner);
    if (
      directory !== join(store.directory, intent.deploymentName) ||
      dirname(directory) !== store.directory ||
      current.directory !== store.directory ||
      fingerprint(store.owner) !== fingerprint(owner) ||
      fingerprint(current.owner) !== fingerprint(owner)
    )
      throw new Error('Original initial cleanup Platform storage differs');
    await current.verify();
    await store.verify();
  };
  await checkStore();
  const observations = await platform.gcpObservations(owner, intent.platformContext, signal);
  if (!observations.teardown || !observations.terraformEnvironment)
    throw new Error('Normal Platform cleanup environment and observations unavailable');
  const readEnvironment = observations.terraformEnvironment.bind(observations);
  const teardown = observations.teardown.bind(observations);
  const environment = { ...(await readEnvironment()) };
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  if (
    !environment.XCSH_API_TOKEN ||
    (original && contextHash !== publicTerraformContextHash(intent, input.inspection.environment.XCSH_API_URL))
  )
    throw new Error('Original initial captured cleanup context differs');
  const paths = [
    join(directory, 'deployment.json'),
    join(directory, 'main.tf.json'),
    join(directory, '.terraform.lock.hcl'),
    join(store.directory, 'gcp-terraform-input-identity.json'),
    join(store.directory, 'gcp-terraform-session-inputs.json'),
  ];
  const inputs = Object.fromEntries(
    await Promise.all(paths.map(async (path, n) => [String(n), (await readOwnedInstalledInput(path)).binding])),
  );
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    refusal: unknown;
  let admission: Awaited<ReturnType<typeof openGcpCaptureCleanupAdmission>> | undefined;
  let recovered: Awaited<ReturnType<typeof resumeGcpCaptureCleanupOrigin>> | undefined;
  let origin: InitialGcpCleanupOrigin | undefined;
  const close = () => {
    retired = true;
    origin?.close();
    recovered?.close();
    admission?.close();
    monitor.close();
  };
  const guard = async () => {
    if (retired) throw new Error('Original initial captured cleanup runtime is retired');
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await checkStore();
      await monitor.assertOriginal();
      await assertClosure?.();
      await admission?.recovery.assertIndependentClosure();
      await recovered?.recovery.assertIndependentClosure();
      const selected = await readEnvironment();
      if (publicTerraformContextHash(intent, selected.XCSH_API_URL) !== contextHash || !selected.XCSH_API_TOKEN)
        throw new Error('Original initial cleanup selected context changed');
      Object.assign(environment, selected);
      await monitor.assertOriginal();
      await checkStore();
      if (retired) throw new Error('Original initial captured cleanup retired during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await guard();
    const manifest = decodeEvidenceObject((await readOwnedInstalledInput(paths[0])).bytes);
    const configuration = (await readOwnedInstalledInput(paths[1])).bytes;
    const lock = (await readOwnedInstalledInput(paths[2])).bytes;
    const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    if (
      manifest.stage !== undefined ||
      manifest.configurationSha256 !== hash(configuration) ||
      manifest.providerLockSha256 !== hash(lock)
    )
      throw new Error('Original initial cleanup deployment bytes differ');
    const { configurationSha256: _configuration, providerLockSha256: _lock, ...fields } = manifest;
    const deployment = {
      ...fields,
      configuration: configuration.toString('utf8'),
      providerLock: lock.toString('utf8'),
    } as unknown as Deployment;
    const observePlatform: InitialGcpQualificationRuntime['observePlatform'] = async (...args) => {
      await guard();
      return withFinalCheck(() => teardown(...args), guard, 'Original initial Platform cleanup observation changed');
    };
    let reference: CeImmutableRecord;
    let source: GcpCaptureCleanupResumeInput;
    if (original) {
      const readerInputs = structuredClone(input.readerInputs);
      const assertReaders: GcpCaptureCleanupResumeInput['assertIndependentClosure'] = async (current) => {
        if (fingerprint(current) !== fingerprint(readerInputs))
          throw new Error('Original initial reader bindings differ');
        await guard();
        await input.inspection.assertIndependentClosure();
        await guard();
      };
      admission = await openGcpCaptureCleanupAdmission(
        { intent, inspection: input.inspection, api, observePlatform },
        signal,
      );
      const persisted = await persistGcpCaptureCleanupOrigin(
        {
          intent,
          executionDirectory: directory,
          environment,
          api,
          observePlatform,
          assertIndependentClosure: assertReaders,
          inspection: input.inspection,
          readerInputs,
        },
        signal,
      );
      reference = persisted.reference;
      source = {
        intent,
        executionDirectory: directory,
        environment,
        api,
        observePlatform,
        reference,
        assertIndependentClosure: assertReaders,
      };
      await store.write('gcp-initial-captured-source-reference.json', reference);
    } else {
      reference = structuredClone(input.reference);
      source = {
        intent,
        executionDirectory: directory,
        environment,
        api,
        observePlatform,
        reference,
        ...(input.reviewReference ? { reviewReference: structuredClone(input.reviewReference) } : {}),
        assertIndependentClosure: input.assertIndependentClosure.bind(input),
      };
      recovered = await resumeGcpCaptureCleanupOrigin(source, signal);
    }
    await guard();
    const recovery = admission?.recovery ?? recovered?.recovery;
    if (!recovery) throw new Error('Original initial captured cleanup recovery missing');
    const service = createCeTerraformService(async () => platform, {
      captureCleanup: { ...recovery, assertIndependentClosure: guard },
      assertApplyReady: guard,
      execute: async (invocation) => {
        await guard();
        if (
          invocation.env.XCSH_API_URL !== undefined &&
          publicTerraformContextHash(intent, invocation.env.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original initial cleanup invocation context differs');
        return withFinalCheck(
          () =>
            execute({
              ...invocation,
              env: {
                ...invocation.env,
                XCSH_API_URL: environment.XCSH_API_URL,
                XCSH_API_TOKEN: environment.XCSH_API_TOKEN,
              },
            }),
          guard,
          'Original initial cleanup execution or source binding failed',
        );
      },
    });
    const session = await service.open(owner, deployment, true);
    const runtime: InitialGcpQualificationRuntime = {
      store,
      session,
      api,
      observePlatform,
      environment,
      readCleanupConfigurationSha256: async () => {
        await guard();
        const bytes = (await readOwnedInstalledInput(paths[1])).bytes;
        await guard();
        return hash(bytes);
      },
    };
    if (original) {
      origin = await openInitialGcpCleanupOrigin(
        { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, assertIndependentClosure: guard },
        signal,
      );
    } else {
      const issued = await resumeInitialGcpCleanupOrigin(
        { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, source },
        signal,
      );
      origin = issued.origin;
      if (issued.mode !== recovered?.mode) throw new Error('Original initial resumed cleanup mode changed');
    }
    const proof = await readInitialGcpCleanupOrigin(origin, intent);
    const owned = admission?.ownership ?? recovered?.ownership;
    const receipt = original ? input.inspection.receipt : recovered?.createReceipt;
    if (fingerprint(proof.owned) !== fingerprint(owned) || fingerprint(proof.review.savedPlan) !== fingerprint(receipt))
      throw new Error('Original initial immutable authority and captured ownership differ');
    runtime.initialCleanupPersistence = Object.freeze({
      reference,
      persistReview: async (record: CeImmutableRecord, planHash: string) => {
        await guard();
        const current = decodeEvidenceObject(
          await store.readImmutableBytes(record),
        ) as unknown as InitialGcpQualificationCleanupReview;
        if (
          current.kind !== 'initial-gcp-qualification-cleanup-review' ||
          current.planHash !== planHash ||
          fingerprint(current.original) !== fingerprint(proof.original)
        )
          throw new Error('Original initial immutable cleanup review differs');
        const retained = await persistGcpCaptureCleanupReview({ ...source, review: current }, signal);
        await store.write(`gcp-initial-captured-review-${planHash.slice(7)}.json`, retained.reference);
        await guard();
        return retained.reference;
      },
    });
    await guard();
    return Object.freeze({ runtime, origin, reference, mode: recovered?.mode ?? 'original', close });
  } catch (error) {
    close();
    throw error;
  }
}
export function openInitialGcpCapturedCleanupRuntime(input: InitialCapturedOpen, signal?: AbortSignal) {
  return compose(input, signal);
}
export function resumeInitialGcpCapturedCleanupRuntime(input: InitialCapturedResume, signal?: AbortSignal) {
  return compose(input, signal);
}
