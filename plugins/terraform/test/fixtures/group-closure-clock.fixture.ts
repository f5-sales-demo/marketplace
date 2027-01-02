import { expect, mock, test } from 'bun:test';

const { linuxMonotonicMs: originalClock } = await import('../../src/linux-clock');
let offset = 0;
mock.module('../../src/linux-clock', () => ({ linuxMonotonicMs: () => originalClock() + offset }));
const controller = await import('../../src/installed-apply-controller');
const { readOriginalExecutionCompletion } = await import('../../src/original-output-stream');
const { inspectFinalReaderReserve } = await import('../../src/reader-final-reserve');
const path = new URL(
  '../test/fixtures/apply-group-closure.fixture.ts',
  import.meta.resolve('../../src/installed-apply-controller'),
);
const { withGroupClosure } = await import(path.href);

test('an original completed stream cannot renew its final callback after reserve expiry', async () => {
  await expect(
    withGroupClosure(async (input: import('./apply-group-closure.fixture').GroupClosureFixtureInput) => {
      if (!input.final.reserve) throw new Error('Original final reserve required');
      const snapshot = inspectFinalReaderReserve(input.final.reserve);
      const originalDeadline = input.final.original.budget.deadline;
      expect(input.finished.originalGroupClosed).toBe(false);
      expect(input.completion.originalGroupClosed).toBe(true);
      offset = snapshot.finalDeadlineMs - originalClock() + 1;
      await expect(controller.acknowledgeOriginalApplyGroupClosure(input.final, input.completion)).rejects.toThrow();
      expect(input.final.original.budget.deadline).toBe(originalDeadline);
      expect(input.events.filter((row) => row.phase === 'group-closure-source')).toHaveLength(0);
    }),
  ).rejects.toThrow();
}, 60000);

test('already acknowledged closure remains inspectable after capture expiry without renewing its reserve', async () => {
  offset = 0;
  let verified = false;
  await expect(
    withGroupClosure(async (input: import('./apply-group-closure.fixture').GroupClosureFixtureInput) => {
      if (!input.final.reserve) throw new Error('Original final reserve required');
      const snapshot = inspectFinalReaderReserve(input.final.reserve);
      await controller.acknowledgeOriginalApplyGroupClosure(input.final, input.completion);
      offset = snapshot.finalDeadlineMs - originalClock() + 1;
      await expect(controller.assertOriginalApplyCallback(input.final)).rejects.toThrow();
      await expect(input.final.execution.output.read('stdout')).rejects.toThrow('Original output capture');
      await controller.assertOriginalApplyGroupClosed(input.final);
      expect(() => readOriginalExecutionCompletion(input.final.execution.output, input.completion)).toThrow(
        'Original completion source is refused',
      );
      verified = true;
      expect(inspectFinalReaderReserve(input.final.reserve)).toEqual(snapshot);
      expect(input.finished.originalGroupClosed).toBe(false);
    }),
  ).rejects.toThrow();
  expect(verified).toBe(true);
}, 60000);

