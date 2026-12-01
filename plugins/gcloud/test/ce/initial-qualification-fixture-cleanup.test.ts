import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('initial qualification fixtures clean all roots across shared-module test files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'initial-gcp-fixture-cleanup-'));
  const child = Bun.spawn(
    [
      process.execPath,
      'test',
      'plugins/gcloud/test/ce/initial-qualification-workflow.test.ts',
      'plugins/gcloud/test/ce/initial-unsubmitted-qualification.test.ts',
    ],
    {
      cwd: join(import.meta.dir, '../../../..'),
      env: { ...process.env, TMPDIR: directory },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  try {
    const [code, output, errors] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect({ code, output: code === 0 ? undefined : output + errors }).toEqual({ code: 0, output: undefined });
    expect(await readdir(directory)).toEqual([]);
  } finally {
    // Preserve evidence if the original child has not independently exited.
    if (child.exitCode !== null) await rm(directory, { recursive: true, force: true });
  }
}, 30000);
