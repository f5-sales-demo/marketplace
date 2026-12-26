/** Real Linux executor/lock behavior over synthetic commands; no cloud acceptance. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { recoverClosedGcpCreateReaders } from '../src/closed-gcp-create-recovery';
import { createInstalledCleanupExecutor } from '../src/installed-cleanup-executor';
import { linuxMonotonicMs } from '../src/linux-clock';
import * as executors from '../src/signal-free-executor';
import { closedReaderGroupFixture } from './closed-reader-group-fixture';

const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function policy(finalCapture: executors.SignalFreeExecutionPolicy['finalCapture']) {
  const start = linuxMonotonicMs();
  const binding = { path: python, sha256: hash(await readFile(python)) };
  return {
    python: binding,
    executable: binding,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertOriginal: async () => {},
    finalCapture,
  };
}
test('cleanup gets a distinct executor lock while original failed capture evidence remains exact', async () => {
  const f = await closedReaderGroupFixture();
  let recovered: Awaited<ReturnType<typeof recoverClosedGcpCreateReaders>> | undefined;
  try {
    const script = join(f.root, 'command.py');
    await writeFile(script, 'print("synthetic execution")\n', { mode: 0o400 });
    const original = executors.signalFreeTerraformExecutor(
      await policy(async () => {
        throw new Error('Synthetic capture incomplete');
      }),
    );
    await expect(original({ cwd: f.directory, args: [script], env: {} })).rejects.toThrow();
    const parent = join(f.directory, '.terraform-executor-lock');
    const names = ['claim.json', 'lifetime.json', 'capture-unresolved.json'];
    const before = await Promise.all(names.map((n) => readFile(join(parent, n))));
    recovered = await recoverClosedGcpCreateReaders({
      store: f.store,
      owner: f.owner,
      deployment: f.deployment,
      receipt: f.receipt,
    });
    const p = await policy(async (capture) => {
      expect(capture.signalsSent).toBe(false);
      expect(capture.originalGroupClosed).toBe(true);
    });
    const executable = join(f.root, 'synthetic-terraform');
    await writeFile(executable, `#!${python}\nprint("synthetic cleanup")\n`, { mode: 0o700 });
    // Rebuild only the test transport executable; production gets the verified Terraform binding.
    const transport = createInstalledCleanupExecutor({
      directory: f.directory,
      originalCreate: recovered,
      python: p.python,
      terraform: { path: executable, sha256: hash(await readFile(executable)) },
      originalStartMs: p.originalStartMs,
      originalDeadlineMs: p.originalDeadlineMs,
      assertInputs: p.assertOriginal,
      finalCapture: p.finalCapture,
    });
    expect((await transport({ cwd: f.directory, args: ['version', '-json'], env: {} })).code).toBe(0);
    for (const [i, name] of names.entries()) expect(await readFile(join(parent, name))).toEqual(before[i]);
    expect(await Bun.file(join(f.directory, '.terraform-cleanup-executor-lock', 'claim.json')).exists()).toBe(false);
    recovered.close();
    await expect(transport({ cwd: f.directory, args: ['version', '-json'], env: {} })).rejects.toThrow();
  } finally {
    recovered?.close();
    await rm(f.root, { recursive: true, force: true });
  }
});
test('a caller-created closure object cannot select the cleanup execution path', async () => {
  const fake = {
    executionAuthorized: false,
    executionDirectory: '/tmp',
    assertIndependentClosure: async () => {},
    readReference: async () => ({}),
    close: () => {},
  };
  expect(() =>
    executors.signalFreeGcpCleanupExecutor(
      {
        python: { path: python, sha256: '0'.repeat(64) },
        executable: { path: python, sha256: '0'.repeat(64) },
        originalStartMs: 0,
        originalDeadlineMs: 7200000,
        assertOriginal: async () => {},
        finalCapture: async () => {},
      },
      fake as never,
    ),
  ).toThrow();
});
