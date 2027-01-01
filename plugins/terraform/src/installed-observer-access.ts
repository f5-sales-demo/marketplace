import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { closeOriginalGcpObserverCampaignKey, openOriginalGcpObserverCampaignKey } from './gcp-observer-campaign-key';
import { openGcpObserverClientAbi } from './gcp-observer-client-abi';
import {
  closeOriginalGcpObserverClientAbiCommand,
  startOriginalGcpObserverClientAbiPreparation,
} from './gcp-observer-client-abi-command';
import { openGcpObserverClientAbiRenewal } from './gcp-observer-client-abi-renewal';
import {
  closeOriginalGcpObserverClientAbiRenewalCommand,
  openOriginalGcpObserverClientAbiRenewalCommand,
} from './gcp-observer-client-abi-renewal-command';
import {
  assertOriginalGcpObserverClientInstallationContext,
  closeOriginalGcpObserverClientInstallation,
  type OriginalGcpObserverClientInstallation,
  openGcpObserverClientDelivery,
  readOriginalGcpObserverClientInstallation,
} from './gcp-observer-client-delivery';
import {
  closeOriginalGcpObserverClientDeliveryCommand,
  openOriginalGcpObserverClientDeliveryCommand,
} from './gcp-observer-client-delivery-command';
import {
  closeOriginalGcpObserverClientPayload,
  openOriginalGcpObserverClientPayload,
} from './gcp-observer-client-payload';
import { openGcpObserverHostTrustReader } from './gcp-observer-host-trust-reader';
import {
  inspectOriginalGcpObserverVmAndSerial,
  readOriginalGcpObserverVmAndSerial,
} from './gcp-observer-insert-evidence';
import { assertOriginalQualifiedGcpObserverClientsContext } from './gcp-observer-qualified-clients';
import {
  closeOriginalGcpObserverSshCommand,
  openOriginalGcpObserverSshCommand,
  readOriginalGcpObserverSshCommandSources,
} from './gcp-observer-ssh-command';
import { openOriginalGcpObserverSshInputLease } from './gcp-observer-ssh-local-inputs';
import { openGcpObserverSshPeer } from './gcp-observer-ssh-peer';
import { compileOriginalGcpObserverTrustMaterial } from './gcp-observer-trust-material';
import { openGcpObserverWireKeyReader } from './gcp-observer-wire-key-reader';
import { type OriginalGcpSshClientProfile, readOriginalGcpSshClientProfile } from './gcp-ssh-client-profile';
import {
  assertOriginalApplyCallback,
  assertOriginalApplyGroupClosed,
  assertOriginalApplyLifetime,
  type OriginalApplyCallbackContext,
} from './installed-apply-controller';
import { linuxMonotonicMs } from './linux-clock';
import { bindOriginalAccessReaderCollection } from './original-access-reader-source';
import { prepareOriginalInputs, sharePendingOriginalRead } from './original-input-pair';
import { hasFinalReaderReserveExpired, inspectFinalReaderReserve } from './reader-final-reserve';

type OriginalInstalledGcpObserverAccessView = Awaited<
  ReturnType<Awaited<ReturnType<typeof openInstalledGcpObserverAccess>>['read']>
>;
type ObserverViewCheck = Readonly<{
  observed: Awaited<ReturnType<typeof readOriginalGcpObserverVmAndSerial>>['vm'];
  clients: Awaited<ReturnType<typeof assertOriginalQualifiedGcpObserverClientsContext>>;
}>;
type ObserverBindingSources = ObserverViewCheck & Awaited<ReturnType<typeof readOriginalGcpObserverSshCommandSources>>;
const accessViews = new WeakMap<
  object,
  {
    callback: OriginalApplyCallbackContext;
    check(): Promise<ObserverViewCheck>;
    readBindingSources(): Promise<ObserverBindingSources>;
  }
>();
function originalObserverAccess(value: unknown, callback: OriginalApplyCallbackContext) {
  const origin = value && typeof value === 'object' ? accessViews.get(value) : undefined;
  if (!origin || origin.callback !== callback)
    throw new Error('Original observer access view and actual callback required');
  return origin;
}
/** Revalidate the actual factory view; a copied readiness packet cannot mint source authority. */
export async function readOriginalInstalledGcpObserverAccess(
  value: unknown,
  callback: OriginalApplyCallbackContext,
): Promise<OriginalInstalledGcpObserverAccessView> {
  await originalObserverAccess(value, callback).check();
  return value as OriginalInstalledGcpObserverAccessView;
}

