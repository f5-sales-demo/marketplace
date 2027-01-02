/** Durable reader-reference source tests; no cloud or guest acceptance. */
import { expect, test } from 'bun:test';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { recoverInstalledCreateReaderReference } from '../src/installed-reader-input-retention';
import { closedCreateReaderFixture } from './closed-gcp-create-reader-fixtures';

test('receipt-derived original reader reference reopens without scanning or republishing', async () => {
  const f = await closedCreateReaderFixture();
  try {
    const original = await f.retention.readReference();
    expect(original.name).toBe(`immutable-installed-create-readers-${f.receipt.planSha256}.json`);
    const names = await readdir(f.store.directory);
    const recovered = await recoverInstalledCreateReaderReference({
      store: f.store,
      owner: f.owner,
      executionDirectory: f.directory,
      receipt: f.receipt,
    });
    expect(recovered).toEqual(original);
    expect(await readdir(f.store.directory)).toEqual(names);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('a planning-only UUID record cannot replace a missing consumed-create reference', async () => {
  const f = await closedCreateReaderFixture();
  try {
    const original = await f.retention.readReference();
    await rm(original.binding.path);
    await expect(
      recoverInstalledCreateReaderReference({
        store: f.store,
        owner: f.owner,
        executionDirectory: f.directory,
        receipt: f.receipt,
      }),
    ).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('durable source refuses the wrong receipt or owning namespace', async () => {
  const f = await closedCreateReaderFixture();
  try {
    await expect(
      recoverInstalledCreateReaderReference({
        store: f.store,
        owner: f.owner,
        executionDirectory: f.directory,
        receipt: { ...f.receipt, planSha256: '0'.repeat(64) },
      }),
    ).rejects.toThrow();
    await expect(
      recoverInstalledCreateReaderReference({
        store: f.store,
        owner: { ...f.owner, account: 'example-foreign-project' },
        executionDirectory: f.directory,
        receipt: f.receipt,
      }),
    ).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

test('a fresh Bun process recovers the same original reader reference without submission', async () => {
  const f = await closedCreateReaderFixture();
  try {
    const original = await f.retention.readReference();
    const payload = join(f.root, 'reader-recovery.json');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(
      payload,
      JSON.stringify({ owner: f.owner, receipt: f.receipt, directory: f.directory, storeRoot: join(f.root, 'store') }),
      { mode: 0o400 },
    );
    const modulePath = new URL('../src/installed-reader-input-retention.ts', import.meta.url).pathname;
    const storePath = new URL('../../platform/src/ce/deployment-store.ts', import.meta.url).pathname;
    const script = join(f.root, 'recover-reader.ts');
    await writeFile(
      script,
      [
        `import {CeDeploymentStore} from ${JSON.stringify(storePath)};`,
        `import {recoverInstalledCreateReaderReference} from ${JSON.stringify(modulePath)};`,
        'const p=await Bun.file(process.argv[2]).json();',
        'const store=await CeDeploymentStore.open(p.storeRoot,p.owner);',
        'const reference=await recoverInstalledCreateReaderReference({store,owner:p.owner,executionDirectory:p.directory,receipt:p.receipt});',
        'console.log(JSON.stringify(reference));',
      ].join('\n'),
      { mode: 0o400 },
    );
    const child = Bun.spawn([process.execPath, script, payload], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(await child.exited).toBe(0);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual(original);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

test('replacement before recovery cannot become a newly original reference', async () => {
  const f = await closedCreateReaderFixture();
  try {
    const original = await f.retention.readReference();
    const { readFile, rename, writeFile } = await import('node:fs/promises');
    const replacement = `${original.binding.path}.replacement`;
    await writeFile(replacement, await readFile(original.binding.path), { mode: 0o400 });
    await rename(replacement, original.binding.path);
    await expect(
      recoverInstalledCreateReaderReference({
        store: f.store,
        owner: f.owner,
        executionDirectory: f.directory,
        receipt: f.receipt,
      }),
    ).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
