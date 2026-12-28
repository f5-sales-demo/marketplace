import { expect, test } from 'bun:test';
import * as observer from '../src/gcp-observer-insert-evidence';
import { withObserverInsert } from './fixtures/observer-insert.fixture';

test('observer VM evidence binds the original numeric VM, external disk, image and interface without CE token rules', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const packet = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    const view = await observer.readOriginalGcpObserverVmEvidence(packet);
    expect(view.instanceId).toBe(input.vm.id as string);
    expect(view.diskId).toBe(input.disk.id as string);
    expect(view.imageId).toBe('2662590172755341454');
    expect(view.observerExecutionAuthorized).toBe(false);
    expect((await observer.collectOriginalGcpObserverSerialEvidence(packet, '0')).instanceId).toBe(view.instanceId);
  });
}, 60000);

for (const [target, change] of [
  ['vm', { id: '18446744073709551610' }],
  ['vm', { serviceAccounts: [{ email: 'default' }] }],
  ['vm', { canIpForward: true }],
  ['disk', { sourceImageId: '4996011480491275418' }],
  ['disk', { sizeGb: '30' }],
  ['disk', { users: [] }],
] as const)
  test(`observer VM join refuses original resource drift: ${target}${Object.keys(change)[0]}`, async () => {
    await withObserverInsert(async (input) => {
      const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
      Object.assign(input[target], change);
      await expect(
        observer.collectOriginalGcpObserverVmEvidence({
          identity,
          callback: input.callback,
          reader: input.cloudReader,
        }),
      ).rejects.toThrow();
    });
  }, 60000);

test('observer VM packet cannot be copied and later original resource replacement stays refused', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const packet = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    await expect(observer.readOriginalGcpObserverVmEvidence({ ...packet })).rejects.toThrow('Original');
    const id = input.disk.id;
    input.disk.id = '18446744073709551610';
    await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow();
    input.disk.id = id;
    await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow('retired');
  });
}, 60000);

test('concurrent checks share only an in-flight observer VM and disk refresh', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const packet = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    const hits = { vm: 0, disk: 0 };
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    input.cloudHook.run = async (path) => {
      if (path.endsWith(`/instances/${input.vm.name}`)) hits.vm++;
      else if (path.endsWith(`/disks/${input.disk.name}`)) hits.disk++;
      else return;
      if (hits.vm && hits.disk) entered.resolve();
      await release.promise;
    };
    const first = observer.readOriginalGcpObserverVmEvidence(packet);
    const second = observer.assertOriginalGcpObserverVmCaptureCallback(packet, input.callback);
    try {
      await entered.promise;
    } finally {
      release.resolve();
    }
    const [view, sibling] = await Promise.all([first, second]);
    expect(sibling).toEqual(view);
    expect(hits).toEqual({ vm: 1, disk: 1 });
    input.disk.id = '18446744073709551610';
    await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow();
    expect(hits).toEqual({ vm: 2, disk: 2 });
    await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow('retired');
  });
}, 60000);

for (const target of ['vm', 'disk'] as const)
  test(`ownership change during observer serial capture retires the packet: ${target}`, async () => {
    await withObserverInsert(async (input) => {
      const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
      const packet = await observer.collectOriginalGcpObserverVmEvidence({
        identity,
        callback: input.callback,
        reader: input.cloudReader,
      });
      const original = input[target].id;
      input.serialHook.run = () => {
        input[target].id = '18446744073709551610';
      };
      await expect(observer.collectOriginalGcpObserverSerialEvidence(packet, '0')).rejects.toThrow();
      input[target].id = original;
      input.serialHook.run = undefined;
      await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow('retired');
    });
  }, 60000);

test('observer insertion and VM evidence cannot renew stale observations', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const packet = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    const realNow = Date.now;
    const expired = realNow() + 300001;
    try {
      Date.now = () => expired;
      await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow();
    } finally {
      Date.now = realNow;
    }
    await expect(observer.readOriginalGcpObserverVmEvidence(packet)).rejects.toThrow('retired');
  });
}, 60000);

test('observer VM evidence rejects metadata drift between original capture and the ownership bracket', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    let reads = 0;
    input.cloudHook.run = (path) => {
      if (path.endsWith(`/instances/${input.vm.name}`) && ++reads === 2)
        input.vm.metadata = { items: [], fingerprint: 'foreign' };
    };
    await expect(
      observer.collectOriginalGcpObserverVmEvidence({
        identity,
        callback: input.callback,
        reader: input.cloudReader,
      }),
    ).rejects.toThrow();
  });
}, 60000);