/** The verified view and command supply their own binding inputs under the same callback. */
export async function readOriginalInstalledGcpObserverBindingSources(
  value: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const checked = await originalObserverAccess(value, callback).readBindingSources();
  return Object.freeze({ view: value as OriginalInstalledGcpObserverAccessView, ...checked });
}

export interface InstalledGcpObserverAccessInput {
  readonly vm: unknown;
  readonly serial: unknown;
  readonly callback: OriginalApplyCallbackContext;
  readonly store: CeDeploymentStore;
  /** The enclosing installed factory opens the shipped profile without overrides. */
  readonly profile: OriginalGcpSshClientProfile;
  /** Explicit durable original installation selects read-only ABI renewal;
   * a failed or expired renewal never falls back to delivery. */
  readonly installation?: OriginalGcpObserverClientInstallation;
}

/** Concrete source composition only. Every command, trust record and reply is
 * issued by the original production source; no executor, fetch or command seam.
 * The owner keeps VM/serial/profile sources open through dependent settlement,
 * and retires the durable installation only after final capture/cleanup. */
export async function openInstalledGcpObserverAccess(input: InstalledGcpObserverAccessInput) {
  const { vm, serial, callback, store, profile } = input;
  const context = callback.original;
  const renewal = input.installation !== undefined;
  let installation = input.installation;
  const lifetime = () =>
    callback.phase === 'after' ? assertOriginalApplyCallback(callback) : assertOriginalApplyLifetime(callback);
  await lifetime();
  const { vm: original, serial: originalSerial } = await readOriginalGcpObserverVmAndSerial(vm, serial, callback);
  await readOriginalGcpSshClientProfile(profile);
  await store.verify();
  if (
    context.inputs['workspace:gcp-terraform-input-identity.json']?.path !==
      join(store.directory, 'gcp-terraform-input-identity.json') ||
    (['provider', 'engine', 'account', 'region', 'deploymentId'] as const).some(
      (name) => store.owner[name] !== context.owner[name],
    )
  )
    throw new Error('Original observer access store and context differ');
  if (renewal) await assertOriginalGcpObserverClientInstallationContext(installation, callback);

  let claimed = false,
    initialized = false,
    closing = false,
    closed = false,
    closureUnresolved = false;
  let failure: unknown;
  let clientDeliveryAttempted = false;
  let pending: Promise<AccessView> | undefined, closure: Promise<void> | undefined;
  const sources: Array<{ name: string; close(): void | Promise<void> }> = [];
  type AccessView = Readonly<{
    callback: OriginalApplyCallbackContext;
    vm: unknown;
    key: Awaited<ReturnType<typeof openOriginalGcpObserverCampaignKey>>;
    trust: Awaited<ReturnType<Awaited<ReturnType<typeof openGcpObserverHostTrustReader>>['verify']>>;
    peer: Awaited<ReturnType<Awaited<ReturnType<typeof openGcpObserverSshPeer>>['probe']>>;
    clients:
      | Awaited<ReturnType<Awaited<ReturnType<typeof openGcpObserverClientAbi>>['verify']>>
      | Awaited<ReturnType<Awaited<ReturnType<typeof openGcpObserverClientAbiRenewal>>['verify']>>;
    command: Awaited<ReturnType<typeof openOriginalGcpObserverSshCommand>>;
    localInputs: Awaited<ReturnType<typeof openOriginalGcpObserverSshInputLease>>;
    guestAcceptanceComplete: false;
    executionAuthorized: false;
  }>;
  let value: AccessView | undefined;
  const timings: Array<{
    step: string;
    startedMs: number;
    finishedMs: number;
    outcome: 'completed' | 'refused';
  }> = [];
  const measure = async <T>(step: string, operation: () => Promise<T>): Promise<T> => {
    const startedMs = linuxMonotonicMs();
    let outcome: 'completed' | 'refused' = 'refused';
    try {
      const result = await operation();
      outcome = 'completed';
      return result;
    } finally {
      timings.push({ step, startedMs, finishedMs: linuxMonotonicMs(), outcome });
    }
  };
  let timingsRetained = false;
  const retain = async (phase: string, extra: Record<string, unknown> = {}) => {
    await store.verify();
    const includeTimings =
      timings.length > 0 && !timingsRetained && (phase === 'initialization-refused' || phase === 'closed');
    await store.write(`gcp-observer-access-${randomUUID()}.json`, {
      schemaVersion: 1,
      kind: 'original-installed-gcp-observer-access-event',
      phase,
      owner: context.owner,
      executor: callback.execution.identity,
      instanceId: original.instanceId,
      mode: renewal ? 'renewal' : 'initial',
      originalBudget: context.budget,
      ...extra,
      ...(includeTimings ? { timings: [...timings] } : {}),
      guestAcceptanceComplete: false,
      executionAuthorized: false,
    });
    if (includeTimings) timingsRetained = true;
  };
  const verifyObserved = ({
    vm: current,
    serial: currentSerial,
  }: Awaited<ReturnType<typeof readOriginalGcpObserverVmAndSerial>>) => {
    if (current.instanceId !== original.instanceId || JSON.stringify(currentSerial) !== JSON.stringify(originalSerial))
      throw new Error('Original observer access VM or serial source changed');
    return current;
  };
  type Stage = 'peer-handoff' | 'abi-preparation' | 'publication';
  const guard = async <T>(read: () => Promise<T>, stage?: Stage) => {
    const verify = <T>(step: string, operation: () => Promise<T>) =>
      stage ? measure(`${stage}:${step}`, operation) : operation();
    await verify('callback-before', lifetime);
    await verify('original-inputs', () => context.assertInputs());
    const [observed] = await prepareOriginalInputs(
      () => verify('vm-serial', read),
      async () => {
        await verify('client-profile', () => readOriginalGcpSshClientProfile(profile));
        await verify('store', () => store.verify());
        if (renewal || installation)
          await verify('installation', () =>
            assertOriginalGcpObserverClientInstallationContext(installation, callback),
          );
      },
      'Original observer access guard failed',
    );
    await verify('callback-after', lifetime);
    return observed;
  };
  const assertActive = () => {
    if (closing || closed) throw new Error('Original observer access retired');
    if (failure) throw new Error('Original observer access refused; failure retained');
  };
  const nativeSources: Record<string, unknown> = {};
  const own = <T extends { close(): void | Promise<void> }>(name: string, source: T): T => {
    if (['wire', 'trust', 'peer', 'delivery', 'abi', 'renewal'].includes(name)) nativeSources[name] = source;
    sources.push({ name, close: source.close.bind(source) });
    return source;
  };
  const ownReference = <T>(name: string, reference: T, close: (value: T) => void): T => {
    sources.push({ name, close: () => close(reference) });
    return reference;
  };
  const check = async <T>(read: () => Promise<T>, stage?: Stage) => {
    assertActive();
    const observed = await guard(read, stage);
    assertActive();
    return observed;
  };
  const checkOriginal = (stage?: Stage) =>
    check(async () => verifyObserved(await readOriginalGcpObserverVmAndSerial(vm, serial, callback)), stage);
  const initialize = async () => {
    const [, [key, wireReader]] = await prepareOriginalInputs(
      () => measure('before-wire-inputs', () => checkOriginal()),
      () =>
        prepareOriginalInputs(
          async () =>
            ownReference(
              'campaign-key',
              await measure('campaign-key', () => openOriginalGcpObserverCampaignKey(vm, callback, store)),
              closeOriginalGcpObserverCampaignKey,
            ),
          async () =>
            own('wire', await measure('wire-reader', () => openGcpObserverWireKeyReader(vm, callback, profile))),
          'Original observer key and wire preparation failed',
        ),
      'Original observer wire admission failed',
    );
    const wire = await measure('wire-scan', () => wireReader.scan());
    const [, trustReader] = await prepareOriginalInputs(
      () => measure('after-wire-inputs', () => checkOriginal()),
      async () => {
        const material = await measure('trust-material', () =>
          compileOriginalGcpObserverTrustMaterial(vm, serial, wire, callback),
        );
        return own('trust', await measure('trust-reader', () => openGcpObserverHostTrustReader(material, callback)));
      },
      'Original observer wire and trust reader preparation failed',
    );
    const trust = await measure('trust-verification', () => trustReader.verify());
    const [, command] = await prepareOriginalInputs(
      () => measure('after-trust-inputs', () => checkOriginal()),
      async () =>
        ownReference(
          'ssh-command',
          await measure('ssh-command', () => openOriginalGcpObserverSshCommand(trust, key, profile, callback)),
          closeOriginalGcpObserverSshCommand,
        ),
      'Original observer SSH command preparation failed',
    );
    const localInputs = own(
      'ssh-inputs',
      await measure('ssh-input-lease', () => openOriginalGcpObserverSshInputLease(command, callback)),
    );
    const peerReader = own('peer', await measure('peer-reader', () => openGcpObserverSshPeer(command)));
    const [peer, payload] = renewal
      ? ([await measure('peer-probe', () => peerReader.probe()), undefined] as const)
      : await prepareOriginalInputs(
          () => measure('peer-probe', () => peerReader.probe()),
          async () =>
            ownReference(
              'payload',
              await measure('delivery-payload', () => openOriginalGcpObserverClientPayload(profile, callback)),
              closeOriginalGcpObserverClientPayload,
            ),
          'Original observer delivery preparation failed',
        );
    let clients: AccessView['clients'];
    if (!payload) {
      const [, abiCommand] = await prepareOriginalInputs(
        () => checkOriginal('peer-handoff'),
        async () =>
          ownReference(
            'renewal-command',
            await measure('renewal-command', () =>
              openOriginalGcpObserverClientAbiRenewalCommand(installation, peer, callback),
            ),
            closeOriginalGcpObserverClientAbiRenewalCommand,
          ),
        'Original observer renewal handoff failed',
      );
      const abiReader = own(
        'renewal',
        await measure('renewal-reader', () => openGcpObserverClientAbiRenewal(abiCommand)),
      );
      clients = await measure('renewal-verification', () => abiReader.verify());
    } else {
      const [, deliveryCommand] = await prepareOriginalInputs(
        () => checkOriginal('peer-handoff'),
        async () =>
          ownReference(
            'delivery-command',
            await measure('delivery-command', () =>
              openOriginalGcpObserverClientDeliveryCommand(peer, payload, callback),
            ),
            closeOriginalGcpObserverClientDeliveryCommand,
          ),
        'Original observer delivery handoff failed',
      );
      const deliveryReader = own(
        'delivery',
        await measure('delivery-reader', () => openGcpObserverClientDelivery(deliveryCommand)),
      );
      clientDeliveryAttempted = true;
      const delivery = await measure('delivery', () => deliveryReader.deliver());
      const preparation = startOriginalGcpObserverClientAbiPreparation(delivery, callback);
      const [, abiCommand] = await prepareOriginalInputs(
        async () => {
          // Preserve original installed bytes even if independent ABI qualification fails.
          installation = await measure('installation-evidence', () => preparation.installation);
          await measure('retain-installed', () => retain('installed'));
          await checkOriginal('abi-preparation');
        },
        async () =>
          ownReference(
            'abi-command',
            await measure('abi-command', () => preparation.command),
            closeOriginalGcpObserverClientAbiCommand,
          ),
        'Original observer ABI preparation failed',
      );
      const abiReader = own('abi', await measure('abi-reader', () => openGcpObserverClientAbi(abiCommand)));
      clients = await measure('abi-verification', () => abiReader.verify());
    }
    assertActive();
    const published: AccessView = Object.freeze({
      callback,
      vm,
      key,
      trust,
      peer,
      clients,
      command,
      localInputs,
      guestAcceptanceComplete: false,
      executionAuthorized: false,
    });
    await measure('retain-initialized', () => retain('initialized'));
    // Recheck each original source after the receipt is retained. Both must
    // settle within the same callback before the view can be issued.
    await prepareOriginalInputs(
      () => checkOriginal('publication'),
      () =>
        prepareOriginalInputs(
          () =>
            measure('publication:qualified-clients', () =>
              assertOriginalQualifiedGcpObserverClientsContext(clients, callback),
            ),
          () => measure('publication:ssh-inputs', () => localInputs.assertOriginal()),
          'Original observer qualified client and SSH input publication checks failed',
        ),
      'Original observer publication sources failed',
    );
    await measure('publication:lifetime', lifetime);
    assertActive();
    value = published;
    const checkView = sharePendingOriginalRead(async () => {
      if (!initialized || !value) throw new Error('Original observer access view is not initialized');
      return check(() =>
        inspectOriginalGcpObserverVmAndSerial(vm, serial, callback, async (source) => {
          const observed = verifyObserved(source);
          const checkedClients = await assertOriginalQualifiedGcpObserverClientsContext(published.clients, callback);
          await published.localInputs.assertOriginal();
          return Object.freeze({ observed, clients: checkedClients });
        }),
      );
    });
    const checkBindingSources = sharePendingOriginalRead(async () => {
      const [checked, commandSources] = await prepareOriginalInputs(
        checkView,
        () => readOriginalGcpObserverSshCommandSources(published.command, published.trust, published.key, callback),
        'Original observer view and SSH sources failed',
      );
      return Object.freeze({ ...checked, ...commandSources });
    });
    accessViews.set(published, {
      callback,
      check: checkView,
      readBindingSources: async () => {
        assertActive();
        const checked = await checkBindingSources();
        assertActive();
        return checked;
      },
    });
    initialized = true;
    return published;
  };
  await checkOriginal();
  const readInstallation = async () => {
    if (!installation) throw new Error('Original observer installation unavailable');
    await readOriginalGcpObserverClientInstallation(installation);
    return installation;
  };
  const port = Object.freeze({
    initialize(): Promise<AccessView> {
      try {
        if (claimed) throw new Error('Original observer access initialization already claimed');
        assertActive();
      } catch (error) {
        return Promise.reject(error);
      }
      claimed = true;
      pending = initialize().catch(async (error) => {
        failure ??= error;
        await retain('initialization-refused', { errorType: error instanceof Error ? error.name : typeof error });
        throw error;
      });
      return pending;
    },
    async read() {
      assertActive();
      if (!initialized || !value) throw new Error('Original observer access not initialized');
      try {
        await originalObserverAccess(value, callback).check();
        return value;
      } catch (error) {
        failure ??= error;
        await retain('read-refused');
        throw error;
      }
    },
    /** This historical installation survives source closure for explicit renewal.
     * Its owning campaign must retire it after all dependents settle. */
    readInstallation,
    async closeOwnedInstallation() {
      if (!closed) throw new Error('Original observer access must close before installation retirement');
      if (clientDeliveryAttempted) closeOriginalGcpObserverClientInstallation(await readInstallation());
    },
    close(finalCallback?: OriginalApplyCallbackContext): Promise<void> {
      if (closure) return closure;
      closing = true;
      closure = (async () => {
        let deadline = Math.min(context.budget.deadline + 300000, linuxMonotonicMs() + 300000);
        if (finalCallback) {
          if (
            finalCallback.phase !== 'after' ||
            !finalCallback.reserve ||
            finalCallback.original !== context ||
            finalCallback.nonce !== callback.nonce ||
            finalCallback.execution.output !== callback.execution.output
          )
            throw new Error('Original observer final closure callback differs');
          const reserve = finalCallback.reserve;
          try {
            await assertOriginalApplyCallback(finalCallback);
          } catch (error) {
            if (!hasFinalReaderReserveExpired(reserve)) throw error;
          }
          if (hasFinalReaderReserveExpired(reserve)) {
            await assertOriginalApplyGroupClosed(finalCallback);
            // Drain already-owned sources after proof of physical closure.
            deadline = linuxMonotonicMs() + 300000;
          } else deadline = inspectFinalReaderReserve(reserve).finalDeadlineMs;
        }
        let watching = true;
        const watch = (async () => {
          while (watching) {
            if (linuxMonotonicMs() >= deadline)
              throw new Error('Original observer source closure unresolved in final reserve');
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
          if (failures.length) throw new AggregateError(failures, 'Original observer source closure incomplete');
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
        clientDeliveryAttempted,
        mode: renewal ? 'renewal' : 'initial',
        guestAcceptanceComplete: false,
        executionAuthorized: false,
      }),
  });
  await bindOriginalAccessReaderCollection(port, {
    callback,
    family: 'observer',
    instanceId: original.instanceId,
    sources: () => ({ ...nativeSources }),
  });
  return port;
}
