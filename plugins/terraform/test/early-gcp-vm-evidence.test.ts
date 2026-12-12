import { expect, test } from 'bun:test';
import * as evidence from '../src/gcp-vm-evidence';
import { withEarlyVmFixture } from './fixtures/early-gcp-vm.fixture';

test('early source and sealed baseline bind exact original operation, VM and serial before RPC completion', async () => {
  expect(typeof evidence.collectOriginalEarlyGcpVmEvidence).toBe('function');
  await withEarlyVmFixture(async (input) => {
    const packet = await evidence.collectOriginalEarlyGcpVmEvidence(input);
    const view = await evidence.readOriginalEarlyGcpVmEvidence(packet);
    expect(view.instanceId).toBe(String(input.state.operation.targetId));
    expect(view.interfaces).toHaveLength(2);
    expect(view.originalInsertQualified).toBe(false);
    expect(view.executionAuthorized).toBe(false);
    const serial = await evidence.collectOriginalEarlyGcpSerialEvidence(packet, '0');
    expect(serial.instanceId).toBe(view.instanceId);
    expect(input.state.serialReads).toBe(1);
    await expect(evidence.readOriginalEarlyGcpVmEvidence({ ...packet })).rejects.toThrow('Original');
  });
}, 60000);

test('copied source, baseline, callback or reader cannot bind original early VM evidence', async () => {
  await withEarlyVmFixture(async (input) => {
    for (const field of ['identity', 'baseline', 'callback', 'reader'] as const) {
      const changed = { ...input, [field]: { ...input[field] } };
      await expect(evidence.collectOriginalEarlyGcpVmEvidence(changed)).rejects.toThrow('Original');
    }
    expect(await evidence.collectOriginalEarlyGcpVmEvidence(input)).not.toBeNull();
  });
}, 60000);

test('a conflicting insert operation cannot be restored into the original reader', async () => {
  await withEarlyVmFixture(async (input) => {
    const id = input.state.operation.id;
    input.state.operation.id = '18446744073709551612';
    await expect(evidence.collectOriginalEarlyGcpVmEvidence(input)).rejects.toThrow('operation differs');
    input.state.operation.id = id;
    await expect(evidence.collectOriginalEarlyGcpVmEvidence(input)).rejects.toThrow('changed');
    expect(input.state.serialReads).toBe(0);
  });
}, 60000);

test('a named VM replacement retires the early binding despite identity restoration', async () => {
  await withEarlyVmFixture(async (input) => {
    const packet = await evidence.collectOriginalEarlyGcpVmEvidence(input);
    if (!packet) throw new Error('Original VM fixture required');
    const id = input.state.vm.id;
    input.state.vm.id = '18446744073709551612';
    await expect(evidence.readOriginalEarlyGcpVmEvidence(packet)).rejects.toThrow('changed');
    input.state.vm.id = id;
    await expect(evidence.readOriginalEarlyGcpVmEvidence(packet)).rejects.toThrow('retired');
    expect(input.state.serialReads).toBe(0);
  });
}, 60000);

test('ownership changes during original serial capture are retained as failures', async () => {
  await withEarlyVmFixture(async (input) => {
    const packet = await evidence.collectOriginalEarlyGcpVmEvidence(input);
    if (!packet) throw new Error('Original VM fixture required');
    const labels = input.state.vm.labels;
    input.state.mutateDuringSerial = () => {
      input.state.vm.labels = { ...(labels as object), 'xcsh-deployment': 'foreign' };
    };
    await expect(evidence.collectOriginalEarlyGcpSerialEvidence(packet, '0')).rejects.toThrow('changed');
    input.state.vm.labels = labels;
    input.state.mutateDuringSerial = undefined;
    await expect(evidence.readOriginalEarlyGcpVmEvidence(packet)).rejects.toThrow('retired');
    expect(input.state.serialReads).toBe(1);
  });
}, 60000);

test('an unavailable original VM remains pending without adopting another numeric identity', async () => {
  await withEarlyVmFixture(async (input) => {
    input.state.vmUnavailable = true;
    expect(await evidence.collectOriginalEarlyGcpVmEvidence(input)).toBeNull();
    expect(input.state.serialReads).toBe(0);
    input.state.vmUnavailable = false;
    const packet = await evidence.collectOriginalEarlyGcpVmEvidence(input);
    if (!packet) throw new Error('Original VM fixture required');
    expect((await evidence.readOriginalEarlyGcpVmEvidence(packet)).instanceId).toBe(input.identity.targetId as string);
  });
}, 60000);

import { runIsolatedClockFixture } from './isolated-clock-fixture';

test('initial baseline and current VM observations retain distinct freshness semantics', async () => {
  const result = await runIsolatedClockFixture('early-gcp-vm-clock.fixture.ts');
  expect(result.exitCode).toBe(0);
}, 180000);

for (const location of [
  'inside-before-operation',
  'async-after-response',
  'before-request',
  'after-completion',
] as const) {
  test(`CE VM creation uses the original POST interval: ${location}`, async () => {
    let requestStartedAt = 0;
    await withEarlyVmFixture(
      async (input) => {
        input.state.operation.status = 'DONE';
        input.state.operation.endTime = new Date(requestStartedAt + 400).toISOString();
        const pending = evidence.collectOriginalEarlyGcpVmEvidence(input);
        if (location === 'inside-before-operation' || location === 'async-after-response') {
          const packet = await pending;
          if (!packet) throw new Error('Original interval VM required');
          const view = await evidence.readOriginalEarlyGcpVmEvidence(packet);
          expect(view.instanceId).toBe(String(input.state.operation.targetId));
          expect(
            Date.parse(String(input.state.operation.insertTime)) - Date.parse(String(input.state.vm.creationTimestamp)),
          ).toBe(location === 'inside-before-operation' ? 64 : -172);
        } else await expect(pending).rejects.toThrow();
      },
      undefined,
      undefined,
      false,
      {
        prepare: async (_context, _store, state) => {
          requestStartedAt = Date.parse(String(state.operation.insertTime));
          state.operation.insertTime = new Date(requestStartedAt + 128).toISOString();
          state.vm.creationTimestamp = new Date(
            requestStartedAt +
              (location === 'before-request'
                ? -1
                : location === 'after-completion'
                  ? 401
                  : location === 'async-after-response'
                    ? 300
                    : 64),
          ).toISOString();
        },
        prepareTrace: async (_context, _state, trace) => {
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