for (const location of [
  'inside-before-operation',
  'async-after-response',
  'before-request',
  'after-completion',
] as const) {
  test(`observer VM creation uses the original POST interval: ${location}`, async () => {
    let requestStartedAt = 0;
    await withObserverInsert(
      async (input) => {
        const creation =
          location === 'before-request'
            ? requestStartedAt - 1
            : location === 'after-completion'
              ? requestStartedAt + 401
              : requestStartedAt + (location === 'async-after-response' ? 300 : 64);
        input.vm.creationTimestamp = new Date(creation).toISOString();
        input.disk.creationTimestamp = new Date(Math.min(creation, requestStartedAt + 32)).toISOString();
        input.operation.status = 'DONE';
        input.operation.endTime = new Date(requestStartedAt + 400).toISOString();
        const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
        const pending = observer.collectOriginalGcpObserverVmEvidence({
          identity,
          callback: input.callback,
          reader: input.cloudReader,
        });
        if (location === 'inside-before-operation' || location === 'async-after-response') {
          const view = await observer.readOriginalGcpObserverVmEvidence(await pending);
          expect(view.instanceId).toBe(input.vm.id as string);
          expect(Date.parse(String(input.operation.insertTime)) - creation).toBe(
            location === 'inside-before-operation' ? 64 : -172,
          );
        } else {
          await expect(pending).rejects.toThrow();
        }
      },
      (_request, operation) => {
        requestStartedAt = Date.parse(String(operation.insertTime));
        operation.insertTime = new Date(requestStartedAt + 128).toISOString();
      },
      undefined,
      undefined,
      false,
      {
        prepareTrace: async (_context, trace) => {
          let response = false;
          const rewrite = (text: string) =>
            text
              .split('\n')
              .filter(Boolean)
              .map((line) => {
                const row = JSON.parse(line);
                if (String(row['@message']).includes('Google API Response Details:')) response = true;
                row['@timestamp'] = new Date(requestStartedAt + (response ? 256 : 0)).toISOString();
                return JSON.stringify(row);
              })
              .join('\n') + '\n';
          const prefix = rewrite(trace.prefix);
          const tail = trace.tail ? rewrite(trace.tail) : '';
          await Bun.sleep(Math.max(1, requestStartedAt + 402 - Date.now()));
          return { prefix, tail };
        },
      },
    );
  }, 60000);
}

test('observer VM accepts the documented output-only metadata discriminator', async () => {
  await withObserverInsert(async (input) => {
    input.vm.metadata = {
      ...(input.vm.metadata as Record<string, unknown>),
      kind: 'compute#metadata',
    };
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const packet = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    expect((await observer.readOriginalGcpObserverVmEvidence(packet)).instanceId).toBe(input.vm.id as string);
  });
}, 60000);

for (const change of [{ kind: 'compute#disk' }, { kind: 17 }, { unreviewed: 'extra' }] as const)
  test(`observer VM rejects unqualified metadata envelope: ${Object.keys(change)[0]}-${String(Object.values(change)[0])}`, async () => {
    await withObserverInsert(async (input) => {
      input.vm.metadata = { ...(input.vm.metadata as Record<string, unknown>), ...change };
      const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
      await expect(
        observer.collectOriginalGcpObserverVmEvidence({
          identity,
          callback: input.callback,
          reader: input.cloudReader,
        }),
      ).rejects.toThrow('metadata');
    });
  }, 60000);

test('observer insertion refuses output-only metadata fields in the original POST', async () => {
  await withObserverInsert(
    async (input) => {
      await expect(observer.collectOriginalGcpObserverInsertIdentity(input)).rejects.toThrow('metadata');
    },
    (request) => {
      request.metadata = { ...(request.metadata as Record<string, unknown>), kind: 'compute#metadata' };
    },
  );
}, 60000);

test('observer serial inspection stays between two live VM and disk checks', async () => {
  await withObserverInsert(async (input) => {
    const identity = await observer.collectOriginalGcpObserverInsertIdentity(input);
    const vm = await observer.collectOriginalGcpObserverVmEvidence({
      identity,
      callback: input.callback,
      reader: input.cloudReader,
    });
    const serial = await observer.collectOriginalGcpObserverSerialEvidence(vm, '0');
    const hits = { vm: 0, disk: 0 };
    input.cloudHook.run = (path) => {
      if (path.endsWith(`/instances/${input.vm.name}`)) hits.vm++;
      else if (path.endsWith(`/disks/${input.disk.name}`)) hits.disk++;
    };
    const inspection = await observer.inspectOriginalGcpObserverVmAndSerial(
      vm,
      serial,
      input.callback,
      async (source) => {
        expect(hits).toEqual({ vm: 1, disk: 1 });
        expect(source.vm.instanceId).toBe(String(input.vm.id));
        expect(source.serial.sourceSha256).toBe(serial.sha256);
        return source.serial.instanceId;
      },
    );
    expect(inspection).toBe(String(input.vm.id));
    expect(hits).toEqual({ vm: 2, disk: 2 });

    const refusal = new Error('Observer local inspection refused');
    await expect(
      observer.inspectOriginalGcpObserverVmAndSerial(vm, serial, input.callback, async () => {
        throw refusal;
      }),
    ).rejects.toBe(refusal);
    expect(hits).toEqual({ vm: 4, disk: 4 });

    await expect(
      observer.inspectOriginalGcpObserverVmAndSerial(vm, serial, input.callback, async () => {
        expect(hits).toEqual({ vm: 5, disk: 5 });
        input.disk.id = '18446744073709551610';
      }),
    ).rejects.toThrow('Original');
    expect(hits).toEqual({ vm: 6, disk: 6 });
    await expect(observer.readOriginalGcpObserverVmEvidence(vm)).rejects.toThrow('retired');
  });
}, 60000);
