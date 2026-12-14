import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  artexHome,
  consumePendingModelKey,
  credentialPath,
  pendingModelKeyPath,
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

test('a tested interactive model key moves into xcsh storage and the handoff is erased', async () => {
  const home = scratch();
  mkdirSync(join(home, 'state'));
  const handoff = pendingModelKeyPath(home);
  writeFileSync(handoff, JSON.stringify({ key: 'fixture-key', createdAt: new Date().toISOString() }), { mode: 0o600 });
  const saved: string[] = [];
  let closed = false;
  expect(
    await consumePendingModelKey(home, async () => ({
      async set(provider, credential) {
        saved.push(provider, credential.type, credential.key);
      },
      close() {
        closed = true;
      },
    })),
  ).toBe(true);
  expect(saved).toEqual(['abliteration', 'api_key', 'fixture-key']);
  expect(closed).toBe(true);
  expect(existsSync(handoff)).toBe(false);
});

test('an expired or nonprivate model key handoff is erased without opening storage', async () => {
  const home = scratch();
  mkdirSync(join(home, 'state'));
  const handoff = pendingModelKeyPath(home);
  const open = async () => {
    throw new Error('storage must not open');
  };
  writeFileSync(handoff, JSON.stringify({ key: 'old', createdAt: '2020-01-01T00:00:00Z' }), { mode: 0o600 });
  await expect(consumePendingModelKey(home, open)).rejects.toThrow('expired');
  expect(existsSync(handoff)).toBe(false);
  writeFileSync(handoff, JSON.stringify({ key: 'public', createdAt: new Date().toISOString() }), { mode: 0o644 });
  await expect(consumePendingModelKey(home, open)).rejects.toThrow('private regular file');
  expect(existsSync(handoff)).toBe(false);
});
