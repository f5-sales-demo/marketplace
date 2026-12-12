import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import { type ArtexCredentials, DEFAULT_ARTEX_URL } from '../client';
import { readStoredCredential, resolvePassword } from './credentials';
import type { HostDetection } from './engine';
import type { IntegrationReason, IntegrationState } from './status-types';

export const STAGE_NAMES = ['dependency', 'service', 'authentication', 'provider', 'recording-proxy'] as const;
export type StageName = (typeof STAGE_NAMES)[number];
export type StageState = 'ready' | 'failed' | 'pending' | 'skipped';

export interface ReadinessStage {
  name: StageName;
  state: StageState;
  detail: string;
}

export interface ProviderConfig {
  provider: string;
  model: string;
  baseUrl: string;
}

export interface ReadinessValue {
  url: string;
  proxy: string;
  version?: string;
  authentication?: 'token' | 'environment' | 'store' | 'none';
  provider?: ProviderConfig;
  /** Round-trip time of the harmless model request that proves the provider. */
  modelLatencyMs?: number;
}

export interface ReadinessReport {
  state: IntegrationState;
  reason?: IntegrationReason;
  stages: ReadinessStage[];
  value?: ReadinessValue;
}

export interface ReadinessClient {
  authStatus(): Promise<{ initialized?: boolean }>;
  health(): Promise<Record<string, unknown>>;
  llm(): Promise<Record<string, unknown>>;
  llmTest(config: { provider: string; model: string; base_url: string }): Promise<Record<string, unknown>>;
  login(): Promise<string>;
}

export interface ReadinessOptions {
  environment: Record<string, string | undefined>;
  home: string;
  createClient: (credentials: ArtexCredentials) => ReadinessClient;
  detect: () => Promise<HostDetection>;
  /** A functional recording-proxy check; defaults to a CONNECT through the proxy. */
  checkProxy?: (proxyUrl: string, target: string) => Promise<string>;
  /** Milliseconds to wait for the recording proxy. */
  proxyTimeoutMs?: number;
}

export const DEFAULT_PROXY_URL = 'http://127.0.0.1:8788';

export interface ResolvedEndpoints {
  url: string;
  proxy: string;
  source: 'environment' | 'store' | 'endpoints' | 'default';
}

/**
 * The endpoint the running service actually publishes: an explicit value wins, then
 * what setup recorded when it stored the credential or staged the service.
 */
export async function resolveEndpoints(
  home: string,
  environment: Record<string, string | undefined>,
): Promise<ResolvedEndpoints> {
  const stored = await readStoredCredential(home);
  let recorded: { api?: string; proxy?: string } = {};
  try {
    recorded = JSON.parse(await readFile(join(home, 'state', 'endpoints.json'), 'utf8')) as {
      api?: string;
      proxy?: string;
    };
  } catch {
    recorded = {};
  }
  const fromEnvironment = environment.ARTEX_URL?.trim();
  const url = fromEnvironment || stored?.url || recorded.api || DEFAULT_ARTEX_URL;
  return {
    url: url.replace(/\/+$/, ''),
    proxy: environment.ARTEX_PROXY?.trim() || stored?.proxy || recorded.proxy || DEFAULT_PROXY_URL,
    source: fromEnvironment ? 'environment' : stored?.url ? 'store' : recorded.api ? 'endpoints' : 'default',
  };
}

function firstFailure(stages: readonly ReadinessStage[]): ReadinessStage | undefined {
  return stages.find((stage) => stage.state === 'failed');
}

const REASON_BY_STAGE: Record<StageName, IntegrationReason> = {
  dependency: 'dependency_missing',
  service: 'network',
  authentication: 'not_authenticated',
  provider: 'invalid_response',
  'recording-proxy': 'network',
};

/** A single functional check through the recording proxy: CONNECT to the local API port. */
export function checkProxy(proxyUrl: string, target = '127.0.0.1:8787', timeoutMs = 4_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = new URL(proxyUrl);
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    const socket = connect({ host: url.hostname, port });
    let settled = false;
    const done = (error?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
    };
    socket.setTimeout(timeoutMs, () =>
      done(new Error(`recording proxy ${proxyUrl} did not answer within ${timeoutMs} ms`)),
    );
    socket.on('error', (error) => done(error));
    socket.on('connect', () => {
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    });
    socket.on('data', (chunk) => {
      const line = chunk.toString('latin1').split('\r\n')[0] ?? '';
      if (!/^HTTP\/1\.[01] 2\d\d/.test(line)) {
        done(new Error(`recording proxy answered ${line || 'nothing'}`));
        return;
      }
      settled = true;
      socket.destroy();
      resolve(line);
    });
    socket.on('close', () => {
      if (!settled) done(new Error(`recording proxy ${proxyUrl} closed the connection`));
    });
  });
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function lastSetupError(home: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(home, 'state', 'last-error.txt'), 'utf8');
    const line = text.trim().split('\n').filter(Boolean).pop();
    return line ? line.slice(0, 400) : undefined;
  } catch {
    return undefined;
  }
}

function providerFrom(record: Record<string, unknown>): ProviderConfig | undefined {
  const provider = asString(record.provider);
  const model = asString(record.model);
  const baseUrl = asString(record.base_url);
  if (!provider || !model || !baseUrl) return undefined;
  return { provider, model, baseUrl };
}

/**
 * Five independent readiness stages. `ready` means every stage passed: a configured key
 * alone is not readiness, and neither is a container that answers health.
 */
