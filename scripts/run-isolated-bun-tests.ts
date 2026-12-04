import { lstat, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const testName = /(?:[._](?:test|spec))\.(?:[cm]?[jt]s|[jt]sx)$/;

/** Preserve all source tests while avoiding shared worker globals and native handles. */
export async function discoverBunTestFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (directory: string) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && testName.test(entry.name)) files.push(path);
    }
  };
  await walk(root);
  return files.sort();
}

export async function runIsolatedBunTests(directory: string, requestedFiles: string[] = []): Promise<number> {
  const root = await realpath(resolve(directory));
  const inventory = await discoverBunTestFiles(root);
  if (!inventory.length) throw Error('No Bun test files discovered');
  const files = requestedFiles.length ? requestedFiles.map((file) => resolve(root, file)) : inventory;
  if (new Set(files).size !== files.length || files.some((file) => !inventory.includes(file)))
    throw Error('Requested Bun test files must be distinct files in the discovered plugin inventory');
  let failure = false;
  let interrupted: number | undefined;
  let active: ReturnType<typeof Bun.spawn> | undefined;
  const interrupt = (signal: 'SIGINT' | 'SIGTERM', code: number) => {
    interrupted ??= code;
    active?.kill(signal);
  };
  const onInt = () => interrupt('SIGINT', 130);
  const onTerm = () => interrupt('SIGTERM', 143);
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);
  try {
    for (const file of files) {
      if (interrupted !== undefined) break;
      const scratch = await mkdtemp(join(tmpdir(), 'xcsh-bun-test-'));
      const identity = await lstat(scratch);
      let outcome: { ok: true; exitCode: number } | { ok: false; error: unknown };
      try {
        if (!identity.isDirectory() || identity.uid !== process.getuid?.() || (identity.mode & 0o077) !== 0)
          throw Error('Created isolated Bun scratch ownership differs');
        await writeFile(
          join(scratch, '_artifact-lifecycle.json'),
          JSON.stringify({
            owner: 'xcsh isolated plugin test runner',
            pid: process.pid,
            purpose: 'Scratch for one source test file',
            releaseCondition: 'Delete after the child exits, including failure or interruption',
          }),
          { flag: 'wx', mode: 0o600 },
        );
        if (interrupted === undefined) {
          console.log(`==> isolated Bun file: ${file.slice(root.length + 1)}`);
          active = Bun.spawn([process.execPath, 'test', '--no-orphans', file], {
            cwd: root,
            env: { ...process.env, TMPDIR: scratch },
            stdin: 'ignore',
            stdout: 'inherit',
            stderr: 'inherit',
          });
          // Bun keeps each test's declared deadline. Every file gets a fresh process;
          // --no-orphans also retires descendants when that process exits.
          outcome = { ok: true, exitCode: await active.exited };
        } else outcome = { ok: true, exitCode: interrupted };
      } catch (error) {
        outcome = { ok: false, error };
      }
      active = undefined;
      try {
        const current = await lstat(scratch);
        if (
          !current.isDirectory() ||
          current.isSymbolicLink() ||
          current.dev !== identity.dev ||
          current.ino !== identity.ino ||
          current.uid !== identity.uid ||
          current.uid !== process.getuid?.() ||
          (current.mode & 0o077) !== 0 ||
          (await realpath(scratch)) !== scratch
        )
          throw Error('Isolated Bun scratch custody changed; cleanup refused');
        await rm(scratch, { recursive: true });
      } catch (error) {
        if (!outcome.ok)
          throw new AggregateError([outcome.error, error], 'Isolated Bun test and scratch cleanup failed');
        throw error;
      }
      if (!outcome.ok) throw outcome.error;
      if (outcome.exitCode !== 0) failure = true;
    }
    return interrupted ?? (failure ? 1 : 0);
  } finally {
    process.off('SIGINT', onInt);
    process.off('SIGTERM', onTerm);
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length < 3) throw Error('Usage: run-isolated-bun-tests.ts <plugin-directory> [test-file ...]');
    process.exitCode = await runIsolatedBunTests(process.argv[2], process.argv.slice(3));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Isolated Bun test execution failed');
    process.exitCode = 1;
  }
}
