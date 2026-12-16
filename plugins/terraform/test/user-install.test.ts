import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  terraformInstallArgv,
  terraformRuntimeInstallArgv,
  terraformVerificationArgv,
} from '../extensions/integration';

describe('Terraform user-scope setup', () => {
  test('Linux runtime setup uses the bundled isolated Python prerequisite without sudo or global pip', () => {
    const args = terraformRuntimeInstallArgv('linux');
    expect(args.slice(0, 3)).toEqual(['python3', '-I', '-B']);
    expect(args[3].endsWith('/plugins/terraform/scripts/install_runtime.py')).toBe(true);
    expect(args).not.toContain('sudo');
    expect(args).not.toContain('pip');
  });

  test('bundled runtime installer refuses unsafe and incomplete installations', async () => {
    const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3');
    if (!python) throw new Error('Python fixture prerequisite is missing');
    const child = Bun.spawn([python, '-B', join(import.meta.dir, '../../../tests/test_terraform_runtime_install.py')], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(`Runtime installer safety failed: ${stdout}${stderr}`);
    expect(code).toBe(0);
  });

  test('direct installer entrypoints execute all cases and release their fixtures and cache', async () => {
    const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3');
    if (!python) throw new Error('Python fixture prerequisite is missing');
    const root = await mkdtemp(join(tmpdir(), 'terraform-entrypoint-artifacts-'));
    try {
      const child = Bun.spawn(
        [
          python,
          '-B',
          '-m',
          'pytest',
          '-q',
          '-p',
          'no:cacheprovider',
          '--basetemp',
          join(root, 'fixtures'),
          join(import.meta.dir, '../../../tests/test_terraform_installer_test_artifacts.py'),
        ],
        {
          stdout: 'pipe',
          stderr: 'pipe',
          env: { ...process.env, TMPDIR: root, PYTHONDONTWRITEBYTECODE: '1' },
        },
      );
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (code !== 0) throw new Error(`Installer artifact regression failed: ${stdout}${stderr}`);
      expect(stdout).toContain('2 passed');
      expect(code).toBe(0);
    } finally {
      await rm(root, { recursive: true });
    }
  }, 30_000);

  test('Linux setup runs the bundled pinned installer without privilege escalation', () => {
    const args = terraformInstallArgv('linux');
    expect(args[0]).toBe('python3');
    expect(args[1].endsWith('/plugins/terraform/scripts/install_terraform.py')).toBe(true);
    expect(args).not.toContain('sudo');
    expect(args).not.toContain('apt-get');
  });

  test('bundled installer safety suite runs through the same plugin bytes', async () => {
    const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3');
    if (!python) throw new Error('Python fixture prerequisite is missing');
    const child = Bun.spawn([python, '-B', join(import.meta.dir, '../../../tests/test_terraform_user_install.py')], {
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(`User installer safety failed: ${stdout}${stderr}`);
    expect(code).toBe(0);
  });
});

test('Linux setup verifies the qualified version cache rather than an unrelated ambient version', () => {
  expect(terraformVerificationArgv('linux')).toEqual([...terraformInstallArgv('linux'), '--check']);
  expect(terraformVerificationArgv('darwin')).toEqual(['terraform', 'version']);
});
