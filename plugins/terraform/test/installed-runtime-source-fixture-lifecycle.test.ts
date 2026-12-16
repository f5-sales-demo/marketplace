/** Exercise recurring native fixture cleanup, preserving configured failure evidence only. */
import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';

test('native source-closure fixtures retire after original exit and retain bounded intentional failure captures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'source-closure-lifecycle-'));
  try {
    const source = new URL('./installed-runtime-source-closure.test.ts', import.meta.url).pathname;
    const child = Bun.spawn([process.execPath, 'test', source], {
      env: { ...process.env, CE_TEST_CAPTURE_ARTIFACTS: root },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(await child.exited).toBe(0);
    await output;
    const entries = await readdir(root);
    expect(entries.filter((name) => name.startsWith('runtime-source-closure-'))).toHaveLength(0);
    const archives = entries.filter((name) => name.startsWith('source-closure-'));
    expect(archives).toHaveLength(4);
    for (const name of archives) {
      const manifest = await Bun.file(join(root, name, 'manifest.private.json')).json();
      expect(manifest.status).toBe('retained');
      expect(manifest.guestAcceptanceComplete).toBe(false);
      const retention = await Bun.file(join(root, name, 'retention.private.json')).json();
      expect(retention.owner).toBe('issue1559');
      expect(retention.releaseCondition).toBeDefined();
    }
  } finally {
    for (const name of await readdir(root)) {
      if (name.startsWith('runtime-source-closure-'))
        await assertExecutorProcessGroupAbsent(join(root, name, 'original-group'));
    }
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
