import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import type { CePlatformService } from '../../platform/src/ce/service';
import { readClosedGcpCreateReaderReference } from './closed-gcp-create-readers';
import { recoverClosedGcpCreateReaders, recoverOriginalGcpReaderGroups } from './closed-gcp-create-recovery';
import {
  durableAbsentGcpCreateSource,
  type InstalledGcpCleanupOrigin,
  openDurableGcpCreateSource,
} from './durable-gcp-create-source';
import { type GoogleAdcLease, openGoogleAdcSession } from './google-adc-session';
import type { CaptureCleanupRecovery, Deployment, Executor, PlanReceipt } from './runner';
import {
  type CeTerraformRuntimeOptions,
  type CeTerraformRuntimeRequest,
  createCeTerraformService,
  type TerraformSession,
} from './service';
import { withFinalCheck } from './session-lifetime';
import {
  recoverUnreleasedGcpCreateSource,
  type UnreleasedGcpCreateSource,
  unreleasedGcpCreateReferenceName,
} from './unreleased-gcp-create';
import {
  recoverUnsubmittedGcpCreateSource,
  type UnsubmittedGcpCreateSource,
  unsubmittedGcpCreateReferenceName,
} from './unsubmitted-gcp-create';

export interface InstalledGcpCleanupExecution {
  readonly unsubmittedReference?: CeImmutableRecord;
  readonly unreleasedReference?: CeImmutableRecord;
  readAbsentState?(): Promise<{ presence: 'absent'; directoryIdentitySha256: string; observedAt: string }>;

  readonly executionAuthorized: false;
  readonly readerReference: CeImmutableRecord;
  readonly execute: Executor;
  /** Keep saved-plan capability issuance and consumption in the owning installed bundle. */
  openSession(recovery?: CaptureCleanupRecovery): Promise<TerraformSession>;
  googleAdcEnvironment(): Promise<Readonly<{ GOOGLE_APPLICATION_CREDENTIALS: string }>>;
  assertIndependentClosure(): Promise<void>;
  close(): Promise<void>;
}
/** Recover original source evidence before resolving the installed cleanup
 * runtime. No runner lock is reclaimed, no create is replayed, and no tool
 * argument can supply an executor, closure callback or credential policy. */
