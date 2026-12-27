import { expect, test } from 'bun:test';
import { mkdirSync, renameSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import {
  assertOriginalInstalledGcpFinalCloudReader,
  openInstalledGcpCloudSerialReader,
} from '../src/gcp-cloud-serial-reader';
import { captureOriginalGcpObserverImage, openInstalledGcpObserverImageReader } from '../src/gcp-observer-image';
import {
  collectOriginalGcpObserverInsertIdentity,
  readOriginalGcpObserverInsertIdentity,
} from '../src/gcp-observer-insert-evidence';
import { isOriginalApplyLifetimeEndCause, type OriginalApplyCallbackContext } from '../src/installed-apply-controller';
import { type FinalVmCaptureTiming, openInstalledVmCapture } from '../src/installed-vm-capture';
import { serializeInstalledVmCapture } from '../src/installed-vm-operation-queue';
import { linuxMonotonicMs } from '../src/linux-clock';
import { withEarlyVmFixture } from './fixtures/early-gcp-vm.fixture';
import { withObserverInsert } from './fixtures/observer-insert.fixture';

test('current CE collector retains pending insertion, binds the original VM and attributes serial without guest acceptance', async () => {
  await withEarlyVmFixture(
    async (input) => {
      const stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      input.state.vmUnavailable = true;
      expect(await stage.reconcile(input.identity.nodeName)).toBeNull();
      input.state.vmUnavailable = false;
      const vm = await stage.reconcile(input.identity.nodeName);
      expect(vm?.instanceId).toBe(input.state.vm.id as string);
      const serial = await stage.captureSerial(input.identity.nodeName, '0');
      expect(await stage.readSerialPacket(input.identity.nodeName, input.callback)).toBe(serial);
      expect(Object.isFrozen(serial)).toBe(true);
      expect(serial.source.contents).toBe(`original-node-serial${String.fromCharCode(10)}`);
      if (!vm) throw new Error('Original VM required');
      expect(serial.source.instanceId).toBe(vm.instanceId);
      expect(stage.coverage()).toMatchObject({
        expected: 4,
        ready: 1,
        vmCoverageComplete: false,
        guestAcceptanceComplete: false,
        executionAuthorized: false,
      });
      expect((await readdir(stage.directory)).some((name) => name.includes('serial'))).toBe(true);
    },
    undefined,
    undefined,
    true,
  );
}, 60000);

test('current observer collector keeps its distinct disk, image and original serial source', async () => {
  await withObserverInsert(
    async (input) => {
      const stage = await openInstalledVmCapture({
        callback: input.callback,
        baseline: input.baseline,
        reader: input.cloudReader,
      });
      const identity = await collectOriginalGcpObserverInsertIdentity(input);
      await stage.admitObserver(identity);
      const name = String(input.request.name);
      const vm = await stage.reconcile(name);
      if (vm?.kind !== 'original-gcp-observer-vm-evidence') throw new Error('Original observer VM required');
      expect(vm.instanceId).toBe(String(input.operation.targetId));
      expect(vm.diskId).toBe(String(input.disk.id));
      expect(vm.imageId).toBe('2662590172755341454');
      const serial = await stage.captureSerial(name, '0');
      expect(serial.source.contents).toBe(`original-observer-serial${String.fromCharCode(10)}`);
      expect(stage.coverage().guestAcceptanceComplete).toBe(false);
    },
    undefined,
    undefined,
    undefined,
    true,
  );
}, 60000);

test.each(['first read', 'concurrent first reads', 'replaced prefix', 'disk replaced during poll'])(
  'final observer trust waits for a complete unchanged serial prefix (%s)',
  async (scenario) => {
    let original: Parameters<Parameters<typeof withObserverInsert>[0]>[0] | undefined;
    let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
    await withObserverInsert(
      async (input) => {
        original = input;
        stage = await openInstalledVmCapture({
          callback: input.callback,
          baseline: input.baseline,
          reader: input.cloudReader,
        });
        expect(stage.coverage().ready).toBe(0);
      },
      undefined,
      async (callback) => {
        if (!original || !stage || !callback.reserve) throw new Error('Original final observer fixture required');
        const imageReader = await openInstalledGcpObserverImageReader(
          callback.original,
          callback,
          original.imageFetcher,
        );
        const image = await captureOriginalGcpObserverImage(imageReader);
        const identity = await collectOriginalGcpObserverInsertIdentity({ ...original, callback, imageReader, image });
        await expect(readOriginalGcpObserverInsertIdentity(identity)).rejects.toThrow('requires its final callback');
        await expect(readOriginalGcpObserverInsertIdentity(identity, { ...callback })).rejects.toThrow(
          'final callback',
        );
        await expect(collectOriginalGcpObserverInsertIdentity({ ...original, callback })).rejects.toThrow(
          'final image reader',
        );
        const name = String(original.request.name);
        const observerFetcher = original.cloudFetcher;
        const early = 'Cloud-init running init\n';
        const complete =
          early +
          '-----BEGIN SSH HOST KEY FINGERPRINTS-----\n256 SHA256:fixture\n-----END SSH HOST KEY FINGERPRINTS-----\n';
        const followup = scenario === 'replaced prefix' ? complete.replace(early, 'different boot\n') : complete;
        let serialReads = 0;
        let instanceReads = 0;
        let diskReads = 0;
        let replaceDisk = false;
        const fetcher = ((url, init) => {
          const pathname = new URL(String(url)).pathname;
          if (pathname.endsWith(`/instances/${name}/serialPort`)) {
            const contents = ++serialReads === 1 ? early : followup;
            if (serialReads === 2 && scenario === 'disk replaced during poll') replaceDisk = true;
            return Promise.resolve(Response.json({ start: '0', next: String(Buffer.byteLength(contents)), contents }));
          }
          if (pathname.endsWith(`/instances/${name}`)) instanceReads += 1;
          if (pathname.endsWith(`/disks/${name}`)) {
            diskReads += 1;
            if (replaceDisk) return Promise.resolve(Response.json({ ...original?.disk, id: '99999999' }));
          }
          if (pathname.includes('/instances/') && !pathname.split('/instances/')[1].startsWith(name))
            return Promise.resolve(
              Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 }),
            );
          return observerFetcher(url, init);
        }) as typeof fetch;
        const firstComputeRequests: number[] = [];
        const reader = await openInstalledGcpCloudSerialReader(callback.original, undefined, fetcher, {
          onFirstRequest: () => firstComputeRequests.push(linuxMonotonicMs()),
          admission: callback.execution,
          reserve: callback.reserve,
        });
        try {
          expect(firstComputeRequests).toEqual([]);
          const result = await stage.finalCapture(callback, reader, identity);
          expect(firstComputeRequests).toHaveLength(1);
          expect(firstComputeRequests[0]).toBeGreaterThanOrEqual(result.finalStartedMs);
          expect(result.capturedNames).toEqual([name]);
          expect(result.failures).toEqual([]);
          expect(result.vmCoverageComplete).toBe(false);
          expect((await stage.readFinalObserverVm(name, callback)).kind).toBe('original-gcp-observer-vm-reference');
          expect(serialReads).toBe(0);
          instanceReads = 0;
          diskReads = 0;
          if (scenario === 'replaced prefix') {
            await expect(stage.readSerialPacket(name, callback)).rejects.toThrow('serial prefix changed');
            await expect(stage.readSerialPacket(name, callback)).rejects.toThrow('serial prefix changed');
            expect(serialReads).toBe(2);
            return;
          }
          const changedDiskError = /Original (cloud reader retired during capture|inventory resource identity changed)/;
          if (scenario === 'disk replaced during poll') {
            await expect(stage.readSerialPacket(name, callback)).rejects.toThrow(changedDiskError);
            expect(serialReads).toBe(2);
            return;
          }
          const first = stage.readSerialPacket(name, callback);
          const concurrent = scenario === 'concurrent first reads' ? stage.readSerialPacket(name, callback) : undefined;
          const [serial, second] = await Promise.all([first, concurrent]);
          if (concurrent) expect(second).toBe(serial);
          if (scenario === 'first read') {
            expect([instanceReads, diskReads]).toEqual([8, 4]);
          }
          expect(serialReads).toBe(2);
          const readsAtIssuance = [instanceReads, diskReads];
          expect(await stage.readSerialPacket(name, callback)).toBe(serial);
          expect([instanceReads, diskReads]).toEqual(readsAtIssuance.map((value) => value + 2));
          expect(serialReads).toBe(2);
          expect(serial.source.instanceId).toBe(String(original.vm.id));
          expect(serial.source.contents).toBe(complete);
          replaceDisk = true;
          await expect(stage.readSerialPacket(name, callback)).rejects.toThrow(changedDiskError);
        } finally {
          await reader.close();
        }
      },
      undefined,
      true,
      { current: true, factoryImageGuard: true, completeTraceBeforeExit: true },
    );
  },
  60000,
);