test('an observer ABI gate closed before submission remains attributable after reserve expiry', async () => {
  offset = 0;
  const { createHash, randomUUID } = await import('node:crypto');
  const { mkdir, readFile, rename, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const source = await import('../../src/original-access-reader-source');
  const { assertOriginalReaderGroupClosure } = await import('../../src/original-reader-group-closure');
  const { signalFreeFinalReaderExecutor } = await import('../../src/signal-free-executor');
  await withGroupClosure(
    async ({ final, completion }: import('./apply-group-closure.fixture').GroupClosureFixtureInput) => {
      await controller.acknowledgeOriginalApplyGroupClosure(final, completion);
      if (!final.reserve) throw new Error('Original final reserve required');
      const reserve = inspectFinalReaderReserve(final.reserve);
      const path = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
      const executable = {
        path,
        sha256: createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
      };
      const directory = join(final.original.executionDirectory, `gcp-observer-abi-captures-${randomUUID()}`);
      await mkdir(directory, { mode: 0o700 });
      const script = join(directory, 'must-not-run.py');
      const marker = join(directory, 'command-ran');
      await writeFile(script, `from pathlib import Path\nPath(${JSON.stringify(marker)}).touch()\n`, { mode: 0o400 });
      const args = ['-I', '-B', script];
      const recorder = await source.openOriginalAccessReaderCapture({
        callback: final,
        family: 'observer',
        role: 'abi',
        instanceId: '123456789',
        directory,
        python: executable,
        executable,
        args,
      });
      const port = Object.freeze({});
      source.bindOriginalAccessReaderCapture(port, recorder);
      let finalCalls = 0;
      let gatePid: number | undefined;
      let expiredChecks = 0;
      const execute = signalFreeFinalReaderExecutor(
        {
          python: executable,
          executable,
          originalStartMs: final.original.budget.start,
          originalDeadlineMs: final.original.budget.deadline,
          assertOriginal: async () => {
            if (offset && ++expiredChecks === 2) {
              const deadline = Date.now() + 2000;
              while (await Bun.file(`/proc/${gatePid}/stat`).exists()) {
                if (Date.now() >= deadline) throw new Error('Original unreleased gate did not close');
                await Bun.sleep(10);
              }
            }
          },
          beforeRelease: async (value) => {
            gatePid = value.identity.pid;
            offset = reserve.finalDeadlineMs - originalClock() + 1;
            throw new Error('Original ABI startup crossed the reserve');
          },
          finalCapture: async (value) => {
            finalCalls++;
            await recorder.capture(value);
          },
        },
        final.reserve,
      );
      await recorder.begin();
      try {
        try {
          await expect(execute({ cwd: directory, args, env: {} })).rejects.toThrow();
        } finally {
          recorder.finished(execute);
        }
        expect(finalCalls).toBe(0);
        expect(await Bun.file(marker).exists()).toBe(false);
        expect(await Bun.file(join(directory, 'reader-final.private.json')).exists()).toBe(false);
        const row = await source.collectInstalledOriginalAccessReaderSource(port);
        expect(row.attemptCount).toBe(1);
        expect(row.witnesses).toHaveLength(1);
        const [witness] = row.witnesses;
        expect(witness.captureComplete).toBe(false);
        expect(witness.executionAccepted).toBe(false);
        expect(witness.physicalGroupAbsent).toBe(true);
        expect(witness.inputs.submission).toBeUndefined();
        await assertOriginalReaderGroupClosure(witness);
        const retained = witness.inputs.capture.path;
        const bytes = await readFile(retained);
        await rename(retained, `${retained}.original`);
        await writeFile(retained, bytes, { mode: 0o400 });
        await expect(source.collectInstalledOriginalAccessReaderSource(port)).rejects.toThrow();
        await expect(assertOriginalReaderGroupClosure(witness)).rejects.toThrow();
      } finally {
        offset = 0;
      }
    },
  );
}, 60000);

for (const exit of [1, 0] as const)
  test(`late observer ABI closure requires a native nonzero exit: ${exit}`, async () => {
    offset = 0;
    const { createHash, randomUUID } = await import('node:crypto');
    const { mkdir, readFile, rename, writeFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const source = await import('../../src/original-access-reader-source');
    const { assertOriginalReaderGroupClosure } = await import('../../src/original-reader-group-closure');
    const { signalFreeFinalReaderExecutor } = await import('../../src/signal-free-executor');
    await withGroupClosure(
      async ({ final, completion }: import('./apply-group-closure.fixture').GroupClosureFixtureInput) => {
        await controller.acknowledgeOriginalApplyGroupClosure(final, completion);
        if (!final.reserve) throw new Error('Original final reserve required');
        const reserve = inspectFinalReaderReserve(final.reserve);
        const path = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
        const executable = {
          path,
          sha256: createHash('sha256')
            .update(await readFile(path))
            .digest('hex'),
        };
        const directory = join(final.original.executionDirectory, `gcp-observer-abi-captures-${randomUUID()}`);
        await mkdir(directory, { mode: 0o700 });
        const script = join(directory, 'guest-abi.py');
        await writeFile(script, `import sys\nsys.exit(${exit})\n`, { mode: 0o400 });
        const args = ['-I', '-B', script];
        const recorder = await source.openOriginalAccessReaderCapture({
          callback: final,
          family: 'observer',
          role: 'abi',
          instanceId: '123456789',
          directory,
          python: executable,
          executable,
          args,
        });
        const port = Object.freeze({});
        source.bindOriginalAccessReaderCapture(port, recorder);
        const execute = signalFreeFinalReaderExecutor(
          {
            python: executable,
            executable,
            originalStartMs: final.original.budget.start,
            originalDeadlineMs: final.original.budget.deadline,
            assertOriginal: async () => {},
            beforeRelease: (value) => recorder.admit(value),
            finalCapture: async (value) => {
              expect(value.submitted).toBe(true);
              expect(value.actualExitCode).toBe(exit);
              expect(value.originalGroupClosed).toBe(true);
              expect(value.finishedMs).toBeLessThan(reserve.finalDeadlineMs);
              offset = reserve.finalDeadlineMs - originalClock() + 1;
              throw new Error('Original ABI collector reached its reserve');
            },
          },
          final.reserve,
        );
        await recorder.begin();
        try {
          try {
            await expect(execute({ cwd: directory, args, env: {} })).rejects.toThrow();
          } finally {
            recorder.finished(execute);
          }
          expect(await Bun.file(join(directory, 'reader-final.private.json')).exists()).toBe(false);
          if (exit === 0) {
            await expect(source.assertOriginalLateSubmittedAbiClosed(port)).rejects.toThrow();
            return;
          }
          await source.assertOriginalLateSubmittedAbiClosed(port);
          const refusal = join(directory, '.terraform-executor-lock/capture-unresolved.json');
          const bytes = await readFile(refusal);
          await source.assertOriginalLateSubmittedAbiClosed(port);
          expect(await readFile(refusal)).toEqual(bytes);
          const [witness] = (await source.collectInstalledOriginalAccessReaderSource(port)).witnesses;
          expect(witness.captureComplete).toBe(false);
          expect(witness.executionAccepted).toBe(false);
          expect(witness.inputs.submission).toBeDefined();
          await assertOriginalReaderGroupClosure(witness);
          const retained = witness.inputs.capture.path;
          const captured = await readFile(retained);
          await rename(retained, `${retained}.original`);
          await writeFile(retained, captured, { mode: 0o400 });
          await expect(source.assertOriginalLateSubmittedAbiClosed(port)).rejects.toThrow();
          expect(await readFile(refusal)).toEqual(bytes);
        } finally {
          offset = 0;
        }
      },
    );
  }, 60000);
