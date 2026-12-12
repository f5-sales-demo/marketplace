/** Independent closure source tests with real immutable group-set storage; no live acceptance. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { recoverClosedGcpCreateReaders } from '../src/closed-gcp-create-recovery';
import { createInstalledReaderInputRetention } from '../src/installed-reader-input-retention';
import { readOwnedInstalledInput } from '../src/installed-runtime';
import {
  closeInstalledOriginalRuntimeSources,
  type OriginalInstalledRuntimeGroup,
} from '../src/installed-runtime-source-closure';
import { linuxMonotonicMs } from '../src/linux-clock';
import type { OriginalInputBinding } from '../src/original-input-monitor';
import { signalFreeTerraformExecutor } from '../src/signal-free-executor';
import { closedCreateReaderFixture } from './closed-gcp-create-reader-fixtures';
import { closedReaderGroupFixture } from './closed-reader-group-fixture';

test('closed create recovery independently validates original reader group coverage without execution', async () => {
  const f = await closedReaderGroupFixture();
  try {
    const original = await f.retention.readReference();
    const recovered = await recoverClosedGcpCreateReaders({
      store: f.store,
      owner: f.owner,
      deployment: f.deployment,
      receipt: f.receipt,
    });
    try {
      await recovered.assertIndependentClosure();
      expect(await recovered.readReference()).toEqual(original);
      expect(recovered.executionAuthorized).toBe(false);
    } finally {
      recovered.close();
    }
    await expect(recovered.assertIndependentClosure()).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('closure recovery rejects source records that lack an original reader group set', async () => {
  const f = await closedCreateReaderFixture();
  try {
    await expect(
      recoverClosedGcpCreateReaders({ store: f.store, owner: f.owner, deployment: f.deployment, receipt: f.receipt }),
    ).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

test('a retained executor lock remains untouched and prevents closure recovery', async () => {
  const f = await closedReaderGroupFixture();
  const { acquireProcessLock } = await import('../../platform/src/ce/process-lock');
  let release: (() => Promise<void>) | undefined;
  try {
    const lock = join(f.directory, '.terraform-executor-lock');
    release = await acquireProcessLock(lock);
    const original = await readFile(join(lock, 'claim.json'));
    await expect(
      recoverClosedGcpCreateReaders({ store: f.store, owner: f.owner, deployment: f.deployment, receipt: f.receipt }),
    ).rejects.toThrow();
    expect(await readFile(join(lock, 'claim.json'))).toEqual(original);
  } finally {
    await release?.();
    await rm(f.root, { recursive: true, force: true });
  }
});
test('changed original reader group evidence permanently invalidates recovered closure', async () => {
  const f = await closedReaderGroupFixture();
  try {
    const recovered = await recoverClosedGcpCreateReaders({
      store: f.store,
      owner: f.owner,
      deployment: f.deployment,
      receipt: f.receipt,
    });
    try {
      const binding = Object.values(f.readers)[0];
      const replacement = `${binding.path}.replacement`;
      await writeFile(replacement, await readFile(binding.path), { mode: 0o400 });
      await rename(replacement, binding.path);
      await expect(recovered.assertIndependentClosure()).rejects.toThrow();
      await expect(recovered.readReference()).rejects.toThrow();
    } finally {
      recovered.close();
    }
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('fresh process verifies the exact original closed source and returns its reference', async () => {
  const f = await closedReaderGroupFixture();
  try {
    const payload = join(f.root, 'closure-recovery.json'),
      script = join(f.root, 'closure-recovery.ts');
    await writeFile(
      payload,
      JSON.stringify({
        storeRoot: join(f.root, 'store'),
        owner: f.owner,
        deployment: f.deployment,
        receipt: f.receipt,
      }),
      { mode: 0o400 },
    );
    const modulePath = new URL('../src/closed-gcp-create-recovery.ts', import.meta.url).pathname;
    const storePath = new URL('../../platform/src/ce/deployment-store.ts', import.meta.url).pathname;
    await writeFile(
      script,
      [
        `import {recoverClosedGcpCreateReaders} from ${JSON.stringify(modulePath)};`,
        `import {CeDeploymentStore} from ${JSON.stringify(storePath)};`,
        'const p=await Bun.file(process.argv[2]).json();const store=await CeDeploymentStore.open(p.storeRoot,p.owner);',
        'const value=await recoverClosedGcpCreateReaders({store,owner:p.owner,deployment:p.deployment,receipt:p.receipt});',
        'try{await value.assertIndependentClosure();console.log(JSON.stringify(await value.readReference()));}finally{value.close();}',
      ].join('\n'),
      { mode: 0o400 },
    );
    const child = Bun.spawn([process.execPath, script, payload], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(await child.exited).toBe(0);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual(await f.retention.readReference());
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

for (const fault of ['engine', 'backend', 'configuration'] as const)
  test(`recovered source refuses a substituted original deployment before issuing cleanup transport: ${fault}`, async () => {
    const f = await closedReaderGroupFixture();
    try {
      const deployment = {
        ...f.deployment,
        ...(fault === 'engine' ? { engine: 'native' } : {}),
        ...(fault === 'backend' ? { backendIdentity: 'foreign:backend' } : {}),
        ...(fault === 'configuration' ? { configuration: '{"foreign":true}' } : {}),
      };
      await expect(
        recoverClosedGcpCreateReaders({
          store: f.store,
          owner: f.owner,
          deployment: deployment as never,
          receipt: f.receipt,
        }),
      ).rejects.toThrow();
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });

test('a failed final capture issues original reader inputs before the owning executor exits naturally', async () => {
  const f = await closedReaderGroupFixture(true);
  const release = join(f.root, 'natural-exit');
  const running = join(f.root, 'original-running');
  const worker = join(f.root, 'original.py');
  const groupDirectory = join(f.root, 'original-group');
  const groups: OriginalInstalledRuntimeGroup[] = [];
  const retention = createInstalledReaderInputRetention({
    store: f.store,
    owner: f.owner,
    executionDirectory: f.directory,
    readInputs: async () => f.readers,
    createReceipt: () => f.receipt,
    executionGroups: () => groups,
  });
  const recover = () => recoverClosedGcpCreateReaders(f);
  const lock = join(f.directory, '.terraform-executor-lock');
  let native: Promise<unknown> | undefined;
  try {
    await mkdir(groupDirectory, { mode: 0o700 });
    await writeFile(
      worker,
      [
        'import os,time',
        `open(${JSON.stringify(running)},'x').close()`,
        'deadline=time.monotonic()+15',
        `while not os.path.exists(${JSON.stringify(release)}):`,
        ' if time.monotonic()>=deadline: raise RuntimeError("fixture exit missing")',
        ' time.sleep(0.01)',
      ].join('\n'),
      { mode: 0o400 },
    );
    const path = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
    const executable = {
      path,
      sha256: createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    };
    const start = linuxMonotonicMs();
    const execute = signalFreeTerraformExecutor({
      python: executable,
      executable,
      originalStartMs: start,
      originalDeadlineMs: start + 7_200_000,
      assertOriginal: async () => {},
      assertOriginalIdentity: async () => {
        try {
          await access(running);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
          throw error;
        }
        throw new Error('Fixture entered final capture while original executor runs');
      },
      assertFinalInputs: async () => {},
      beforeRelease: async () => {
        const inputs: Record<string, OriginalInputBinding> = {};
        for (const name of ['claim', 'lifetime']) {
          const copy = join(groupDirectory, `${name}.json`);
          await writeFile(copy, await readFile(join(lock, `${name}.json`)), { mode: 0o400 });
          inputs[name] = (await readOwnedInstalledInput(copy)).binding;
        }
        groups.push({ directory: groupDirectory, inputs });
      },
      finalCapture: async (capture) => {
        try {
          expect(capture.submitted).toBe(true);
          expect(capture.originalGroupClosed).toBe(false);
          expect(capture.signalsSent).toBe(false);
          const closeCapture = async () => {
            throw new Error('Live original executor cannot close capture');
          };
          await expect(
            closeInstalledOriginalRuntimeSources({
              active: 0,
              executionDirectory: f.directory,
              groups,
              closeCapture,
              retainLiveCaptureSources: retention.retain,
              retire: () => {
                throw new Error('Live original executor cannot retire');
              },
            }),
          ).rejects.toThrow('Original executor process group remains live');
          await expect(retention.readReference()).resolves.toBeDefined();
          await expect(recover()).rejects.toThrow('Original executor process group remains live');
        } finally {
          await writeFile(release, 'exit', { flag: 'wx', mode: 0o400 });
        }
        throw new Error('Fixture refused final guest capture');
      },
    });
    native = execute({ cwd: f.directory, args: [worker], env: {} });
    await expect(native).rejects.toThrow('Fixture refused final guest capture');
    const failure = join(lock, 'capture-unresolved.json');
    const originalFailure = await readFile(failure);
    const recovered = await recover();
    try {
      expect(recovered.executionAuthorized).toBe(false);
      expect(await recovered.readReference()).toEqual(await retention.readReference());
      expect(await readFile(failure)).toEqual(originalFailure);
    } finally {
      recovered.close();
    }
  } finally {
    await native?.catch(() => undefined);
    await rm(f.root, { recursive: true, force: true });
  }
}, 25_000);
