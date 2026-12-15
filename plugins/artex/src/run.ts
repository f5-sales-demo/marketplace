import {
  API_INTEGER_PATH_PROBE_ID,
  CATALOG_VERSION,
  type ExpectedVerdict,
  type PayloadSpec,
  type SuiteKey,
} from './catalog/v3';
import type { ArtexClient, FetchLike, TrafficExchange } from './client';
import type { Environment } from './env';
import { type Attribution, attributeLayer } from './layers';
import { makeRunId } from './runs';
import {
  type ApiProbe,
  type ApiProbeEvidence,
  collectTelemetry,
  type TelemetryResult,
  telemetryWindow,
} from './telemetry';
import {
  type Baseline,
  type ClassifiedRow,
  classify,
  matchesExpectation,
  type Sample,
  type SuiteVerdict,
  suiteVerdict,
  type Verdict,
} from './verify';

export interface TargetInfo {
  /** Scheme, host, and port with no trailing slash. */
  origin: string;
  /** Host (and port) used for traffic and log filters. */
  host: string;
}

/**
 * Accept a full URL or a bare host. A bare host defaults to HTTPS; only HTTP
 * and HTTPS are valid because the verification traffic is web traffic.
 */
export function parseTarget(target: string): TargetInfo {
  const trimmed = target.trim();
  if (!trimmed) throw new Error('target is required');
  const withScheme = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`target "${target}" is not a valid URL or host`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`target "${target}" must use http or https, not ${url.protocol.replace(':', '')}`);
  }
  if (!url.hostname) throw new Error(`target "${target}" has no host`);
  return { origin: url.origin, host: url.host };
}

export function payloadUrl(origin: string, payload: PayloadSpec): string {
  const path = payload.path.startsWith('/') ? payload.path : `/${payload.path}`;
  return `${origin}${path}${payload.query ? `?${payload.query}` : ''}`;
}

export interface PayloadRun {
  payload: PayloadSpec;
  url: string;
  verdict: Verdict;
  expected: ExpectedVerdict;
  matched: boolean;
  samples: Sample[];
  statuses: number[];
  bytes: number;
  /** Recorded exchange per sample, when the exchange could be matched. */
  exchangeIds: string[];
  exchangeId?: string;
  note?: string;
}

export interface TrafficBinding {
  available: boolean;
  reason?: string;
  bound: number;
  recorded: number;
}

export interface RunResult {
  /** Identity of this run; the handle results are read by. */
  runId: string;
  catalogVersion: string;
  target: string;
  host: string;
  suites: readonly SuiteKey[];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  baseline: Baseline;
  rows: PayloadRun[];
  requestCount: number;
  telemetry?: TelemetryResult;
  /** A safe captured request tied to its own XC OpenAPI violation record. */
  apiEnforcementEvidence?: ApiProbeEvidence;
  /** Layer the telemetry named for this run's blocks, when one was named. */
  attribution?: Attribution;
  /** One verdict per suite, with the layer that acted and why. */
  suiteVerdicts: SuiteVerdict[];
  traffic: TrafficBinding;
  namespace?: string;
  vhName?: string;
  artexUrl: string;
}

export interface RunOptions {
  client: ArtexClient;
  environment: Environment;
  target: string;
  payloads: readonly PayloadSpec[];
  suites: readonly SuiteKey[];
  namespace?: string;
  /** Virtual-host object name, when known; pushes the log filter into the API. */
  vhName?: string;
  xcTelemetry: boolean;
  fetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  telemetryTimeoutMs?: number;
  /** Fixed run identity; generated when omitted. */
  runId?: string;
}

const defaultSleep = (ms: number): Promise<void> => (ms > 0 ? Bun.sleep(ms) : Promise.resolve());
const defaultNow = (): Date => new Date();

function normalizeExchangeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.host}${url.pathname}${url.search}`;
  } catch {
    return raw.replace(/^https?:\/\//, '');
  }
}

function bindTraffic(exchanges: readonly TrafficExchange[], rows: readonly PayloadRun[], host: string): number {
  const remaining = exchanges
    .filter((exchange) => exchange.host === host)
    .map((exchange) => ({ id: exchange.id, key: normalizeExchangeUrl(exchange.url) }));
  let bound = 0;
  for (const row of rows) {
    const key = normalizeExchangeUrl(row.url);
    for (const sample of row.samples) {
      if (sample.failed) continue;
      const index = remaining.findIndex((exchange) => exchange.key === key);
      if (index < 0) break;
      const [match] = remaining.splice(index, 1);
      if (!match) continue;
      row.exchangeIds.push(match.id);
      row.exchangeId ??= match.id;
      bound += 1;
    }
  }
  return bound;
}

export async function runVerification(options: RunOptions): Promise<RunResult> {
  const now = options.now ?? defaultNow;
  const sleep = options.sleep ?? defaultSleep;
  const client = options.client;
  const { origin, host } = parseTarget(options.target);
  const started = now();
  const runId = options.runId ?? makeRunId(started.getTime());

  const baselineObservation = await client.testHttp({ method: 'GET', url: `${origin}/`, timeout_ms: 20_000 });
  const baseline: Baseline = {
    status: baselineObservation.status,
    bytes: Buffer.byteLength(baselineObservation.body, 'utf8'),
    body: baselineObservation.body,
  };

  const rows: PayloadRun[] = [];
  for (const payload of options.payloads) {
    const url = payloadUrl(origin, payload);
    const count = payload.repeat?.count ?? 1;
    const intervalMs = payload.repeat?.intervalMs ?? 0;
    const samples: Sample[] = [];
    for (let index = 0; index < count; index += 1) {
      const requestStarted = Date.now();
      const observation = await client.testHttp({
        method: payload.method,
        url,
        ...(payload.headers ? { headers: payload.headers } : {}),
        ...(payload.body === undefined ? {} : { body: payload.body }),
        timeout_ms: 20_000,
      });
      samples.push({
        status: observation.status,
        body: observation.body,
        bytes: Buffer.byteLength(observation.body, 'utf8'),
        failed: observation.failed,
        ...(observation.error ? { error: observation.error } : {}),
      });
      // Hold the catalog rate instead of adding latency on top of the interval.
      if (index < count - 1 && intervalMs > 0) await sleep(Math.max(0, intervalMs - (Date.now() - requestStarted)));
    }
    const verdict = classify(payload, samples, baseline);
    const last = samples[samples.length - 1];
    const statuses = [...new Set(samples.map((sample) => sample.status).filter((s): s is number => s !== undefined))];
    rows.push({
      payload,
      url,
      verdict,
      expected: payload.expected,
      matched: matchesExpectation(payload.expected, verdict),
      samples,
      statuses,
      bytes: last?.bytes ?? 0,
      exchangeIds: [],
      ...(payload.note ? { note: payload.note } : {}),
    });
  }

  let traffic: TrafficBinding = { available: false, reason: 'traffic capture not queried', bound: 0, recorded: 0 };
  let capturedExchanges: TrafficExchange[] = [];
  try {
    const page = await client.traffic(host, 500);
    if (!page.enabled) {
      traffic = { available: false, reason: 'traffic capture is disabled in ARTEX', bound: 0, recorded: page.count };
    } else {
      const exchanges = Array.isArray(page.exchanges) ? page.exchanges : [];
      capturedExchanges = exchanges;
      traffic = {
        available: true,
        bound: bindTraffic(exchanges, rows, host),
        recorded: page.count,
      };
    }
  } catch (error) {
    traffic = {
      available: false,
      reason: `traffic query failed: ${(error as Error).message}`,
      bound: 0,
      recorded: 0,
    };
  }

  const finished = now();
  const result: RunResult = {
    runId,
    catalogVersion: CATALOG_VERSION,
    target: options.target,
    host,
    suites: options.suites,
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationMs: Math.max(0, finished.getTime() - started.getTime()),
    baseline,
    rows,
    requestCount: rows.reduce((total, row) => total + row.samples.length, 0),
    suiteVerdicts: [],
    traffic,
    ...(options.namespace ? { namespace: options.namespace } : {}),
    ...(options.vhName ? { vhName: options.vhName } : {}),
    artexUrl: client.baseUrl,
  };

  const probeRow = rows.find((row) => row.payload.id === API_INTEGER_PATH_PROBE_ID);
  let apiProbe: ApiProbe | undefined;
  if (traffic.available && probeRow?.verdict === 'blocked' && probeRow.samples[0]?.status === 403) {
    const matches = capturedExchanges.filter((exchange) => {
      const exchangeMs = Date.parse(exchange.ts);
      return (
        exchange.host === host &&
        exchange.method === 'GET' &&
        exchange.status === 403 &&
        normalizeExchangeUrl(exchange.url) === normalizeExchangeUrl(probeRow.url) &&
        Number.isFinite(exchangeMs) &&
        exchangeMs >= started.getTime() - 2_000 &&
        exchangeMs <= finished.getTime() + 2_000
      );
    });
    if (matches.length === 1 && matches[0])
      apiProbe = { path: probeRow.payload.path, method: 'GET', exchangeAt: matches[0].ts };
  }

  if (options.xcTelemetry) {
    const telemetryOptions = {
      environment: options.environment,
      host,
      window: telemetryWindow(started, finished),
      ...(options.namespace ? { namespace: options.namespace } : {}),
      ...(options.vhName ? { vhName: options.vhName } : {}),
      ...(apiProbe ? { apiProbe } : {}),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.telemetryTimeoutMs === undefined ? {} : { timeoutMs: options.telemetryTimeoutMs }),
    };
    result.telemetry = await collectTelemetry({
      ...telemetryOptions,
      suspicious: options.suites.includes('malicious_user'),
      events: true,
    });
    if (apiProbe && result.telemetry.available && !result.telemetry.incomplete && !result.telemetry.apiProbeLogSeen) {
      for (let attempt = 0; attempt < 24; attempt += 1) {
        await sleep(5_000);
        const refreshed = await collectTelemetry(telemetryOptions);
        if (!refreshed.available || refreshed.incomplete) break;
        if (refreshed.apiProbeEvidence) result.telemetry.apiProbeEvidence = refreshed.apiProbeEvidence;
        if (refreshed.apiProbeLogSeen) break;
      }
    }
    if (result.telemetry.apiProbeEvidence) result.apiEnforcementEvidence = result.telemetry.apiProbeEvidence;
    result.attribution = attributeLayer({
      reasons: result.telemetry.reasons,
      events: result.telemetry.events?.types ?? {},
    });
  }

  result.suiteVerdicts = options.suites.map((suite) => {
    const classified: ClassifiedRow[] = rows
      .filter((row) => row.payload.suite === suite)
      .map((row) => ({ payload: row.payload, verdict: row.verdict, expected: row.expected, matched: row.matched }));
    return suiteVerdict(suite, classified, result.attribution);
  });

  return result;
}
