import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeStoredCredential } from '../src/setup/credentials';
import type { HostDetection } from '../src/setup/engine';
import { probeReadiness, type ReadinessClient, renderStages, resolveEndpoints } from '../src/setup/readiness';

const homes: string[] = [];

function home(): string {
  const path = mkdtempSync(join(tmpdir(), 'artex-home-'));
  homes.push(path);
  return path;
}

afterEach(() => {
  for (const path of homes.splice(0)) rmSync(path, { recursive: true, force: true });
});

const readyHost: HostDetection = {
  engine: 'podman',
  compose: ['podman', 'compose'],
  engineVersion: 'podman version 4.9.3',
  composeVersion: 'Docker Compose version v2.3.3',
  rootless: true,
  missing: [],
  notes: [],
  composeInstallable: false,
  tools: { curl: true, python3: true, bash: true, tar: true, sha256sum: true },
};

interface ClientOptions {
  initialized?: boolean;
  healthOk?: boolean;
  llm?: Record<string, unknown> | Error;
  test?: Record<string, unknown>;
  login?: Error;
}

function client(options: ClientOptions = {}): ReadinessClient {
  return {
    async health() {
      if (options.healthOk === false) throw new Error('connect ECONNREFUSED');
      return { ok: true, version: 'dev' };
    },
    async authStatus() {
      return { initialized: options.initialized ?? true };
    },
    async login() {
      if (options.login) throw options.login;
      return 'token';
    },
    async llm() {
      if (options.llm instanceof Error) throw options.llm;
      return (
        options.llm ?? { configured: true, key_set: true, provider: 'openai', model: 'm', base_url: 'https://x/v1' }
      );
    },
    async llmTest() {
      return options.test ?? { ok: true, latency_ms: 900, reply: 'OK' };
    },
  };
}

const proxyOk = async () => 'HTTP/1.1 200 Connection Established';

test('ready needs all five stages, including the harmless model request', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client(),
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  expect(report.state).toBe('ready');
  expect(report.stages.map((stage) => stage.name)).toEqual([
    'dependency',
    'service',
    'authentication',
    'provider',
    'recording-proxy',
  ]);
  expect(report.stages.every((stage) => stage.state === 'ready')).toBe(true);
  expect(report.value?.modelLatencyMs).toBe(900);
});

test('a configured key without a working model request is not ready', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client({ test: { ok: false, error: 'model unavailable' } }),
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  expect(report.state).toBe('setup_required');
  expect(report.reason).toBe('invalid_response');
  const provider = report.stages.find((stage) => stage.name === 'provider');
  expect(provider?.state).toBe('failed');
  expect(provider?.detail).toContain('model unavailable');
});

test('missing dependencies fail the dependency stage alone', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client(),
    detect: async () => ({ ...readyHost, missing: ['no Compose provider'] }),
    checkProxy: proxyOk,
  });
  expect(report.state).toBe('setup_required');
  expect(report.reason).toBe('dependency_missing');
  expect(report.stages[0]?.detail).toContain('no Compose provider');
});

test('an uninitialised password is an authentication failure, not a service failure', async () => {
  const report = await probeReadiness({
    environment: {},
    home: home(),
    createClient: () => client({ initialized: false }),
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  expect(report.reason).toBe('not_authenticated');
  expect(report.stages.find((stage) => stage.name === 'authentication')?.detail).toContain('not initialised');
});

test('a stored credential authenticates with no exported variable', async () => {
  const directory = home();
  await writeStoredCredential(directory, { url: 'http://127.0.0.1:8787', password: 'stored-secret' });
  let seen: string | undefined;
  const report = await probeReadiness({
    environment: {},
    home: directory,
    createClient: (credentials) => {
      seen = credentials.password;
      return client();
    },
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  expect(seen).toBe('stored-secret');
  expect(report.state).toBe('ready');
  expect(report.value?.authentication).toBe('store');
});

test('a failed proxy check keeps the service from reporting ready', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client(),
    detect: async () => readyHost,
    checkProxy: async () => {
      throw new Error('recording proxy answered nothing');
    },
  });
  expect(report.state).toBe('setup_required');
  expect(report.reason).toBe('network');
  expect(report.stages.find((stage) => stage.name === 'recording-proxy')?.state).toBe('failed');
});

test('an unreachable service skips dependent stages instead of inventing results', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client({ healthOk: false }),
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  expect(report.reason).toBe('network');
  expect(report.stages.filter((stage) => stage.state === 'skipped').map((stage) => stage.name)).toEqual([
    'authentication',
    'provider',
    'recording-proxy',
  ]);
});

test('the rendered stages name each state', async () => {
  const report = await probeReadiness({
    environment: { ARTEX_PASSWORD: 'secret' },
    home: home(),
    createClient: () => client(),
    detect: async () => readyHost,
    checkProxy: proxyOk,
  });
  const rendered = renderStages(report).join('\n');
  expect(rendered).toContain('Readiness: ready');
  expect(rendered).toContain('dependency: ready');
  expect(rendered).toContain('recording-proxy: ready');
});

test('the recorded endpoint is used when no variable is exported', async () => {
  const directory = home();
  await writeStoredCredential(directory, {
    url: 'http://127.0.0.1:9797',
    proxy: 'http://127.0.0.1:9798',
    password: 'p',
  });
  const resolved = await resolveEndpoints(directory, {});
  expect(resolved).toEqual({ url: 'http://127.0.0.1:9797', proxy: 'http://127.0.0.1:9798', source: 'store' });
  const overridden = await resolveEndpoints(directory, { ARTEX_URL: 'http://127.0.0.1:1234/' });
  expect(overridden.url).toBe('http://127.0.0.1:1234');
  expect(overridden.source).toBe('environment');
});

test('a staged service endpoint is read from its state file', async () => {
  const directory = home();
  mkdirSync(join(directory, 'state'), { recursive: true });
  writeFileSync(
    join(directory, 'state', 'endpoints.json'),
    JSON.stringify({ api: 'http://127.0.0.1:8787', proxy: 'http://127.0.0.1:8788' }),
  );
  const resolved = await resolveEndpoints(directory, {});
  expect(resolved).toEqual({ url: 'http://127.0.0.1:8787', proxy: 'http://127.0.0.1:8788', source: 'endpoints' });
});
