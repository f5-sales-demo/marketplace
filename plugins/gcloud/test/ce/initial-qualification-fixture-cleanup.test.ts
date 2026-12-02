import { expect, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('initial qualification fixtures clean all roots across shared-module test files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'initial-gcp-fixture-cleanup-'));
  const cases = [
    'initial workflow consumes reviewed deployment once and inspects repeated apply without opening another actor',
    'registered initial no-state cleanup reviews all21 absences and completes two resumes without submitting',
  ];
  const child = Bun.spawn(
    [
      process.execPath,
      'test',
      '--test-name-pattern',
      cases.map((name) => `^${name}$`).join('|'),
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
    // Each selected case allocates a fixture from a different test context.
    // The ordinary full suite owns all other cases; this regression checks
    // shared-module cleanup without nesting two complete suites in its bound.
    expect(output + errors).toMatch(/\b2 pass\b/);
    for (const name of cases) expect(output + errors).toContain(name);
    expect(await readdir(directory)).toEqual([]);
  } finally {
    // Preserve evidence if the original child has not independently exited.
    if (child.exitCode !== null) await rm(directory, { recursive: true, force: true });
  }
}, 30000);