export async function probeReadiness(options: ReadinessOptions): Promise<ReadinessReport> {
  const stages: ReadinessStage[] = [];
  const host = await options.detect();
  const dependencyDetail = host.missing.length
    ? host.missing.join('; ')
    : [
        host.engineVersion ?? host.engine ?? 'no engine',
        host.composeVersion ? `Compose ${host.composeVersion}` : (host.compose?.join(' ') ?? 'no compose'),
      ]
        .filter(Boolean)
        .join(' · ');
  stages.push({ name: 'dependency', state: host.missing.length ? 'failed' : 'ready', detail: dependencyDetail });

  const stored = await resolvePassword(options.home, options.environment);
  const resolved = await resolveEndpoints(options.home, options.environment);
  const credentials: ArtexCredentials = {
    url: resolved.url,
    ...(options.environment.ARTEX_TOKEN ? { token: options.environment.ARTEX_TOKEN } : {}),
    ...(stored.password ? { password: stored.password } : {}),
  };
  const proxyUrl = resolved.proxy;
  const value: ReadinessValue = {
    url: credentials.url,
    proxy: proxyUrl,
    authentication: options.environment.ARTEX_TOKEN ? 'token' : stored.source,
  };

  const client = options.createClient(credentials);

  let serviceReady = false;
  try {
    const health = await client.health();
    if (health.ok !== true) throw new Error('health did not report ok');
    serviceReady = true;
    stages.push({ name: 'service', state: 'ready', detail: `${credentials.url} answered the health probe` });
  } catch (error) {
    stages.push({ name: 'service', state: 'failed', detail: (error as Error).message });
  }

  let authenticated = false;
  if (!serviceReady) {
    stages.push({ name: 'authentication', state: 'skipped', detail: 'service unreachable' });
  } else {
    try {
      const status = await client.authStatus();
      if (status.initialized !== true) {
        throw new Error('the ARTEX admin password is not initialised yet; run /plugin setup artex');
      }
      if (!credentials.token && !credentials.password) {
        throw new Error('no ARTEX credential: run /plugin setup artex once to store one');
      }
      await client.login();
      authenticated = true;
      const versioned = await client.health().catch(() => undefined);
      value.version = versioned ? asString(versioned.version) : undefined;
      stages.push({
        name: 'authentication',
        state: 'ready',
        detail: `${stored.source === 'store' ? 'stored credential' : (value.authentication ?? 'credential')} authenticated`,
      });
    } catch (error) {
      stages.push({ name: 'authentication', state: 'failed', detail: (error as Error).message });
    }
  }

  let configured: ProviderConfig | undefined;
  if (!authenticated) {
    stages.push({ name: 'provider', state: 'skipped', detail: 'authentication required' });
  } else {
    try {
      const record = await client.llm();
      configured = providerFrom(record);
      if (!configured) throw new Error('no LLM provider, model or base URL is configured');
      if (record.key_set !== true) throw new Error('the LLM provider has no API key');
      const started = Date.now();
      const result = await client.llmTest({
        provider: configured.provider,
        model: configured.model,
        base_url: configured.baseUrl,
      });
      if (result.ok !== true) {
        const detail = asString(result.error) ?? asString(result.reply) ?? 'the model request failed';
        throw new Error(detail);
      }
      value.provider = configured;
      value.modelLatencyMs = typeof result.latency_ms === 'number' ? result.latency_ms : Date.now() - started;
      stages.push({
        name: 'provider',
        state: 'ready',
        detail: `${configured.provider} / ${configured.model} answered a harmless request in ${value.modelLatencyMs} ms`,
      });
    } catch (error) {
      stages.push({ name: 'provider', state: 'failed', detail: (error as Error).message });
    }
  }

  if (!serviceReady) {
    stages.push({ name: 'recording-proxy', state: 'skipped', detail: 'service unreachable' });
  } else {
    try {
      const check =
        options.checkProxy ?? ((proxy: string, target: string) => checkProxy(proxy, target, options.proxyTimeoutMs));
      const line = await check(proxyUrl, `${new URL(credentials.url).host}`);
      stages.push({ name: 'recording-proxy', state: 'ready', detail: `${proxyUrl} forwarded a CONNECT (${line})` });
    } catch (error) {
      stages.push({ name: 'recording-proxy', state: 'failed', detail: (error as Error).message });
    }
  }

  const failure = firstFailure(stages);
  if (failure) {
    const hint = await lastSetupError(options.home);
    if (hint) failure.detail = `${failure.detail} — last setup error: ${hint}`;
    return { state: 'setup_required', reason: REASON_BY_STAGE[failure.name], stages, value };
  }
  if (stages.some((stage) => stage.state !== 'ready')) {
    return { state: 'degraded', reason: 'invalid_response', stages, value };
  }
  return { state: 'ready', stages, value };
}

/** One line per stage, for the status tool and the reviewed plan notes. */
export function renderStages(report: Pick<ReadinessReport, 'state' | 'reason' | 'stages'>): string[] {
  const marks: Record<StageState, string> = {
    ready: 'ready',
    failed: 'failed',
    pending: 'pending',
    skipped: 'skipped',
  };
  return [
    `Readiness: ${report.state}${report.reason ? ` (${report.reason})` : ''}`,
    ...report.stages.map((stage) => `  ${stage.name}: ${marks[stage.state]} — ${stage.detail}`),
  ];
}
