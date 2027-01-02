import { expect, mock, test } from 'bun:test';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InstalledCaptureInvocation } from '../../src/installed-final-capture';
import type { FinalExecutionCapture } from '../../src/signal-free-executor';

let now = 10000000;
mock.module('../../src/linux-clock', () => ({ linuxMonotonicMs: () => now }));
const { InstalledCaptureInvocations, finalizeInstalledCapture } = await import('../../src/installed-final-capture');
const { assertFinalReaderReserve, inspectFinalReaderReserve } = await import('../../src/reader-final-reserve');
let sequence = 40000;
function source(capture: NonNullable<InstalledCaptureInvocation['capture']>) {
  const pid = sequence++;
  const identity = { pid, group: pid, start: '987654', boot: '00000000-0000-4000-8000-000000000002' };
  const directory = '/example/final-group';
  const file = { dev: '1', ino: '2', uid: '1000', nlink: '1', mode: '33024', size: '1', mtimeNs: '1', ctimeNs: '1' };
  const parent = { dev: '1', ino: '1', uid: '1000', mode: '16832' };
  const budget = { start: now - 7200100, deadline: now - 100 };
  const finished: FinalExecutionCapture = {
    identity,
    pid,
    invocationStartedMs: budget.start,
    originalDeadlineMs: budget.deadline,
    finalStartedMs: now - 50,
    finalDeadlineMs: now + 299950,
    finishedMs: now,
    submitted: true,
    actualExitCode: 0,
    originalGroupClosed: true,
    signalsSent: false,
    stdoutPath: '/example/stdout',
    stderrPath: '/example/stderr',
  };
  const invocations = new InstalledCaptureInvocations();
  invocations.admit({
    identity,
    budget,
    groupDirectory: directory,
    capture,
    groupInputs: Object.fromEntries(
      ['claim', 'lifetime'].map((name) => [
        name,
        {
          path: `${directory}/${name}.json`,
          sha256: 'a'.repeat(64),
          expectedIdentity: { ...file },
          expectedParentIdentity: { ...parent },
        },
      ]),
    ),
  });
  return { invocations, finished };
}

test('costly full admission and closing checks do not consume the fixed reserve at every internal read', async () => {
  now = 10000000;
  let full = 0,
    identities = 0,
    captured = false;
  const setup = source({
    finalCapture: async (finished, reserve) => {
      if (!reserve) throw new Error('Original fixed reserve required');
      for (let i = 0; i < 10; i++) await assertFinalReaderReserve(reserve);
      const timing = inspectFinalReaderReserve(reserve);
      expect(timing.finalDeadlineMs).toBe(finished.finalDeadlineMs);
      expect(timing.finalDeadlineMs - timing.finalStartedMs).toBe(300000);
      expect(now).toBeLessThan(timing.finalDeadlineMs);
      captured = true;
    },
  });
  const hooks = {
    persist: async () => {},
    verify: async () => {},
    assertInputs: async () => {
      full++;
      now += 40000;
    },
    assertInputIdentity: async () => {
      identities++;
    },
  };
  await finalizeInstalledCapture(setup.invocations, setup.finished, hooks);
  expect(captured).toBe(true);
  expect(full).toBe(2);
  expect(identities).toBeGreaterThanOrEqual(10);
});

test('a full admission failure cannot issue reserve authority and still retains the final failure', async () => {
  now = 10000000;
  let called = 0,
    noReserve = false;
  const setup = source({
    finalCapture: async (_finished, reserve) => {
      called++;
      noReserve = reserve === undefined;
    },
  });
  const hooks = {
    persist: async () => {},
    verify: async () => {},
    assertInputs: async () => {
      throw new Error('original full-byte refusal');
    },
    assertInputIdentity: async () => {},
  };
  await expect(finalizeInstalledCapture(setup.invocations, setup.finished, hooks)).rejects.toThrow(AggregateError);
  expect(called).toBe(1);
  expect(noReserve).toBe(true);
});

test('a closing full-byte failure remains a refusal after valid internal identity reads', async () => {
  now = 10000000;
  let full = 0,
    captured = false;
  const setup = source({
    finalCapture: async (_finished, reserve) => {
      if (!reserve) throw new Error('Original fixed reserve required');
      await assertFinalReaderReserve(reserve);
      captured = true;
    },
  });
  const hooks = {
    persist: async () => {},
    verify: async () => {},
    assertInputs: async () => {
      if (++full === 2) throw new Error('original closing bytes changed');
    },
    assertInputIdentity: async () => {},
  };
  await expect(finalizeInstalledCapture(setup.invocations, setup.finished, hooks)).rejects.toThrow(AggregateError);
  expect(captured).toBe(true);
});

test('actual file replacement permanently refuses final polling and full closing checks', async () => {
  now = 10000000;
  const { monitorOriginalInputs } = await import('../../src/original-input-monitor');
  const { readOwnedInstalledInput } = await import('../../src/installed-runtime');
  const root = await mkdtemp(join(tmpdir(), 'final-reserve-inputs-'));
  const path = join(root, 'input.private');
  await writeFile(path, 'original', { mode: 0o400 });
  const binding = (await readOwnedInstalledInput(path)).binding;
  const monitor = await monitorOriginalInputs({ original: binding });
  try {
    const setup = source({
      finalCapture: async (_finished, reserve) => {
        if (!reserve) throw new Error('Original fixed reserve required');
        await assertFinalReaderReserve(reserve);
        await rename(path, `${path}-original`);
        await writeFile(path, 'original', { mode: 0o400 });
        await expect(assertFinalReaderReserve(reserve)).rejects.toThrow();
        await rm(path);
        await rename(`${path}-original`, path);
        await expect(assertFinalReaderReserve(reserve)).rejects.toThrow();
      },
    });
    const hooks = {
      persist: async () => {},
      verify: async () => {},
      assertInputs: monitor.assertOriginal,
      assertInputIdentity: monitor.assertOriginalIdentity,
    };
    await expect(finalizeInstalledCapture(setup.invocations, setup.finished, hooks)).rejects.toThrow(AggregateError);
  } finally {
    monitor.close();
    await rm(root, { recursive: true });
  }
});

test('slow closing byte verification cannot finish after the original final deadline', async () => {
  now = 10000000;
  let full = 0,
    captured = false;
  const setup = source({
    finalCapture: async (_finished, reserve) => {
      if (!reserve) throw new Error('Original fixed reserve required');
      await assertFinalReaderReserve(reserve);
      captured = true;
    },
  });
  const hooks = {
    persist: async () => {},
    verify: async () => {},
    assertInputs: async () => {
      if (++full === 2) now += 300001;
    },
    assertInputIdentity: async () => {},
  };
  await expect(finalizeInstalledCapture(setup.invocations, setup.finished, hooks)).rejects.toThrow(AggregateError);
  expect(captured).toBe(true);
});