test('collector refuses copied original callback and a copied cloud reader before capture', async () => {
  await withEarlyVmFixture(
    async (input) => {
      await expect(openInstalledVmCapture({ ...input, callback: { ...input.callback } })).rejects.toThrow('Original');
      await expect(openInstalledVmCapture({ ...input, reader: { ...input.reader } })).rejects.toThrow('Original');
    },
    undefined,
    undefined,
    true,
  );
}, 60000);

test('a changed original VM permanently refuses capture despite later identity restoration', async () => {
  await withEarlyVmFixture(
    async (input) => {
      const stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      await stage.reconcile(input.identity.nodeName);
      const old = input.state.vm.id;
      input.state.vm.id = '18446744073709551610';
      await expect(stage.reconcile(input.identity.nodeName)).rejects.toThrow();
      input.state.vm.id = old;
      await expect(stage.captureSerial(input.identity.nodeName, '0')).rejects.toThrow('refused');
      expect(stage.coverage().refused).toBe(true);
    },
    undefined,
    undefined,
    true,
  );
}, 60000);

test('final capture uses the original after callback and separate reader reserve without resetting the budget', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  let name = '';
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      name = input.identity.nodeName;
      await stage.admitCe(input.identity);
      await stage.reconcile(name);
    },
    async (input) => {
      if (!stage) throw new Error('Original collector stage required');
      const result = await stage.finalCapture(input.callback, input.reader);
      expect(result.vmCoverageComplete).toBe(false);
      expect(result.guestAcceptanceComplete).toBe(false);
      expect(result.capturedNames).toContain(name);
      expect(result.finalDeadlineMs - result.finalStartedMs).toBe(300000);
      const packet = await stage.readSerialPacket(name, input.callback);
      expect(packet.vm.kind).toBe('original-final-gcp-vm-evidence');
      expect(packet.source.instanceId).toBe(String(input.state.vm.id));
      expect(await stage.readSerialPacket(name, input.callback)).toBe(packet);
      await expect(
        stage.readSerialPacket(name, { ...input.callback, original: input.callback.original }),
      ).rejects.toThrow('Original');
      await expect(stage.finalCapture(input.callback, input.reader)).rejects.toThrow('already');
    },
    undefined,
    true,
  );
}, 60000);

