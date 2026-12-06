import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test.skipIf(process.platform !== 'linux')(
  'original provider kernel/SDK and reader lifecycle Python regressions',
  async () => {
    const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3');
    if (!python) throw new Error('Provider process tests require the development Python/pytest/psutil interpreter');
    const root = await mkdtemp(join(tmpdir(), 'ce-provider-python-suite-'));
    await mkdir(join(root, 'diagnostics'), { mode: 0o700 });
    const stdout = await open(join(root, 'stdout.private.log'), 'wx', 0o600);
    const stderr = await open(join(root, 'stderr.private.log'), 'wx', 0o600);
    const child = Bun.spawn(
      [
        python,
        '-I',
        '-B',
        '-m',
        'pytest',
        '-q',
        '-o',
        `pythonpath=${resolve(import.meta.dir, '../../..')}`,
        resolve(import.meta.dir, '../../../tests/test_gcp_provider_process.py'),
        resolve(import.meta.dir, '../../../tests/test_gcp_provider_stderr_pipe.py'),
        resolve(import.meta.dir, '../../../tests/test_gcp_provider_terminal_exit.py'),
        resolve(import.meta.dir, '../../../tests/test_gcp_provider_current_witness.py'),
      ],
      { stdin: 'ignore', stdout: stdout.fd, stderr: stderr.fd, env: { ...process.env } },
    );
    try {
      const code = await child.exited;
      await writeFile(
        join(root, 'completion.private.json'),
        JSON.stringify({ code, pid: child.pid, signalCode: child.signalCode ?? null }),
        { mode: 0o400, flag: 'wx' },
      );
      if (code !== 0) {
        await writeFile(
          join(root, 'retention.private.json'),
          JSON.stringify({
            owner: 'provider-process-regression',
            purpose: 'Preserve the original failed native provider and SDK test transcript',
            releaseCondition: 'Remove after the failed native case is resolved and verified',
          }),
          { mode: 0o600, flag: 'wx' },
        );
        const raw = await readFile(join(root, 'stdout.private.log'), 'utf8');
        const cases = [
          ...new Set(
            [
              ...raw.matchAll(
                /^(?:FAILED|ERROR) [^\r\n]*\b(test_[a-z0-9_]+\.py)::(?:[A-Za-z_][A-Za-z0-9_]*::)*(test_[a-z0-9_]+)/gm,
              ),
            ].map((match) => `${match[1]}::${match[2]}`),
          ),
        ];
        console.error(
          `Provider Python regressions failed (exit ${code}); cases: ${cases.join(', ') || 'unavailable'}; private diagnostics: ${root}`,
        );
      }
      expect(code).toBe(0);
    } finally {
      await stdout.close();
      await stderr.close();
      if (child.exitCode === 0) await rm(root, { recursive: true });
    }
  },
  // The full native suite includes real process exits and SDK observations.
  // Give concurrent CI enough fixture time while retaining every product deadline.
  120_000,
);
