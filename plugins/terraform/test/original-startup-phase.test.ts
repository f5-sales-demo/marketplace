import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linuxMonotonicMs } from '../src/linux-clock';
import { signalFreeTerraformExecutor } from '../src/signal-free-executor';

test('original startup phase evidence brackets a refused callback without exposing its cause or submitting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'startup-phase-'));
  const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
  const binding = {
    path: python,
    sha256: createHash('sha256')
      .update(await readFile(python))
      .digest('hex'),
  };
  const script = join(root, 'must-not-run.py');
  await writeFile(script, "raise RuntimeError('forbidden execution')\n", { mode: 0o400 });
  const start = linuxMonotonicMs();
  let identity: unknown;
  let deadline = 0;
  const execute = signalFreeTerraformExecutor({
    python: binding,
    executable: binding,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertOriginal: async () => {},
    beforeRelease: async (admission) => {
      identity = admission.identity;
      deadline = admission.startupDeadlineMs;
      await Bun.sleep(50);
      throw new Error('synthetic-private-cause');
    },
    finalCapture: async () => {},
  });
  try {
    expect((await execute({ cwd: root, args: [script], env: {} })).code).not.toBe(0);
    const dirs = await readdir(join(root, 'executor-diagnostics'));
    expect(dirs).toHaveLength(1);
    const directory = join(root, 'executor-diagnostics', dirs[0]);
    const raw = await readFile(join(directory, 'startup-phases.private.jsonl'), 'utf8');
    const rows = raw
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const begun = rows.find((row) => row.phase === 'callback-start');
    const refused = rows.find((row) => row.phase === 'callback-refused');
    expect(begun).toBeDefined();
    expect(refused).toBeDefined();
    expect(refused.observedMonotonicMs - begun.observedMonotonicMs).toBeGreaterThanOrEqual(50);
    expect(begun.identity).toEqual(identity);
    expect(begun.startupDeadlineMs).toBe(deadline);
    expect(begun.originalDeadlineMs - begun.originalStartMs).toBe(7200000);
    expect(raw).not.toContain('synthetic-private-cause');
    const completion = JSON.parse(await readFile(join(directory, 'completion.private.json'), 'utf8'));
    expect(completion.submitted).toBe(false);
    expect(completion.actualExitCode).toBe(73);
    expect(completion.originalGroupClosed).toBe(true);
    expect(completion.signalsSent).toBe(false);
  } finally {
    const dirs = await readdir(join(root, 'executor-diagnostics'));
    for (const name of dirs) {
      const completion = JSON.parse(
        await readFile(join(root, 'executor-diagnostics', name, 'completion.private.json'), 'utf8'),
      );
      expect(completion.originalGroupClosed).toBe(true);
    }
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
