import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import type { CePlatformService } from '../../../platform/src/ce/service';
import { decodeEvidenceObject } from '../../../terraform/src/evidence-json';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { monitorOriginalInputs } from '../../../terraform/src/original-input-monitor';
import type { CaptureCleanupInspection, Deployment, Executor } from '../../../terraform/src/runner';
import { createCeTerraformService } from '../../../terraform/src/service';
import { withFinalCheck } from '../../../terraform/src/session-lifetime';
import type { GcloudExecApi } from '../gcloud/exec';
import { openGcpCaptureCleanupAdmission } from './capture-cleanup-admission';
import { fingerprint } from './discovery';
import {
  type InitialGcpCleanupOrigin,
  openInitialGcpCleanupOrigin,
  readInitialGcpCleanupOrigin,
} from './initial-qualification-cleanup-origin';
import type { InitialGcpQualificationRuntime } from './initial-qualification-plan';
import { publicTerraformContextHash } from './terraform-context';
import type { GcpCeIntent } from './types';

/** Compose immutable initial authority with the existing capture-independent
 * runner and normal Platform observations. Inputs are compiled capabilities;
 * tool arguments cannot supply transports, ownership verdicts or callbacks. */
export async function openInitialGcpCapturedCleanupRuntime(
  input: {
    readonly intent: GcpCeIntent;
    readonly platform: CePlatformService;
    readonly review: CeImmutableRecord;
    readonly approvedPlanHash: string;
    readonly inspection: CaptureCleanupInspection;
    readonly api: GcloudExecApi;
    readonly execute: Executor;
  },
  signal?: AbortSignal,
) {
  const intent = structuredClone(input.intent),
    review = structuredClone(input.review);
  const platform = input.platform,
    inspection = input.inspection,
    execute = input.execute,
    api = input.api;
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
    typeof inspection?.assertIndependentClosure !== 'function'
  )
    throw new Error('Original initial captured cleanup scope and compiled executor required');
  await inspection.assertIndependentClosure();
  if (!platform.gcpObservations) throw new Error('Normal Platform cleanup observations required');
  const store = await platform.storage(owner),
    directory = inspection.directory;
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
    contextHash !== publicTerraformContextHash(intent, inspection.environment.XCSH_API_URL) ||
    !environment.XCSH_API_TOKEN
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
  let origin: InitialGcpCleanupOrigin | undefined;
  const close = () => {
    retired = true;
    origin?.close();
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
      await inspection.assertIndependentClosure();
      await admission?.recovery.assertIndependentClosure();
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
    admission = await openGcpCaptureCleanupAdmission({ intent, inspection, api, observePlatform }, signal);
    await guard();
    const service = createCeTerraformService(async () => platform, {
      captureCleanup: { ...admission.recovery, assertIndependentClosure: guard },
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
    const runtime: InitialGcpQualificationRuntime = { store, session, api, observePlatform, environment };
    origin = await openInitialGcpCleanupOrigin(
      { runtime, intent, review, approvedPlanHash: input.approvedPlanHash, assertIndependentClosure: guard },
      signal,
    );
    const proof = await readInitialGcpCleanupOrigin(origin, intent);
    if (
      fingerprint(proof.owned) !== fingerprint(admission.ownership) ||
      fingerprint(proof.review.savedPlan) !== fingerprint(inspection.receipt)
    )
      throw new Error('Original initial immutable authority and captured ownership differ');
    await guard();
    return Object.freeze({ runtime, origin, close });
  } catch (error) {
    close();
    throw error;
  }
}
