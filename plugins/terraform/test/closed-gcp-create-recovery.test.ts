/** Independent closure source tests with real immutable group-set storage; no live acceptance. */
import { expect, test } from 'bun:test';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { recoverClosedGcpCreateReaders } from '../src/closed-gcp-create-recovery';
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
