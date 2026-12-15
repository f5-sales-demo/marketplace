import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstalledClient, resolveCampaignCredentials } from '../src/campaign-auth';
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

test('an installed operational client authenticates with setup storage without exported secrets', async () => {
  const home = mkdtempSync(join(tmpdir(), 'artex-installed-auth-'));
  try {
    await writeStoredCredential(home, {
      url: 'http://127.0.0.1:8787',
      proxy: 'http://127.0.0.1:8788',
      password: 'fixture-stored-password',
    });
    const calls: { path: string; authorization?: string; body?: string }[] = [];
    const client = await createInstalledClient(
      { ARTEX_HOME: home },
      {
        fetchImpl: async (input, init) => {
          const path = new URL(input).pathname;
          const headers = init?.headers as Record<string, string>;
          calls.push({
            path,
            authorization: headers?.authorization,
            body: typeof init?.body === 'string' ? init.body : undefined,
          });
          if (path === '/api/auth/login')
            return new Response(JSON.stringify({ token: 'fixture-session-token' }), { status: 200 });
          if (path === '/api/tools/custom/test')
            return new Response(JSON.stringify({ output: JSON.stringify({ status: 200, body: 'ok' }) }), {
              status: 200,
            });
          throw new Error('unexpected ARTEX route');
        },
      },
    );
    const observed = await client.testHttp({ method: 'GET', url: 'https://lab.example/health' });
    expect(observed.status).toBe(200);
    expect(calls.map((call) => call.path)).toEqual(['/api/auth/login', '/api/tools/custom/test']);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      username: 'ARTEX',
      password: 'fixture-stored-password',
    });
    expect(calls[1]?.authorization).toBe('Bearer fixture-session-token');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('an installed client without setup storage keeps the actionable authentication error', async () => {
  const home = mkdtempSync(join(tmpdir(), 'artex-installed-auth-'));
  try {
    const client = await createInstalledClient(
      { ARTEX_HOME: home },
      {
        fetchImpl: async () => {
          throw new Error('network should not be called');
        },
      },
    );
    await expect(client.testHttp({ method: 'GET', url: 'https://lab.example/health' })).rejects.toThrow(
      'ARTEX_PASSWORD is not set',
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
