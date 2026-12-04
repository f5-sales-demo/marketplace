import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { recoverClosedGcpCreateReaders } from '../src/closed-gcp-create-recovery';
import { createInstalledCleanupExecutor } from '../src/installed-cleanup-executor';
import { linuxMonotonicMs } from '../src/linux-clock';
import { signalFreeTerraformExecutor } from '../src/signal-free-executor';
import { closedReaderGroupFixture } from './closed-reader-group-fixture';

const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function fixture(body: string) {
  const f = await closedReaderGroupFixture();
  const root = f.root,
    directory = f.directory;
  cleanups.push(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const binding = { path: python, sha256: hash(await readFile(python)) };
  const start = linuxMonotonicMs();
  const originalScript = join(root, 'original.py');
  await writeFile(originalScript, 'print("original")\n', { mode: 0o400 });
  await expect(
    signalFreeTerraformExecutor({
      python: binding,
      executable: binding,
      originalStartMs: start,
      originalDeadlineMs: start + 7200000,
      assertOriginal: async () => {},
      finalCapture: async () => {
        throw new Error('Synthetic original capture failure');
      },
    })({ cwd: directory, args: [originalScript], env: {} }),
  ).rejects.toThrow();
  const recovered = await recoverClosedGcpCreateReaders({
    store: f.store,
    owner: f.owner,
    deployment: f.deployment,
    receipt: f.receipt,
  });
  cleanups.unshift(async () => {
    recovered.close();
  });
  const retained = join(directory, '.terraform-executor-lock', 'capture-unresolved.json');
  const retainedBytes = await readFile(retained);
  const diagnosticsDirectory = join(directory, 'executor-diagnostics');
  const executable = join(root, 'fixture-terraform');
  await writeFile(
    executable,
    `#!${python}
import sys,os,json,time
from pathlib import Path
${body}
`,
    { mode: 0o700 },
  );
  await chmod(executable, 0o700);
  let closureChecks = 0;
  const execute = createInstalledCleanupExecutor({
    directory,
    originalCreate: recovered,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    finalCapture: async (capture) => {
      expect(capture.signalsSent).toBe(false);
    },
    python: { path: python, sha256: hash(await readFile(python)) },
    terraform: { path: executable, sha256: hash(await readFile(executable)) },
    assertInputs: async () => {
      closureChecks++;
      expect(await readFile(retained)).toEqual(retainedBytes);
    },
  });
  return {
    root,
    directory,
    diagnosticsDirectory,
    retained,
    retainedBytes,
    execute,
    closureChecks: () => closureChecks,
  };
}

test('cleanup uses the same Terraform workspace through a separate native gate and preserves its failed lock', async () => {
  const f = await fixture('print(json.dumps({"cwd":os.getcwd(),"args":sys.argv[1:]}))');
  const result = await f.execute({ cwd: f.directory, args: ['version', '-json'], env: {} });
  expect(result.code).toBe(0);
  const reported = JSON.parse(result.stdout);
  expect(reported.cwd).toBe(f.directory);
  expect(reported.args).toEqual(['version', '-json']);
  expect(await readFile(f.retained)).toEqual(f.retainedBytes);
  expect(f.closureChecks()).toBeGreaterThan(1);
});

test('cleanup refuses foreign workspaces, caller chdir flags and unreviewed auto approval before any execution', async () => {
  const f = await fixture('raise RuntimeError("must-not-run")');
  for (const request of [
    { cwd: f.root, args: ['version', '-json'] },
    { cwd: f.directory, args: ['-chdir=/foreign', 'show'] },
    { cwd: f.directory, args: ['apply', '-auto-approve'] },
  ])
    await expect(f.execute({ ...request, env: {} })).rejects.toThrow();
  expect(await readFile(f.retained)).toEqual(f.retainedBytes);
});

test('cleanup cancellation preserves natural child completion and the original failed capture', async () => {
  const f = await fixture(`Path(${JSON.stringify('started')}).write_text('yes')
time.sleep(0.5)
Path(${JSON.stringify('completed')}).write_text('yes')
print('natural-completion')`);
  const controller = new AbortController();
  const pending = f.execute({
    cwd: f.directory,
    args: ['show', '-json', 'terraform.tfstate'],
    env: {},
    signal: controller.signal,
  });
  const deadline = Date.now() + 5000;
  let started = false;
  while (!started && Date.now() < deadline) {
    for await (const file of new Bun.Glob('started').scan({ cwd: f.directory })) {
      if (file) started = true;
    }
    if (!started) await Bun.sleep(10);
  }
  expect(started).toBe(true);
  controller.abort();
  const result = await pending;
  expect(result.code).toBe(1);
  const completed = await Array.fromAsync(new Bun.Glob('completed').scan({ cwd: f.directory }));
  expect(completed).toHaveLength(1);
  expect(await readFile(f.retained)).toEqual(f.retainedBytes);
});

test('final byte verification does not revive the retired live capture callback', async () => {
  const f = await closedReaderGroupFixture();
  const source = await recoverClosedGcpCreateReaders({
    store: f.store,
    owner: f.owner,
    deployment: f.deployment,
    receipt: f.receipt,
  });
  cleanups.unshift(async () => {
    source.close();
  });
  cleanups.push(async () => {
    await rm(f.root, { recursive: true, force: true });
  });
  const executable = join(f.root, 'final-lifetime-terraform');
  await writeFile(executable, `#!${python}\nprint("source effect")\n`, { mode: 0o700 });
  const start = linuxMonotonicMs();
  let retired = false,
    finalChecks = 0;
  const live = async () => {
    if (retired) throw new Error('Live capture retired');
  };
  const execute = createInstalledCleanupExecutor({
    directory: f.directory,
    originalCreate: source,
    python: { path: python, sha256: hash(await readFile(python)) },
    terraform: { path: executable, sha256: hash(await readFile(executable)) },
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertInputs: live,
    assertInputIdentity: live,
    assertFinalInputs: async () => {
      finalChecks++;
    },
    finalCapture: async () => {
      retired = true;
    },
  });
  expect((await execute({ cwd: f.directory, args: ['version', '-json'], env: {} })).code).toBe(0);
  expect(retired).toBe(true);
  expect(finalChecks).toBeGreaterThan(1);
});