test('replacing the private capture directory cannot redirect retained serial evidence', async () => {
  await withEarlyVmFixture(
    async (input) => {
      const stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      await stage.reconcile(input.identity.nodeName);
      input.state.mutateDuringSerial = () => {
        renameSync(stage.directory, `${stage.directory}-original`);
        mkdirSync(stage.directory, { mode: 0o700 });
        input.state.mutateDuringSerial = undefined;
      };
      await expect(stage.captureSerial(input.identity.nodeName, '0')).rejects.toThrow('retention directory');
      expect(stage.coverage().refused).toBe(true);
      expect(await readdir(stage.directory)).toHaveLength(0);
    },
    undefined,
    undefined,
    true,
  );
}, 60000);

test('a refused before capture still attempts its original reserved final capture', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  let name = '';
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      name = input.identity.nodeName;
      await stage.admitCe(input.identity);
      await stage.reconcile(name);
      await expect(stage.captureSerial(name, 'not-a-serial-cursor')).rejects.toThrow();
      expect(stage.coverage().refused).toBe(true);
    },
    async (input) => {
      if (!stage) throw new Error('Original collector required');
      const result = await stage.finalCapture(input.callback, input.reader);
      expect(result.guestAcceptanceComplete).toBe(false);
      expect(result.vmCoverageComplete).toBe(false);
      expect(stage.coverage().ready).toBe(result.capturedNames.length);
      expect((await readdir(stage.directory)).some((name) => name.startsWith('final-'))).toBe(true);
    },
    undefined,
    true,
  );
}, 60000);

