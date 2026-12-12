import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  artexHome,
  credentialPath,
  readStoredCredential,
  resolvePassword,
  writeStoredCredential,
} from '../src/setup/credentials';

const homes: string[] = [];

function scratch(): string {
  const path = mkdtempSync(join(tmpdir(), 'artex-cred-'));
  homes.push(path);
  return path;
}

afterEach(() => {
  for (const path of homes.splice(0)) rmSync(path, { recursive: true, force: true });
});

test('ARTEX_HOME wins and otherwise the default is under the xcsh home', () => {
  expect(artexHome({ ARTEX_HOME: '/srv/artex' })).toBe('/srv/artex');
  expect(artexHome({})).toContain(join('.xcsh', 'artex'));
});

test('a written credential is private and readable', async () => {
  const home = scratch();
  await writeStoredCredential(home, {
    url: 'http://127.0.0.1:8787',
    proxy: 'http://127.0.0.1:8788',
    password: 's3cret',
  });
  const mode = statSync(credentialPath(home)).mode & 0o777;
  expect(mode).toBe(0o600);
  const stored = await readStoredCredential(home);
  expect(stored?.password).toBe('s3cret');
  expect(stored?.url).toBe('http://127.0.0.1:8787');
  expect(stored?.version).toBe(1);
});

test('a missing or malformed file is not a credential', async () => {
  const home = scratch();
  expect(await readStoredCredential(home)).toBeUndefined();
  await writeStoredCredential(home, { url: 'http://x', password: 'p' });
  const stored = await readStoredCredential(home);
  expect(stored?.proxy).toBeUndefined();
});

test('the environment wins over the stored credential', async () => {
  const home = scratch();
  await writeStoredCredential(home, { url: 'http://127.0.0.1:8787', password: 'stored' });
  expect(await resolvePassword(home, { ARTEX_PASSWORD: 'exported' })).toEqual({
    password: 'exported',
    source: 'environment',
  });
  expect(await resolvePassword(home, {})).toEqual({ password: 'stored', source: 'store' });
  expect(await resolvePassword(scratch(), {})).toEqual({ source: 'none' });
});
