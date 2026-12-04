import { expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const helper = resolve(import.meta.dir, 'run-isolated-bun-tests.ts');

async function fixture(body: (root: string, records: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'isolated-bun-contract-'));
  try {
    await body(root, join(root, 'records.jsonl'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function childBody(label: string, body = '') {
  return `import { test, expect } from 'bun:test';
import { appendFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
test('isolated child ${label}', async () => {
  await appendFile(process.env.ISOLATED_TEST_RECORDS, JSON.stringify({ label: ${JSON.stringify(label)}, pid: process.pid, temporary: process.env.TMPDIR })+'\\n');
  ${body}
});`;
}

async function run(root: string, records: string, files: string[] = []) {
  const child = Bun.spawn([process.execPath, helper, root, ...files], {
    env: { ...process.env, ISOLATED_TEST_RECORDS: records },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

test('files get independent processes and scratch; dependency trees are excluded', async () => {
  await fixture(async (root, records) => {
    await mkdir(join(root, 'nested'));
    await mkdir(join(root, 'node_modules'));
    await writeFile(
      join(root, 'a.test.ts'),
      childBody(
        'first',
        `
      globalThis.isolatedContractValue = 'first-only';
      await writeFile(join(process.env.TMPDIR, 'disposable'), 'task scratch');
    `,
      ),
    );
    await writeFile(
      join(root, 'nested', 'space name.spec.ts'),
      childBody(
        'second',
        `
      expect(globalThis.isolatedContractValue).toBeUndefined();
      const previous = JSON.parse((await Bun.file(process.env.ISOLATED_TEST_RECORDS).text()).split('\\n')[0]);
      expect(process.pid).not.toBe(previous.pid);
      expect(process.env.TMPDIR).not.toBe(previous.temporary);
      expect(await Bun.file(join(previous.temporary, 'disposable')).exists()).toBe(false);
    `,
      ),
    );
    await writeFile(
      join(root, 'node_modules', 'must-not-run.test.ts'),
      childBody('dependency', 'expect(false).toBe(true);'),
    );
    const result = await run(root, records);
    expect(result.exitCode).toBe(0);
    const rows = (await readFile(records, 'utf8'))
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row));
    expect(rows.map((row) => row.label)).toEqual(['first', 'second']);
    for (const row of rows) await expect(lstat(row.temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });
}, 20000);

test('a real failed child stays failed while subsequent files still run and scratch is removed', async () => {
  await fixture(async (root, records) => {
    await writeFile(join(root, 'a.test.ts'), childBody('failed', 'expect(false).toBe(true);'));
    await writeFile(join(root, 'b_test.ts'), childBody('after-failure'));
    const result = await run(root, records);
    expect(result.exitCode).toBe(1);
    const rows = (await readFile(records, 'utf8'))
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row));
    expect(rows.map((row) => row.label)).toEqual(['failed', 'after-failure']);
    expect(result.stderr).toContain('isolated child failed');
    for (const row of rows) await expect(lstat(row.temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  });
}, 20000);

test('an empty discovery fails instead of reporting a passed suite', async () => {
  await fixture(async (root, records) => {
    const result = await run(root, records);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('No Bun test files');
  });
}, 10000);

test('interruption stops owned descendants and removes the active file scratch', async () => {
  await fixture(async (root, records) => {
    const descriptor = join(root, 'descendant.json');
    await writeFile(
      join(root, 'a.test.ts'),
      childBody(
        'interrupted',
        `
      const descendant = Bun.spawn([process.execPath, '-e', 'setInterval(() => {}, 1000)'], { stdout: 'ignore', stderr: 'ignore' });
      await writeFile(process.env.ISOLATED_TEST_DESCENDANT, JSON.stringify({ pid: descendant.pid, temporary: process.env.TMPDIR }));
      await new Promise(() => {});
    `,
      ),
    );
    const child = Bun.spawn([process.execPath, helper, root], {
      env: { ...process.env, ISOLATED_TEST_RECORDS: records, ISOLATED_TEST_DESCENDANT: descriptor },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    try {
      for (let i = 0; i < 500 && !(await Bun.file(descriptor).exists()); i++) await Bun.sleep(10);
      expect(await Bun.file(descriptor).exists()).toBe(true);
      const owned = JSON.parse(await readFile(descriptor, 'utf8'));
      child.kill('SIGTERM');
      expect(await child.exited).toBe(143);
      await output;
      await expect(lstat(owned.temporary)).rejects.toMatchObject({ code: 'ENOENT' });
      let alive = true;
      for (let i = 0; i < 300 && alive; i++) {
        try {
          process.kill(owned.pid, 0);
        } catch {
          alive = false;
        }
        if (alive) await Bun.sleep(10);
      }
      expect(alive).toBe(false);
    } finally {
      child.kill('SIGTERM');
      await child.exited;
      await output;
    }
  });
}, 20000);

test('explicit selection executes the registered file and rejects missing or duplicate execution identifiers', async () => {
  await fixture(async (root, records) => {
    await writeFile(join(root, 'a.test.ts'), childBody('unselected'));
    await writeFile(join(root, 'b.spec.ts'), childBody('selected'));
    expect((await run(root, records, ['b.spec.ts'])).exitCode).toBe(0);
    expect(
      (await readFile(records, 'utf8'))
        .trim()
        .split('\n')
        .map((row) => JSON.parse(row).label),
    ).toEqual(['selected']);
    for (const files of [['missing.test.ts'], ['../outside.test.ts'], ['b.spec.ts', 'b.spec.ts']]) {
      const reply = await run(root, records, files);
      expect(reply.exitCode).toBe(1);
      expect(reply.stderr).toContain('discovered plugin inventory');
    }
  });
}, 20000);