test('final reserve settles an in-flight before capture without another submission or signal', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  const release = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      await stage.reconcile(input.identity.nodeName);
      input.state.beforeVmRead = () => {
        input.state.beforeVmRead = undefined;
        started.resolve();
        return release.promise;
      };
      pending = stage.reconcile(input.identity.nodeName).then(
        (result) => result,
        (error) => error,
      );
      await started.promise;
    },
    async (input) => {
      if (!stage || !pending) throw new Error('Original active stage required');
      const final = stage.finalCapture(input.callback, input.reader);
      try {
        const deadline = Date.now() + 15000;
        while (stage.coverage().phase !== 'final') {
          await Promise.race([Bun.sleep(5), final]);
          if (Date.now() >= deadline) throw new Error('Original final admission deadline expired');
        }
        release.resolve();
        const result = await final;
        await pending;
        expect(result.guestAcceptanceComplete).toBe(false);
        expect(result.finalDeadlineMs - result.finalStartedMs).toBe(300000);
        expect(stage.coverage().phase).toBe('closed');
      } finally {
        release.resolve();
        await pending;
      }
    },
    undefined,
    true,
  );
}, 60000);

test('final capture samples an admitted CE that was not observed before the executor ended', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      expect(stage.coverage().ready).toBe(0);
    },
    async (input) => {
      if (!stage) throw new Error('Original collector required');
      const report = await stage.finalCapture(input.callback, input.reader);
      expect(report.capturedNames).toContain(input.identity.nodeName);
      const packet = await stage.readSerialPacket(input.identity.nodeName, input.callback);
      expect(packet.vm.kind).toBe('original-final-gcp-vm-evidence');
      expect(packet.source.instanceId).toBe(String(input.identity.targetId));
      expect(report.finalDeadlineMs - report.finalStartedMs).toBe(300000);
      expect(report.vmCoverageComplete).toBe(false);
      expect(report.guestAcceptanceComplete).toBe(false);
    },
    undefined,
    true,
  );
}, 60000);

test('an original before callback retirement preserves an admitted target for independent final sampling', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  let before: OriginalApplyCallbackContext | undefined;
  let pending: Promise<unknown> | undefined;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await withEarlyVmFixture(
    async (input) => {
      before = input.callback;
      stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      input.state.beforeVmRead = () => {
        input.state.beforeVmRead = undefined;
        entered.resolve();
        return release.promise;
      };
      pending = stage.reconcile(input.identity.nodeName).catch((error: unknown) => error);
      await entered.promise;
    },
    async (input) => {
      if (!stage || !before || !pending) throw new Error('Original pending stage required');
      release.resolve();
      expect(isOriginalApplyLifetimeEndCause(await pending, before)).toBe(true);
      const report = await stage.finalCapture(input.callback, input.reader);
      expect(report.capturedNames).toContain(input.identity.nodeName);
      expect((await stage.readSerialPacket(input.identity.nodeName, input.callback)).source.instanceId).toBe(
        String(input.identity.targetId),
      );
      expect(report.guestAcceptanceComplete).toBe(false);
    },
    undefined,
    true,
  );
}, 60000);