export async function openInstalledGcpCleanupExecution(input: {
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  original?: InstalledGcpCleanupOrigin;
  platform: CePlatformService;
  resolveRuntime(request: CeTerraformRuntimeRequest): Promise<CeTerraformRuntimeOptions>;
}): Promise<InstalledGcpCleanupExecution> {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    platform = input.platform;
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region
  )
    throw new Error('Original GCP creation owner required for installed cleanup');
  const store = await platform.storage(owner),
    directory = store.directory;
  let unsubmitted: UnsubmittedGcpCreateSource | undefined;
  let hasUnsubmitted = true;
  try {
    await lstat(join(directory, unsubmittedGcpCreateReferenceName(receipt)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') hasUnsubmitted = false;
    else throw error;
  }
  if (hasUnsubmitted) {
    unsubmitted = await recoverUnsubmittedGcpCreateSource({
      store,
      owner,
      deployment,
      receipt,
      ...(input.original ? { expectedReference: input.original.reference } : {}),
    });
  }
  let unreleased: UnreleasedGcpCreateSource | undefined;
  let hasUnreleased = false,
    hasState = false,
    hasFailedLock = false;
  for (const [path, found] of [
    [
      join(directory, unreleasedGcpCreateReferenceName(receipt)),
      () => {
        hasUnreleased = true;
      },
    ],
    [
      join(directory, owner.deploymentId, 'terraform.tfstate'),
      () => {
        hasState = true;
      },
    ],
    [
      join(directory, owner.deploymentId, '.terraform-executor-lock/capture-unresolved.json'),
      () => {
        hasFailedLock = true;
      },
    ],
  ] as const) {
    try {
      await lstat(path);
      found();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  if (unsubmitted && hasUnreleased) {
    unsubmitted.close();
    throw new Error('Ambiguous original absent create proof');
  }
  if (!unsubmitted && (hasUnreleased || (!hasState && hasFailedLock))) {
    const groups = await recoverOriginalGcpReaderGroups({ store, owner, deployment, receipt });
    try {
      unreleased = await recoverUnreleasedGcpCreateSource({
        store,
        owner,
        deployment,
        receipt,
        capture: groups,
        ...(input.original ? { expectedReference: input.original.reference } : {}),
      });
    } catch (error) {
      groups.close();
      throw error;
    }
  }
  const absentCreate = unsubmitted ?? unreleased;
  const durable = absentCreate
    ? durableAbsentGcpCreateSource(absentCreate, owner, deployment, receipt, join(directory, owner.deploymentId))
    : input.original
      ? await openDurableGcpCreateSource({
          store,
          owner,
          deployment,
          receipt,
          original: input.original,
          platform,
        })
      : undefined;
  let source: Awaited<ReturnType<typeof recoverClosedGcpCreateReaders>>;
  try {
    source = await recoverClosedGcpCreateReaders({
      store,
      owner,
      deployment,
      receipt,
      ...(durable ? { durable } : {}),
    });
  } catch (error) {
    durable?.close();
    throw error;
  }
  let runtime: CeTerraformRuntimeOptions;
  let readerReference: CeImmutableRecord;
  try {
    readerReference = durable
      ? await source.readReference()
      : await readClosedGcpCreateReaderReference({ store, owner, deployment, receipt, capture: source });
    runtime = await input.resolveRuntime({
      owner,
      deployment,
      directory,
      resume: true,
      platform,
      cleanupSource: source,
      ...(absentCreate ? { absenceSource: absentCreate } : {}),
    });
    if (!runtime.execute || !runtime.googleAdc)
      throw new Error('Installed cleanup requires the original compiled executor and Google ADC policy');
  } catch (error) {
    source.close();
    throw error;
  }
  const execute = runtime.execute,
    policy = runtime.googleAdc;
  if (!execute || !policy) {
    source.close();
    throw new Error('Installed cleanup execution policy unavailable');
  }
  let adc: Promise<Awaited<ReturnType<typeof openGoogleAdcSession>>> | undefined;
  let lease: GoogleAdcLease | undefined;
  let retiring = false,
    active = 0,
    disposal: Promise<void> | undefined;
  const guard = async () => {
    await source.assertIndependentClosure();
    await store.verify();
    const current = await platform.storage(owner);
    if (
      current.directory !== directory ||
      fingerprint(current.owner) !== fingerprint(owner) ||
      fingerprint(store.owner) !== fingerprint(owner)
    )
      throw new Error('Original installed cleanup storage changed');
    await store.readImmutableBytes(readerReference);
    await source.assertIndependentClosure();
  };
  const acquire = () =>
    (adc ??= (async () => {
      await guard();
      lease = await policy.acquire({
        owner: structuredClone(owner),
        deployment: structuredClone(deployment),
        directory,
        resume: true,
      });
      return openGoogleAdcSession(lease, {
        owner,
        directory,
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
      });
    })());
  const withAdc = async <T>(operation: (session: Awaited<ReturnType<typeof openGoogleAdcSession>>) => Promise<T>) => {
    if (retiring) throw new Error('Original installed cleanup execution retired');
    active++;
    try {
      await guard();
      return await operation(await acquire());
    } finally {
      active--;
    }
  };
  const guardedExecute: Executor = (invocation) =>
    withAdc(async (session) => {
      if (invocation.cwd !== join(directory, owner.deploymentId))
        throw new Error('Original installed cleanup execution directory differs');
      const environment = { ...invocation.env, ...session.environment() };
      if (
        invocation.env.GOOGLE_APPLICATION_CREDENTIALS !== undefined &&
        invocation.env.GOOGLE_APPLICATION_CREDENTIALS !== environment.GOOGLE_APPLICATION_CREDENTIALS
      )
        throw new Error('Original installed cleanup ADC source differs');
      await session.verify(environment);
      return withFinalCheck(
        () => execute({ ...invocation, env: environment }),
        async () => {
          await session.verify(environment);
          await guard();
        },
        'Original installed cleanup execution and source verification failed',
      );
    });
  return Object.freeze({
    executionAuthorized: false as const,
    ...(absentCreate
      ? {
          ...(unreleased
            ? { unreleasedReference: unreleased.reference }
            : { unsubmittedReference: absentCreate.reference }),
          readAbsentState: async () => {
            await guard();
            const parent = absentCreate.originalInputs['deployment.json'].expectedParentIdentity;
            if (!parent) throw new Error('Original no-state directory identity missing');
            return {
              presence: 'absent' as const,
              directoryIdentitySha256: fingerprint(parent),
              observedAt: new Date().toISOString(),
            };
          },
        }
      : {}),
    readerReference,
    execute: guardedExecute,
    openSession: async (recovery?: CaptureCleanupRecovery) => {
      if (retiring) throw new Error('Original installed cleanup session retired');
      await guard();
      if (absentCreate && recovery) throw new Error('No-state verification cannot adopt a captured state recovery');
      const service = createCeTerraformService(async () => platform, {
        ...(absentCreate ? { unsubmittedGcpCreate: absentCreate } : {}),
        execute: guardedExecute,
        planSource: 'gcp-resource-plan-v1',
        assertApplyReady: guard,
        ...(recovery ? { captureCleanup: recovery } : {}),
      });
      const session = await service.open(owner, deployment, true);
      const guarded = Object.fromEntries(
        Object.entries(session).map(([name, operation]) => [
          name,
          typeof operation !== 'function'
            ? operation
            : async (...args: unknown[]) => {
                if (retiring) throw new Error('Original installed cleanup session retired');
                await guard();
                if (['plan', 'planAction', 'reviseConfiguration'].includes(name))
                  throw new Error('Original installed cleanup session permits reviewed destroy only');
                if (name === 'apply' && (args[0] as PlanReceipt)?.operation !== 'destroy')
                  throw new Error('Original installed cleanup cannot replay create or lifecycle plans');
                return withFinalCheck(() => operation(...args), guard, 'Original installed cleanup session changed');
              },
        ]),
      ) as unknown as TerraformSession;
      return Object.freeze(guarded);
    },
    assertIndependentClosure: guard,
    googleAdcEnvironment: () =>
      withAdc(async (session) => {
        const environment = session.environment();
        await session.verify(environment);
        return environment;
      }),
    close: () => {
      retiring = true;
      if (active) return Promise.reject(new Error('Original installed cleanup invocation remains in flight'));
      disposal ??= (async () => {
        await guard();
        if (adc) {
          let session: Awaited<ReturnType<typeof openGoogleAdcSession>>;
          try {
            session = await adc;
          } catch (error) {
            if (lease) await lease.closeAfterExecutorExit();
            else if (policy.closeFailedAcquisition) await policy.closeFailedAcquisition();
            else throw error;
            source.close();
            return;
          }
          await session.close();
        } else await policy.closeFailedAcquisition?.();
        source.close();
      })().catch((error) => {
        disposal = undefined;
        throw error;
      });
      return disposal;
    },
  });
}
