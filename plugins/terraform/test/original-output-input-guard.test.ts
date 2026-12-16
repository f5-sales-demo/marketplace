import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readOwnedInstalledInput } from '../src/installed-runtime';
import { linuxMonotonicMs } from '../src/linux-clock';
import { monitorOriginalInputs } from '../src/original-input-monitor';
import { readOriginalExecutionPrefix } from '../src/original-output-stream';
import { type ExecutionCaptureAdmission, signalFreeTerraformExecutor } from '../src/signal-free-executor';

async function executionDirectories(root: string) {
  try {
    return await readdir(join(root, 'executor-diagnostics'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

for (const changed of [false, true])
  test(`original output reads verify admitted input identities without reentering collectors: changed=${changed}`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'original-output-guard-'));
    let heldMonitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
    try {
      await writeFile(
        join(root, 'owner.private.json'),
        JSON.stringify({
          owner: 'issue1559-output-input-regression',
          purpose: 'original output identity regression fixture',
          releaseCondition: 'remove after original process group closure is independently verified',
        }),
        { mode: 0o400 },
      );
      const python = await realpath(process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '');
      const executable = {
        path: python,
        sha256: createHash('sha256')
          .update(await readFile(python))
          .digest('hex'),
      };
      const marker = join(root, 'original.private');
      await writeFile(marker, 'original bytes', { mode: 0o400 });
      const monitor = await monitorOriginalInputs({ marker: (await readOwnedInstalledInput(marker)).binding });
      heldMonitor = monitor;
      const script = join(root, 'must-not-run.py');
      await writeFile(script, "raise RuntimeError('forbidden command')\n", { mode: 0o400 });
      const start = linuxMonotonicMs();
      let collectorChecks = 0,
        outputChecks = 0;
      let callbackFailure: unknown;
      let checked = false;
      const policy = {
        python: executable,
        executable,
        originalStartMs: start,
        originalDeadlineMs: start + 7200000,
        assertOriginal: () => monitor.assertOriginal(),
        assertOriginalIdentity: async () => {
          collectorChecks++;
          await monitor.assertOriginalIdentity();
        },
        assertOutputIdentity: async () => {
          outputChecks++;
          await monitor.assertOriginalIdentity();
        },
        assertFinalInputs: () => monitor.assertOriginal(),
        beforeRelease: async (admission: ExecutionCaptureAdmission) => {
          try {
            const prior = collectorChecks;
            for (let i = 0; i < 3; i++) {
              const prefix = await readOriginalExecutionPrefix(admission.output);
              expect(prefix.identity).toEqual(admission.identity);
              expect(collectorChecks).toBe(prior);
            }
            expect(outputChecks).toBeGreaterThan(3);
            if (changed) {
              await chmod(marker, 0o600);
              await writeFile(marker, 'changed bytes');
              await expect(readOriginalExecutionPrefix(admission.output)).rejects.toThrow();
              await expect(monitor.assertOriginalIdentity()).rejects.toThrow('Original input monitor');
            }
            checked = true;
          } catch (error) {
            callbackFailure = error;
          }
          throw new Error('Deliberately refused local command');
        },
        finalCapture: async () => {},
      };
      const attempt = signalFreeTerraformExecutor(policy)({ cwd: root, args: [script], env: {} });
      if (changed) await expect(attempt).rejects.toThrow();
      else expect((await attempt).code).not.toBe(0);
      if (callbackFailure) throw callbackFailure;
      expect(checked).toBe(true);
      expect(collectorChecks).toBeGreaterThan(0);
      const dirs = await readdir(join(root, 'executor-diagnostics'));
      for (const name of dirs) {
        const completion = JSON.parse(
          await readFile(join(root, 'executor-diagnostics', name, 'completion.private.json'), 'utf8'),
        );
        expect(completion.submitted).toBe(false);
        expect(completion.actualExitCode).toBe(73);
        expect(completion.originalGroupClosed).toBe(true);
        expect(completion.signalsSent).toBe(false);
      }
    } finally {
      heldMonitor?.close();
      const dirs = await executionDirectories(root);
      for (const name of dirs) {
        const completion = JSON.parse(
          await readFile(join(root, 'executor-diagnostics', name, 'completion.private.json'), 'utf8'),
        );
        expect(completion.originalGroupClosed).toBe(true);
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);