test('independent final VM targets progress while another original target read is waiting', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  const entered = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      await stage.reconcile(input.identity.nodeName);
    },
    async (input) => {
      if (!stage) throw new Error('Original collector required');
      const timings: FinalVmCaptureTiming[] = [];
      let releasedMs = 0;
      let blocked = false;
      input.state.beforeVmRead = async () => {
        if (!blocked) {
          blocked = true;
          entered.resolve();
          await release.promise;
        }
      };
      const final = stage.finalCapture(input.callback, input.reader, undefined, undefined, timings);
      try {
        await entered.promise;
        const deadline = Date.now() + 1000;
        let others = 0;
        do {
          others = (await readdir(stage.directory)).filter((name) => name.startsWith('final-unattributed')).length;
          if (others === 3) break;
          await Bun.sleep(10);
        } while (Date.now() < deadline);
        expect(others).toBe(3);
        releasedMs = linuxMonotonicMs();
        release.resolve();
        const report = await final;
        expect(report.capturedNames).toContain(input.identity.nodeName);
        expect(report.finalDeadlineMs - report.finalStartedMs).toBe(300000);
        const delayed = timings.find(
          (span) => span.step === 'slot-evidence' && span.nodeName === input.identity.nodeName,
        );
        expect(delayed?.outcome).toBe('completed');
        expect(delayed?.startedMs ?? Infinity).toBeLessThanOrEqual(releasedMs);
        expect(delayed?.finishedMs ?? -1).toBeGreaterThanOrEqual(releasedMs);
        const independent = timings.filter((span) => span.step === 'unattributed-instance');
        expect(independent).toHaveLength(3);
        expect(independent.every((span) => span.finishedMs <= releasedMs)).toBe(true);
        expect(timings.at(-1)?.step).toBe('aggregate-retention');
        expect(
          timings.every((span) => span.startedMs >= report.finalStartedMs && span.finishedMs >= span.startedMs),
        ).toBe(true);
      } finally {
        release.resolve();
        await final;
      }
    },
    undefined,
    true,
  );
}, 60000);

test.each([false, true])(
  'final capture can admit an unconsumed original CE insert (copied: %s)',
  async (copied) => {
    let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
    await withEarlyVmFixture(
      async (input) => {
        stage = await openInstalledVmCapture(input);
        expect(stage.coverage().ready).toBe(0);
      },
      async (input) => {
        if (!stage) throw new Error('Original collector required');
        const name = input.identity.nodeName;
        // The original insert exists, but the before callback ended before the collector admitted it.
        const timings: FinalVmCaptureTiming[] = [];
        const report = await stage.finalCapture(
          input.callback,
          input.reader,
          undefined,
          async (target: string) => (target === name ? (copied ? { ...input.identity } : input.identity) : undefined),
          timings,
        );
        expect(timings.find((span) => span.step === 'ce-insert-recovery' && span.nodeName === name)?.outcome).toBe(
          copied ? 'refused' : 'completed',
        );
        expect(report.capturedNames).toEqual(copied ? [] : [name]);
        expect(report.failures).toEqual(copied ? [name] : []);
        if (!copied)
          expect((await stage.readSerialPacket(name, input.callback)).source.instanceId).toBe(
            input.state.vm.id as string,
          );
      },
      undefined,
      true,
    );
  },
  60000,
);

test('a refused before source cannot obtain a first final VM sample after restoration', async () => {
  let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
  await withEarlyVmFixture(
    async (input) => {
      stage = await openInstalledVmCapture(input);
      await stage.admitCe(input.identity);
      await expect(stage.captureSerial(input.identity.nodeName, '0')).rejects.toThrow('observed VM');
      expect(stage.coverage().refused).toBe(true);
    },
    async (input) => {
      if (!stage) throw new Error('Original collector required');
      const report = await stage.finalCapture(input.callback, input.reader);
      expect(report.capturedNames).not.toContain(input.identity.nodeName);
      expect(report.vmCoverageComplete).toBe(false);
      expect(stage.coverage().refused).toBe(true);
    },
    undefined,
    true,
  );
}, 60000);

