/** Actual original issuers and native children; offline cloud replies and an
 * intentionally empty ELF keyscan source. No SSH or executor override. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { bindOriginalGcpCampaignAccess, prepareOriginalGcpCampaignAccess } from '../src/gcp-campaign-access';
import {
  collectOriginalGcpObserverInsertIdentity,
  collectOriginalGcpObserverSerialEvidence,
  collectOriginalGcpObserverVmEvidence,
} from '../src/gcp-observer-insert-evidence';
import { closeOriginalGcpSshClientProfile, openGcpSshClientProfile } from '../src/gcp-ssh-client-profile';
import { assertOriginalApplyCallback, type OriginalApplyCallbackContext } from '../src/installed-apply-controller';
import { openInstalledGcpObserverAccess } from '../src/installed-observer-access';
import { linuxMonotonicMs } from '../src/linux-clock';
import { prepareOriginalInputs } from '../src/original-input-pair';
import { inspectFinalReaderReserve } from '../src/reader-final-reserve';
import { type ObserverInsertFixtureInput, withObserverInsert } from './fixtures/observer-insert.fixture';

function copyOpaque(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Original fixture reference required');
  return { ...value };
}

test('observer ABI preparation overlaps installation retention and waits for it before release', async () => {
  const installation = Promise.withResolvers<void>();
  const command = Promise.withResolvers<object>();
  let preparing = false;
  let ready = false;
  const operation = prepareOriginalInputs(
    () => installation.promise,
    () => {
      preparing = true;
      return command.promise;
    },
    'Original observer ABI preparation failed',
  ).then(([, value]) => {
    ready = true;
    return value;
  });
  expect(preparing).toBe(true);
  const prepared = {};
  command.resolve(prepared);
  await Bun.sleep(0);
  expect(ready).toBe(false);
  installation.resolve();
  expect(await operation).toBe(prepared);
});

test('observer ABI preparation drains the command when installation retention refuses', async () => {
  const command = Promise.withResolvers<object>();
  const refusal = new Error('Original installation retention refused');
  let settled = false;
  const operation = prepareOriginalInputs(
    async () => {
      throw refusal;
    },
    () => command.promise,
    'Original observer ABI preparation failed',
  ).finally(() => {
    settled = true;
  });
  const outcome = operation.catch((error: unknown) => error);
  await Bun.sleep(0);
  expect(settled).toBe(false);
  command.resolve({});
  expect(await outcome).toBe(refusal);
});

test('observer payload preparation overlaps the peer probe and retains both original sources', async () => {
  const peer = Promise.withResolvers<object>();
  const archive = {};
  let started = false;
  const operation = prepareOriginalInputs(
    () => peer.promise,
    async () => {
      started = true;
      return archive;
    },
    'Original observer delivery preparation failed',
  );

  const originalPeer = {};
  expect(started).toBe(true);
  peer.resolve(originalPeer);
  const [preparedPeer, preparedArchive] = await operation;
  expect(preparedPeer).toBe(originalPeer);
  expect(preparedArchive).toBe(archive);
});

async function withAccess(
  run: (
    input: Parameters<typeof openInstalledGcpObserverAccess>[0],
    cloud: ObserverInsertFixtureInput['cloudHook'],
  ) => Promise<void>,
  finalRun?: (callback: OriginalApplyCallbackContext) => Promise<void>,
  finalClock?: () => number,
) {
  let store: CeDeploymentStore | undefined;
  await withObserverInsert(
    async (input) => {
      if (!store) throw new Error('Original campaign store required');
      const identity = await collectOriginalGcpObserverInsertIdentity(input);
      const vm = await collectOriginalGcpObserverVmEvidence({
        identity,
        callback: input.callback,
        reader: input.cloudReader,
      });
      const serial = await collectOriginalGcpObserverSerialEvidence(vm, '0');
      const root = join(store.directory, 'offline-empty-client-profile');
      await mkdir(join(root, 'bin'), { recursive: true, mode: 0o700 });
      const bytes = await readFile('/usr/bin/true');
      const files: Record<string, string> = {};
      for (const name of ['ssh', 'ssh-keyscan', 'ssh-keygen']) {
        await writeFile(join(root, 'bin', name), bytes, { mode: 0o700 });
        files[name] = createHash('sha256').update(bytes).digest('hex');
      }
      const profile = await openGcpSshClientProfile(root, { pins: { version: '10.6p2', files } });
      try {
        await run({ vm, serial, callback: input.callback, store, profile }, input.cloudHook);
      } finally {
        closeOriginalGcpSshClientProfile(profile);
      }
    },
    undefined,
    finalRun,
    async (intent, originalStore) => {
      store = originalStore;
      if (!intent.observer || !intent.initialAccess) throw new Error('Original campaign scope required');
      const request = { platformContext: intent.platformContext, sshSourceCidr: intent.observer.sshSourceCidr };
      const access = await prepareOriginalGcpCampaignAccess(store, request);
      intent.observer.publicKey = access.observerPublicKey;
      intent.initialAccess.publicKey = access.cePublicKey;
      await bindOriginalGcpCampaignAccess(store, { ...request, ...access, intentSha256: fingerprint(intent).slice(7) });
    },
    false,
    finalClock ? { finalClock } : {},
  );
}

test('observer access rejects copied VM, serial, callback and profile before source execution', async () => {
  await withAccess(async (input) => {
    const names = await readdir(input.callback.original.executionDirectory);
    for (const changed of [
      { vm: copyOpaque(input.vm) },
      { serial: copyOpaque(input.serial) },
      { callback: { ...input.callback } },
      { profile: { ...input.profile } },
    ])
      await expect(openInstalledGcpObserverAccess({ ...input, ...changed })).rejects.toThrow('Original');
    expect(await readdir(input.callback.original.executionDirectory)).toEqual(names);
  });
}, 120000);

test('observer access closes before initialization without submitting or adopting any source', async () => {
  await withAccess(async (input) => {
    const access = await openInstalledGcpObserverAccess(input);
    expect(access.coverage().initialized).toBe(false);
    await expect(access.closeOwnedInstallation()).rejects.toThrow('access must close');
    const closed = access.close();
    expect(access.close()).toBe(closed);
    await closed;
    await access.closeOwnedInstallation();
    await expect(access.readInstallation()).rejects.toThrow('installation unavailable');
    expect(access.coverage().closed).toBe(true);
    expect(access.coverage().guestAcceptanceComplete).toBe(false);
    await expect(access.initialize()).rejects.toThrow('retired');
    await expect(access.read()).rejects.toThrow('retired');
  });
}, 120000);

test('empty original native wire output retains refusal and prevents replay and client delivery', async () => {
  await withAccess(async (input, cloud) => {
    let instanceReads = 0;
    let diskReads = 0;
    cloud.run = (path) => {
      if (path.includes('/instances/') && !path.includes('/serialPort')) instanceReads++;
      if (path.includes('/disks/')) diskReads++;
    };
    const access = await openInstalledGcpObserverAccess(input);
    await expect(access.initialize()).rejects.toThrow('One complete original VM wire key');
    expect(instanceReads).toBeLessThan(18);
    expect(diskReads).toBeLessThan(18);
    cloud.run = undefined;
    expect(access.coverage().failed).toBe(true);
    expect(access.coverage().initialized).toBe(false);
    expect(access.coverage().clientDeliveryAttempted).toBe(false);
    await expect(access.initialize()).rejects.toThrow('claimed');
    await expect(access.read()).rejects.toThrow('refused');
    await access.close();
    await access.closeOwnedInstallation();
    expect(access.coverage().failed).toBe(true);
    expect(access.coverage().guestAcceptanceComplete).toBe(false);
    const names = await readdir(input.store.directory);
    const events = await Promise.all(
      names.filter((name) => name.startsWith('gcp-observer-access-')).map((name) => input.store.read(name)),
    );
    const refused = events.find((event) => (event as { phase: string }).phase === 'initialization-refused') as
      | { timings?: Array<{ step: string; startedMs: number; finishedMs: number; outcome: string }> }
      | undefined;
    const wire = refused?.timings?.find((timing) => timing.step === 'wire-scan');
    expect(wire?.outcome).toBe('refused');
    expect(wire?.finishedMs).toBeGreaterThanOrEqual(wire?.startedMs ?? Infinity);
  });
}, 120000);

test('an explicit unavailable renewal never starts initial client delivery', async () => {
  await withAccess(async (input) => {
    const names = await readdir(input.callback.original.executionDirectory);
    for (const installation of [
      null,
      { schemaVersion: 1, kind: 'original-gcp-observer-client-installation-reference' },
    ]) {
      await expect(
        openInstalledGcpObserverAccess({
          ...input,
          installation: installation as unknown as typeof input.installation,
        }),
      ).rejects.toThrow('Original');
    }
    expect(await readdir(input.callback.original.executionDirectory)).toEqual(names);
  });
}, 120000);

test('a missing campaign key settles wire preparation without starting a native reader', async () => {
  await withAccess(async (input) => {
    const access = await openInstalledGcpObserverAccess(input);
    try {
      await unlink(join(input.store.directory, 'gcp-campaign-access', 'observer_key'));
      await expect(access.initialize()).rejects.toThrow();
      const root = input.callback.original.executionDirectory;
      const wire = (await readdir(root)).filter((name) => name.startsWith('gcp-wire-key-readers-'));
      expect(wire).toHaveLength(1);
      expect(await readdir(join(root, wire[0]))).not.toContain('executor-diagnostics');
      expect(access.coverage().clientDeliveryAttempted).toBe(false);
    } finally {
      await access.close();
      await access.closeOwnedInstallation();
    }
  });
}, 120000);

test('a refused final closure retains its unresolved state and cannot report source closure', async () => {
  await withAccess(async (input) => {
    const access = await openInstalledGcpObserverAccess(input);
    await expect(access.close({ ...input.callback })).rejects.toThrow('Original');
    expect(access.coverage().closed).toBe(false);
    expect(access.coverage().closureUnresolved).toBe(true);
    expect(access.coverage().clientDeliveryAttempted).toBe(false);
    await expect(access.initialize()).rejects.toThrow('retired');
  });
}, 120000);

test('observer access verifies its VM and serial together at each admission boundary', async () => {
  await withAccess(async (input, cloud) => {
    const hits = { vm: 0, disk: 0 };
    const overlap = Promise.withResolvers<void>();
    let active = 0,
      peak = 0;
    cloud.run = async (path) => {
      const collection = path.split('/').at(-2);
      if (collection === 'instances') hits.vm++;
      else if (collection === 'disks') hits.disk++;
      else return;
      if (hits.vm + hits.disk > 2) return;
      peak = Math.max(peak, ++active);
      if (active === 2) overlap.resolve();
      const bound = setTimeout(overlap.resolve, 2000);
      try {
        await overlap.promise;
      } finally {
        clearTimeout(bound);
        active--;
      }
    };
    const access = await openInstalledGcpObserverAccess(input);
    try {
      expect(hits).toEqual({ vm: 4, disk: 4 });
      expect(peak).toBe(2);
    } finally {
      await access.close();
    }
  });
}, 120000);

test('acknowledged original closure retires observer access after the capture reserve expires', async () => {
  let access: Awaited<ReturnType<typeof openInstalledGcpObserverAccess>> | undefined;
  let now: number | undefined;
  let verified = false;
  await withAccess(
    async (input) => {
      access = await openInstalledGcpObserverAccess(input);
      await expect(access.initialize()).rejects.toThrow('One complete original VM wire key');
    },
    async (final) => {
      if (!access || !final.reserve) throw new Error('Original observer access and final reserve required');
      const reserve = inspectFinalReaderReserve(final.reserve);
      now = reserve.finalDeadlineMs + 1;
      await expect(assertOriginalApplyCallback(final)).rejects.toThrow('reserve is exhausted');
      const closing = access.close(final);
      expect(access.close(final)).toBe(closing);
      await closing;
      expect(access.coverage()).toMatchObject({
        closed: true,
        failed: true,
        initialized: false,
        guestAcceptanceComplete: false,
        closureUnresolved: false,
      });
      await expect(access.read()).rejects.toThrow('retired');
      await expect(assertOriginalApplyCallback(final)).rejects.toThrow('reserve is exhausted');
      expect(inspectFinalReaderReserve(final.reserve)).toEqual(reserve);
      verified = true;
    },
    () => now ?? linuxMonotonicMs(),
  );
  expect(verified).toBe(true);
}, 120000);
