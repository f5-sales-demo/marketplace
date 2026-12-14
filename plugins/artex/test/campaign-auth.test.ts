import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCampaignCredentials } from '../src/campaign-auth';
import { writeStoredCredential } from '../src/setup/credentials';

test('campaign uses the installed ARTEX credential and endpoint without exported variables', async () => {
  const home = mkdtempSync(join(tmpdir(), 'artex-campaign-auth-'));
  try {
    await writeStoredCredential(home, {
      url: 'http://127.0.0.1:8787',
      proxy: 'http://127.0.0.1:8788',
      password: 'fixture-stored-password',
    });
    const resolved = await resolveCampaignCredentials({ ARTEX_HOME: home });
    expect(resolved).toMatchObject({ url: 'http://127.0.0.1:8787', password: 'fixture-stored-password' });
    expect(resolved.token).toBeUndefined();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('explicit ARTEX environment values take precedence over the stored credential', async () => {
  const home = mkdtempSync(join(tmpdir(), 'artex-campaign-auth-'));
  try {
    await writeStoredCredential(home, { url: 'http://127.0.0.1:8787', password: 'fixture-stored-password' });
    const resolved = await resolveCampaignCredentials({
      ARTEX_HOME: home,
      ARTEX_URL: 'http://127.0.0.1:9999/',
      ARTEX_PASSWORD: 'fixture-explicit-password',
      ARTEX_TOKEN: 'fixture-explicit-token',
    });
    expect(resolved).toEqual({
      url: 'http://127.0.0.1:9999',
      password: 'fixture-explicit-password',
      token: 'fixture-explicit-token',
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('missing setup credential remains an actionable authentication failure', async () => {
  const home = mkdtempSync(join(tmpdir(), 'artex-campaign-auth-'));
  try {
    const resolved = await resolveCampaignCredentials({ ARTEX_HOME: home });
    expect(resolved.password).toBeUndefined();
    expect(resolved.url).toBe('http://127.0.0.1:8787');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