test.each(['valid', 'malformed'])(
  'final observer serial settles independently of another VM read (%s)',
  async (mode) => {
    let original: Parameters<Parameters<typeof withObserverInsert>[0]>[0] | undefined;
    let stage: Awaited<ReturnType<typeof openInstalledVmCapture>> | undefined;
    await withObserverInsert(
      async (input) => {
        original = input;
        stage = serializeInstalledVmCapture(
          await openInstalledVmCapture({
            callback: input.callback,
            baseline: input.baseline,
            reader: input.cloudReader,
          }),
        );
      },
      undefined,
      async (callback) => {
        if (!original || !stage || !callback.reserve) throw new Error('Original final observer fixture required');
        const imageReader = await openInstalledGcpObserverImageReader(
          callback.original,
          callback,
          original.imageFetcher,
        );
        const image = await captureOriginalGcpObserverImage(imageReader);
        const identity = await collectOriginalGcpObserverInsertIdentity({ ...original, callback, imageReader, image });
        const observerName = String(original.request.name);
        const fetcher = original.cloudFetcher;
        const held = Promise.withResolvers<void>();
        const ceEntered = Promise.withResolvers<void>();
        const observerSettled = Promise.withResolvers<boolean>();
        let paused = false;
        let finalSettled = false;
        let serialReads = 0;
        const serial =
          '-----BEGIN SSH HOST KEY FINGERPRINTS-----\n256 SHA256:fixture\n-----END SSH HOST KEY FINGERPRINTS-----\n';
        const ceFetch = (async (url, init) => {
          const path = new URL(String(url)).pathname;
          if (path.includes('/instances/')) {
            if (path.includes(`/instances/${observerName}`)) throw new Error('Observer used the CE reader');
            if (!paused) {
              paused = true;
              ceEntered.resolve();
              await held.promise;
            }
            return Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 });
          }
          return fetcher(url, init);
        }) as typeof fetch;
        const observerFetch = ((url, init) => {
          const path = new URL(String(url)).pathname;
          if (!path.endsWith(`/instances/${observerName}/serialPort`)) return fetcher(url, init);
          serialReads++;
          const next = mode === 'valid' ? String(Buffer.byteLength(serial)) : 'invalid';
          return Promise.resolve(Response.json({ start: '0', next, contents: serial }));
        }) as typeof fetch;
        const originalWindow = { admission: callback.execution, reserve: callback.reserve };
        const ceReader = await openInstalledGcpCloudSerialReader(callback.original, undefined, ceFetch, originalWindow);
        let observerReader: Awaited<ReturnType<typeof openInstalledGcpCloudSerialReader>> | undefined;
        const result = stage
          .finalCapture(callback, ceReader, identity, undefined, undefined, {
            async openReader() {
              observerReader = await openInstalledGcpCloudSerialReader(
                callback.original,
                undefined,
                observerFetch,
                originalWindow,
              );
              return observerReader;
            },
            prepare(packet) {
              void packet.then(
                (value) => observerSettled.resolve(value.source.contents === serial),
                () => observerSettled.resolve(false),
              );
            },
          })
          .finally(() => {
            finalSettled = true;
          });
        void result.catch(() => undefined);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Independent final reader fixture stalled')), 15000);
          });
          await Promise.race([ceEntered.promise, deadline]);
          expect(await Promise.race([observerSettled.promise, deadline])).toBe(mode === 'valid');
          expect(finalSettled).toBe(false);
          expect(serialReads).toBe(1);
          held.resolve();
          const report = await result;
          expect(report.capturedNames).toEqual([observerName]);
          expect(report.failures).toEqual([]);
          expect(report.finalDeadlineMs - report.finalStartedMs).toBe(300000);
          await assertOriginalInstalledGcpFinalCloudReader(ceReader, callback);
          if (mode === 'valid')
            expect((await stage.readSerialPacket(observerName, callback)).source.contents).toBe(serial);
          else await expect(stage.readSerialPacket(observerName, callback)).rejects.toThrow('retired');
          expect(serialReads).toBe(1);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          held.resolve();
          await Promise.allSettled([result]);
          await Promise.all([ceReader.close(), observerReader?.close()]);
        }
      },
      undefined,
      true,
      { current: true, factoryImageGuard: true, completeTraceBeforeExit: true },
    );
  },
  60000,
);
