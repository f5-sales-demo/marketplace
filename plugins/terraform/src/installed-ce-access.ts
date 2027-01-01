import { randomUUID } from 'node:crypto';
import type { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { readOriginalGcpBootstrapVmSource } from './gcp-bootstrap-vm-binding';
import {
  closeOriginalGcpCeCampaignKey,
  openOriginalGcpCeCampaignKey,
  readOriginalGcpCeCampaignKey,
} from './gcp-ce-campaign-key';
import { closeOriginalGcpCeKeyScanCommand, openOriginalGcpCeKeyScanCommand } from './gcp-ce-keyscan-command';
import {
  bindOriginalQualifiedGcpCeObserverScanContext,
  openOriginalGcpCeSliTarget,
  readOriginalGcpCeSliTargetAndSerial,
} from './gcp-ce-sli-target';
import { openGcpCeWireKeyReader, readOriginalGcpCeWireKeys } from './gcp-ce-wire-key-reader';
import { openGcpCeHostTrustReader, readOriginalGcpCeHostTrust } from './gcp-observer-host-trust-reader';
import { assertOriginalQualifiedGcpObserverClientsContext } from './gcp-observer-qualified-clients';
import { compileOriginalGcpCeTrustMaterial } from './gcp-observer-trust-material';
import {
  assertOriginalApplyCallback,
  assertOriginalApplyLifetime,
  type OriginalApplyCallbackContext,
} from './installed-apply-controller';
import { linuxMonotonicMs } from './linux-clock';
import { bindOriginalAccessReaderCollection } from './original-access-reader-source';
import { prepareOriginalInputs } from './original-input-pair';
import { inspectFinalReaderReserve } from './reader-final-reserve';

type OriginalInstalledGcpCeAccessView = Awaited<
  ReturnType<Awaited<ReturnType<typeof openInstalledGcpCeAccess>>['read']>
>;
type CeBindingSources = Readonly<{
  vm: Awaited<ReturnType<typeof readOriginalGcpBootstrapVmSource>>;
  target: Awaited<ReturnType<typeof readOriginalGcpCeSliTargetAndSerial>>['target'];
  key: Awaited<ReturnType<typeof readOriginalGcpCeCampaignKey>>;
  host: Awaited<ReturnType<typeof readOriginalGcpCeHostTrust>>;
  wire: Awaited<ReturnType<typeof readOriginalGcpCeWireKeys>>;
}>;
const accessViews = new WeakMap<
  object,
  { callback: OriginalApplyCallbackContext; check(): Promise<CeBindingSources> }
>();
/** Revalidate the actual factory view; a copied readiness packet cannot mint source authority. */
export async function readOriginalInstalledGcpCeAccess(
  value: unknown,
  callback: OriginalApplyCallbackContext,
): Promise<OriginalInstalledGcpCeAccessView> {
  return (await readOriginalInstalledGcpCeBindingSources(value, callback)).view;
}

/** Only the issued view may supply the sources checked in its freshness checkpoint. */
export async function readOriginalInstalledGcpCeBindingSources(value: unknown, callback: OriginalApplyCallbackContext) {
  const origin = value && typeof value === 'object' ? accessViews.get(value) : undefined;
  if (!origin || origin.callback !== callback) throw new Error('Original ce access view and actual callback required');
  const checked = await origin.check();
  return Object.freeze({ view: value as OriginalInstalledGcpCeAccessView, ...checked });
}

export interface InstalledGcpCeAccessInput {
  readonly vm: unknown;
  readonly bootstrapVm: unknown;
  readonly bootstrap: unknown;
  readonly serial: unknown;
  readonly callback: OriginalApplyCallbackContext;
  readonly store: CeDeploymentStore;
}
/** Original CE source composition. Observer readiness may arrive later; only
 * its original native-qualified ABI capability can initialize a wire scan.
 * No commands, executors, fetch handlers, targets or receipt overrides. */
export async function openInstalledGcpCeAccess(input: InstalledGcpCeAccessInput) {
  const { vm, bootstrapVm, bootstrap, serial, callback, store } = input;
  const context = callback.original;
  const lifetime = () =>
    callback.phase === 'after' ? assertOriginalApplyCallback(callback) : assertOriginalApplyLifetime(callback);
  await lifetime();
  let preparedKey: Awaited<ReturnType<typeof openOriginalGcpCeCampaignKey>> | undefined;
  const [[originalVm, { target, originalTarget, originalSerial }], key] = await prepareOriginalInputs(
    () =>
      prepareOriginalInputs(
        () => readOriginalGcpBootstrapVmSource(bootstrapVm, bootstrap, callback, vm),
        async () => {
          const target = await openOriginalGcpCeSliTarget(vm, callback);
          const { target: originalTarget, serial: originalSerial } = await readOriginalGcpCeSliTargetAndSerial(
            target,
            serial,
            callback,
          );
          return { target, originalTarget, originalSerial };
        },
        'Original CE bootstrap VM and SLI target preparation failed',
      ),
    async () => {
      preparedKey = await openOriginalGcpCeCampaignKey({ vm: bootstrapVm, bootstrap, callback, store });
      return preparedKey;
    },
    'Original CE key and target preparation failed',
  ).catch((error: unknown) => {
    if (preparedKey) closeOriginalGcpCeCampaignKey(preparedKey);
    throw error;
  });
  const sources: Array<{ name: string; close(): void | Promise<void> }> = [
    { name: 'key', close: () => closeOriginalGcpCeCampaignKey(key) },
  ];
  let claimed = false,
    initialized = false,
    closing = false,
    closed = false,
    closureUnresolved = false;
  let failure: unknown;
  let pending: Promise<void> | undefined, closure: Promise<void> | undefined;
  let clients: unknown;
  let trust: Awaited<ReturnType<Awaited<ReturnType<typeof openGcpCeHostTrustReader>>['verify']>> | undefined;
  let wire: Awaited<ReturnType<Awaited<ReturnType<typeof openGcpCeWireKeyReader>>['scan']>> | undefined;
  const retain = async (phase: string, extra: Record<string, unknown> = {}) => {
    await store.verify();
    await store.write(`gcp-ce-access-${randomUUID()}.json`, {
      schemaVersion: 1,
      kind: 'original-installed-gcp-ce-access-event',
      phase,
      owner: context.owner,
      executor: callback.execution.identity,
      originalBudget: context.budget,
      instanceId: originalVm.instanceId,
      ...extra,
      guestAcceptanceComplete: false,
      executionAuthorized: false,
    });
  };
  const active = () => {
    if (closing || closed) throw new Error('Original CE access retired');
    if (failure) throw new Error('Original CE access refused; failure retained');
  };
  const readAccessInputs = () =>
    prepareOriginalInputs(
      () =>
        prepareOriginalInputs(
          () => readOriginalGcpBootstrapVmSource(bootstrapVm, bootstrap, callback, vm),
          () => readOriginalGcpCeCampaignKey(key, callback),
          'Original CE VM and campaign key checks failed',
        ),
      () => readOriginalGcpCeSliTargetAndSerial(target, serial, callback),
      'Original CE access sources failed',
    );
  const readTrustInputs = async () => {
    const [, host] = await prepareOriginalInputs(
      async () => {
        if (clients !== undefined) await assertOriginalQualifiedGcpObserverClientsContext(clients, callback);
      },
      async () => (trust ? readOriginalGcpCeHostTrust(trust) : undefined),
      'Original CE qualified clients and host trust checks failed',
    );
    return host;
  };
  const guard = async () => {
    await lifetime();
    await context.assertInputs();
    const [[[currentVm, currentKey], { target: currentTarget, serial: currentSerial }], host] =
      await prepareOriginalInputs(readAccessInputs, readTrustInputs, 'Original CE access and trust sources failed');
    if (
      currentVm.instanceId !== originalVm.instanceId ||
      currentVm.ownershipSha256 !== originalVm.ownershipSha256 ||
      currentTarget !== originalTarget ||
      JSON.stringify(currentSerial) !== JSON.stringify(originalSerial) ||
      currentKey.instanceId !== originalVm.instanceId
    )
      throw new Error('Original CE key/VM/SLI/serial source changed');
    if (host && (host.instanceId !== originalVm.instanceId || host.address !== originalTarget.address))
      throw new Error('Original CE host-trust target differs');
    await lifetime();
    return { vm: currentVm, target: currentTarget, key: currentKey, host };
  };
  const check = async () => {
    active();
    const checked = await guard();
    active();
    return checked;
  };
  const nativeSources: Record<string, unknown> = {};
  const own = <T extends { close(): void | Promise<void> }>(name: string, source: T): T => {
    if (['wire', 'trust', 'peer', 'delivery', 'abi', 'renewal'].includes(name)) nativeSources[name] = source;
    sources.push({ name, close: source.close.bind(source) });
    return source;
  };
  const initializationTimings: Array<{
    step: string;
    startedMs: number;
    finishedMs: number;
    outcome: 'completed' | 'refused';
  }> = [];
  const measureInitialization = async <T>(step: string, operation: () => Promise<T>): Promise<T> => {
    const startedMs = linuxMonotonicMs();
    let outcome: 'completed' | 'refused' = 'refused';
    try {
      const result = await operation();
      outcome = 'completed';
      return result;
    } finally {
      initializationTimings.push({ step, startedMs, finishedMs: linuxMonotonicMs(), outcome });
    }
  };
  const initialize = async (supplied: unknown) => {
    const [, { scanContext, command }] = await prepareOriginalInputs(
      () => measureInitialization('before-wire-inputs', check),
      async () => {
        const scanContext = await measureInitialization('scan-context', () =>
          bindOriginalQualifiedGcpCeObserverScanContext(target, supplied, callback),
        );
        const command = await measureInitialization('scan-command', () =>
          openOriginalGcpCeKeyScanCommand(scanContext, callback),
        );
        // Register the lease even if the concurrent CE access check refuses.
        sources.push({ name: 'command', close: () => closeOriginalGcpCeKeyScanCommand(command) });
        return { scanContext, command };
      },
      'Original CE observer and wire inputs failed',
    );
    clients = supplied;
    const wireReader = own('wire', await measureInitialization('wire-reader', () => openGcpCeWireKeyReader(command)));
    const scanned = await measureInitialization('wire-scan', () => wireReader.scan());
    wire = scanned;
    const [, hostReader] = await prepareOriginalInputs(
      () => measureInitialization('after-wire-inputs', check),
      async () => {
        const material = await measureInitialization('trust-material', () =>
          compileOriginalGcpCeTrustMaterial(scanContext, serial, scanned, callback),
        );
        // Register the reader even if the independent CE check refuses.
        return own(
          'trust',
          await measureInitialization('trust-reader', () => openGcpCeHostTrustReader(material, callback)),
        );
      },
      'Original CE access and trust reader preparation failed',
    );
    trust = await measureInitialization('trust-verification', () => hostReader.verify());
    await measureInitialization('publication-inputs', check);
    await retain('initialized', { initializationTimings });
    initialized = true;
  };
  try {
    await guard();
  } catch (error) {
    closeOriginalGcpCeCampaignKey(key);
    throw error;
  }
  const port = Object.freeze({
    initialize(supplied: unknown): Promise<void> {
      try {
        if (claimed) throw new Error('Original CE access initialization already claimed');
        active();
      } catch (error) {
        return Promise.reject(error);
      }
      claimed = true;
      pending = initialize(supplied).catch(async (error) => {
        failure ??= error;
        await retain('initialization-refused', {
          errorType: error instanceof Error ? error.name : typeof error,
          initializationTimings,
        });
        throw error;
      });
      return pending;
    },
    async read() {
      active();
      if (!initialized || !trust || !wire || clients === undefined)
        throw new Error('Original CE access not initialized');
      try {
        const [, checkedWire] = await prepareOriginalInputs(
          check,
          () => readOriginalGcpCeWireKeys(wire),
          'Original CE access and publication wire checks failed',
        );
        // The final freshness check already reopens the original key and host
        // trust. Publish those exact inputs after that check settles.
        const { key: checkedKey, host } = await check();
        if (!host) throw new Error('Original CE access host trust unavailable');
        const view = Object.freeze({
          callback,
          vm,
          bootstrapVm,
          bootstrap,
          key,
          trust,
          wire,
          target,
          clients,
          keyInput: checkedKey.key,
          hostInput: host.knownHosts,
          algorithm: checkedWire.algorithm,
          ownershipSha256: originalVm.ownershipSha256,
          guestAcceptanceComplete: false,
          executionAuthorized: false,
        });
        accessViews.set(view, {
          callback,
          check: async () => {
            const [verified, wire] = await prepareOriginalInputs(
              check,
              () => readOriginalGcpCeWireKeys(view.wire),
              'Original CE view and wire sources failed',
            );
            if (!verified.host) throw new Error('Original CE access host trust unavailable');
            active();
            return Object.freeze({ ...verified, host: verified.host, wire });
          },
        });
        return view;
      } catch (error) {
        failure ??= error;
        await retain('read-refused');
        throw error;
      }
    },
    close(finalCallback?: OriginalApplyCallbackContext): Promise<void> {
      if (closure) return closure;
      closing = true;
      closure = (async () => {
        let deadline = Math.min(context.budget.deadline + 300000, linuxMonotonicMs() + 300000);
        const after = finalCallback ?? (callback.phase === 'after' ? callback : undefined);
        if (after) {
          await assertOriginalApplyCallback(after);
          if (
            after.phase !== 'after' ||
            !after.reserve ||
            after.original !== context ||
            after.nonce !== callback.nonce ||
            after.execution.output !== callback.execution.output
          )
            throw new Error('Original CE final closure callback differs');
          deadline = inspectFinalReaderReserve(after.reserve).finalDeadlineMs;
        }
        let watching = true;
        const watch = (async () => {
          while (watching) {
            if (linuxMonotonicMs() >= deadline)
              throw new Error('Original CE source closure unresolved in final reserve');
            await Bun.sleep(100);
          }
        })();
        const failures: unknown[] = [];
        try {
          await Promise.race([pending?.catch(() => undefined) ?? Promise.resolve(), watch]);
          for (const source of [...sources].reverse()) {
            try {
              await Promise.race([Promise.resolve().then(() => source.close()), watch]);
            } catch (error) {
              failures.push(error);
              await retain('source-closure-refused', { source: source.name });
              if (linuxMonotonicMs() >= deadline) throw error;
            }
          }
          if (failures.length) throw new AggregateError(failures, 'Original CE source closure incomplete');
          await retain('closed', { failureRetained: !!failure });
          closed = true;
        } finally {
          watching = false;
        }
      })().catch(async (error) => {
        closureUnresolved = true;
        await retain('closure-unresolved');
        throw error;
      });
      return closure;
    },
    coverage: () =>
      Object.freeze({
        initialized,
        closed,
        claimed,
        failed: !!failure,
        closureUnresolved,
        guestAcceptanceComplete: false,
        executionAuthorized: false,
      }),
  });
  await bindOriginalAccessReaderCollection(port, {
    callback,
    family: 'ce',
    instanceId: originalVm.instanceId,
    sources: () => ({ ...nativeSources }),
  });
  return port;
}
