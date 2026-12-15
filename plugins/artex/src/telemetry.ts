import type { FetchLike } from './client';
import type { Environment } from './env';

/**
 * XC log-query window. Both bounds are RFC 3339 timestamps, which the
 * access-log and suspicious-user-log APIs accept directly.
 */
export interface TelemetryWindow {
  start: string;
  end: string;
}

export interface LogRequest {
  start_time: string;
  end_time: string;
  /** Matcher string; sent only when the caller knows the virtual-host name. */
  query?: string;
  limit: number;
  sort: 'DESCENDING';
}

export const TELEMETRY_LIMIT = 500;

/**
 * The access-log API rejects a range shorter than ten seconds
 * ("The selected date/time range is shorter than minimum supported 10 seconds"),
 * so a short verification run is widened to that floor.
 */
export const MIN_TELEMETRY_WINDOW_MS = 10_000;

/**
 * Access logs arrive after the request. Measured on the demo tenant, a ten
 * second window ending at the run showed nothing, while the same window ending
 * a minute later held the records. The end is padded so the printed window can
 * be re-read once delivery catches up.
 */
export const LOG_DELIVERY_MARGIN_MS = 120_000;

/** Run window, widened to the API's floor and padded for log delivery. */
export function telemetryWindow(start: Date, end: Date): TelemetryWindow {
  const earliestEnd = new Date(start.getTime() + MIN_TELEMETRY_WINDOW_MS);
  const settled = new Date(
    (end.getTime() > earliestEnd.getTime() ? end : earliestEnd).getTime() + LOG_DELIVERY_MARGIN_MS,
  );
  return { start: start.toISOString(), end: settled.toISOString() };
}

/** `{vh_name="lb-name"}` — the documented matcher syntax for a virtual host. */
export function virtualHostQuery(vhName: string): string {
  return `{vh_name="${vhName}"}`;
}

/**
 * A log query for the window. `vh_name` in this API is the load balancer's
 * object name (`ves-io-http-loadbalancer-<name>`), not the served domain, so
 * the matcher is sent only when the caller supplies it; otherwise the records
 * are filtered by domain after they are read.
 */
export function buildLogRequest(window: TelemetryWindow, limit = TELEMETRY_LIMIT, vhName?: string): LogRequest {
  return {
    start_time: window.start,
    end_time: window.end,
    ...(vhName ? { query: virtualHostQuery(vhName) } : {}),
    limit,
    sort: 'DESCENDING',
  };
}

const CODE_KEYS = ['rsp_code', 'response_code'] as const;
const REASON_KEYS = ['rsp_code_details', 'response_code_details'] as const;
const HOST_KEYS = ['domain', 'authority', 'original_authority'] as const;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed.startsWith('{')) return undefined;
    try {
      return asRecord(JSON.parse(trimmed));
    } catch {
      return undefined;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function readString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

/**
 * Response code from one access-log record. The documented `rsp_code` field is
 * read at the top level, then once below it in sorted key order so the search
 * stays deterministic.
 */
export function extractResponseCode(log: unknown): string | undefined {
  const record = asRecord(log);
  if (!record) return undefined;
  const direct = readString(record, CODE_KEYS);
  if (direct) return direct;
  for (const key of Object.keys(record).sort()) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    const code = readString(nested, CODE_KEYS);
    if (code) return code;
  }
  return undefined;
}

/** Why the platform chose that code, for example `blocked_by_waf`. */
export function extractResponseReason(log: unknown): string | undefined {
  const record = asRecord(log);
  if (!record) return undefined;
  const direct = readString(record, REASON_KEYS);
  if (direct) return direct;
  for (const key of Object.keys(record).sort()) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    const reason = readString(nested, REASON_KEYS);
    if (reason) return reason;
  }
  return undefined;
}

function stripPort(host: string): string {
  return host.replace(/:\d+$/, '').toLowerCase();
}

/** True when the record was served for the verified host. */
export function recordMatchesHost(log: unknown, host: string): boolean {
  const record = asRecord(log);
  if (!record) return false;
  const expected = stripPort(host);
  for (const key of HOST_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && stripPort(value) === expected) return true;
  }
  // Fallback for records without a domain: the virtual-host object name ends
  // with the load balancer's name, which is the host's first label.
  const vh = record.vh_name;
  const label = expected.split('.')[0] ?? expected;
  return typeof vh === 'string' && vh.toLowerCase().endsWith(`-${label}`);
}

export function responseCodeHistogram(logs: readonly unknown[]): Record<string, number> {
  const histogram: Record<string, number> = {};
  for (const log of logs) {
    const code = extractResponseCode(log);
    if (code === undefined) continue;
    histogram[code] = (histogram[code] ?? 0) + 1;
  }
  return histogram;
}

export function responseReasonHistogram(logs: readonly unknown[]): Record<string, number> {
  const histogram: Record<string, number> = {};
  for (const log of logs) {
    const reason = extractResponseReason(log);
    if (reason === undefined) continue;
    histogram[reason] = (histogram[reason] ?? 0) + 1;
  }
  return histogram;
}

export function undecodedCount(logs: readonly unknown[]): number {
  return logs.filter((log) => extractResponseCode(log) === undefined).length;
}

const EVENT_TYPE_KEYS = ['sec_event_type', 'event_type', 'type', 'attack_type'] as const;

/** Security-event type from one event record. */
export function extractEventType(event: unknown): string | undefined {
  const record = asRecord(event);
  if (!record) return undefined;
  return readString(record, EVENT_TYPE_KEYS);
}

export function eventTypeHistogram(events: readonly unknown[]): Record<string, number> {
  const histogram: Record<string, number> = {};
  for (const event of events) {
    const type = extractEventType(event);
    if (type === undefined) continue;
    histogram[type] = (histogram[type] ?? 0) + 1;
  }
  return histogram;
}

export interface SuspiciousUserSummary {
  available: boolean;
  sampled: number;
  totalHits?: string;
  reason?: string;
}

/** Security events in the run window, by type (`waf_sec_event`, `bot_defense_sec_event`, ...). */
export interface SecurityEventsSummary {
  available: boolean;
  reason?: string;
  totalHits?: string;
  scanned: number;
  types: Record<string, number>;
}

export interface ApiProbe {
  path: string;
  method: 'GET';
  /** Timestamp from the recorded ARTEX exchange, not the caller clock. */
  exchangeAt: string;
}

export interface ApiProbeEvidence extends ApiProbe {
  xcRequestId: string;
  xcObservedAt: string;
  responseCode: '403';
  responseDetail: 'oas_error';
  requestStatus: 'OpenAPIViolation';
}

function matchingApiProbeLogs(logs: readonly unknown[], host: string, probe: ApiProbe): Record<string, unknown>[] {
  const exchangeMs = Date.parse(probe.exchangeAt);
  if (!Number.isFinite(exchangeMs)) return [];
  return logs.map(asRecord).filter((row): row is Record<string, unknown> => {
    if (!row || !recordMatchesHost(row, host) || row.req_path !== probe.path || row.method !== probe.method)
      return false;
    const observedAt = readString(row, ['@timestamp', 'time']);
    const observedMs = observedAt ? Date.parse(observedAt) : NaN;
    return Number.isFinite(observedMs) && Math.abs(observedMs - exchangeMs) <= 10_000;
  });
}

/** Bind one captured probe to one host/path/method/time-matched XC access record. */
export function correlateApiProbe(
  logs: readonly unknown[],
  host: string,
  probe: ApiProbe,
): ApiProbeEvidence | undefined {
  const candidates = matchingApiProbeLogs(logs, host, probe);
  if (candidates.length !== 1) return undefined;
  const row = candidates[0];
  if (
    !row ||
    extractResponseCode(row) !== '403' ||
    extractResponseReason(row) !== 'oas_error' ||
    readString(row, ['oas_req_status']) !== 'OpenAPIViolation'
  )
    return undefined;
  const xcRequestId = readString(row, ['req_id']);
  const xcObservedAt = readString(row, ['@timestamp', 'time']);
  if (!xcRequestId || !xcObservedAt) return undefined;
  return {
    ...probe,
    xcRequestId,
    xcObservedAt,
    responseCode: '403',
    responseDetail: 'oas_error',
    requestStatus: 'OpenAPIViolation',
  };
}

export interface TelemetryResult {
  available: boolean;
  reason?: string;
  namespace?: string;
  window: TelemetryWindow;
  /** Total hits the API reported for the window, before any host filter. */
  totalHits?: string;
  /** Records returned by the API. */
  scanned: number;
  /** Records that belong to the verified host. */
  sampled: number;
  codes: Record<string, number>;
  reasons: Record<string, number>;
  undecoded: number;
  /** The window could not be split further while the API still truncated it. */
  incomplete?: boolean;
  suspicious?: SuspiciousUserSummary;
  /** Second attribution signal, used when a response detail names no layer. */
  events?: SecurityEventsSummary;
  apiProbeEvidence?: ApiProbeEvidence;
  /** A matching log arrived, even if it attributes the response to another layer. */
  apiProbeLogSeen?: boolean;
}

export interface TelemetryOptions {
  environment: Environment;
  host: string;
  window: TelemetryWindow;
  namespace?: string;
  /** Virtual-host object name, when it is known; pushes the filter into the API. */
  vhName?: string;
  /** Also read suspicious-user logs; used by the malicious-user suite. */
  suspicious?: boolean;
  /** Also read security events; used to attribute a block to a layer. */
  events?: boolean;
  apiProbe?: ApiProbe;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

function apiFailure(status: number, statusText: string, body: string): string {
  try {
    const value = JSON.parse(body) as Record<string, unknown>;
    const message = value.message ?? value.error;
    if (typeof message === 'string' && message) return `HTTP ${status}: ${message}`;
  } catch {
    // Plain-text body.
  }
  return `HTTP ${status} ${statusText}`.trim();
}

export async function collectTelemetry(options: TelemetryOptions): Promise<TelemetryResult> {
  const { environment, host, window } = options;
  const apiUrl = environment.XCSH_API_URL?.trim().replace(/\/+$/, '');
  const token = environment.XCSH_API_TOKEN?.trim();
  const namespace = (options.namespace ?? environment.XCSH_NAMESPACE)?.trim();
  const base: TelemetryResult = {
    available: false,
    window,
    scanned: 0,
    sampled: 0,
    codes: {},
    reasons: {},
    undecoded: 0,
    namespace,
  };
  if (!apiUrl) return { ...base, reason: 'XCSH_API_URL is not configured' };
  if (!token) return { ...base, reason: 'XCSH_API_TOKEN is not configured' };
  if (!namespace) return { ...base, reason: 'XCSH_NAMESPACE is not configured' };

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const endpoint = `${apiUrl}/api/data/namespaces/${encodeURIComponent(namespace)}`;

  const query = async (path: string, body: LogRequest): Promise<Record<string, unknown>> => {
    const response = await fetchImpl(`${endpoint}/${path}`, {
      method: 'POST',
      headers: { authorization: `APIToken ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(apiFailure(response.status, response.statusText, text));
    return JSON.parse(text || '{}') as Record<string, unknown>;
  };

  // XC's log endpoint has no documented offset cursor. Split saturated windows
  // until each page fits. Preserve a flag if the ten-second API floor prevents
  // an exact read, rather than presenting the first 500 rows as complete.
  const queryAll = async (
    path: string,
    field: 'logs' | 'events',
  ): Promise<{ rows: unknown[]; incomplete: boolean; totalHits?: string }> => {
    const seen = new Set<string>();
    const rows: unknown[] = [];
    let incomplete = false;
    let totalHits: string | undefined;
    const visit = async (start: number, end: number, depth: number): Promise<void> => {
      const slice = { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
      const result = await query(path, buildLogRequest(slice, TELEMETRY_LIMIT, options.vhName));
      const page = Array.isArray(result[field]) ? (result[field] as unknown[]) : [];
      if (depth === 0 && typeof result.total_hits === 'string') totalHits = result.total_hits;
      const hits = Number(result.total_hits);
      const saturated = page.length >= TELEMETRY_LIMIT || (Number.isFinite(hits) && hits > page.length);
      const midpoint = Math.floor((start + end) / 2);
      if (saturated && end - start >= 2 * MIN_TELEMETRY_WINDOW_MS && depth < 16) {
        await visit(start, midpoint, depth + 1);
        await visit(midpoint, end, depth + 1);
        return;
      }
      if (saturated) incomplete = true;
      for (const row of page) {
        // Two real requests may have identical visible fields. De-duplicate
        // only records with a stable service ID across split-window boundaries.
        const key = readString(asRecord(row) ?? {}, ['req_id', 'request_id', 'event_id', 'id', 'uuid']);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        rows.push(row);
      }
    };
    await visit(Date.parse(window.start), Date.parse(window.end), 0);
    return { rows, incomplete, ...(totalHits ? { totalHits } : {}) };
  };

  let access: Awaited<ReturnType<typeof queryAll>>;
  try {
    access = await queryAll('access_logs', 'logs');
  } catch (error) {
    return { ...base, reason: `access-log query failed: ${(error as Error).message}` };
  }
  const scannedLogs = access.rows;
  const logs = options.vhName ? scannedLogs : scannedLogs.filter((log) => recordMatchesHost(log, host));
  const result: TelemetryResult = {
    available: true,
    namespace,
    window,
    scanned: scannedLogs.length,
    sampled: logs.length,
    codes: responseCodeHistogram(logs),
    reasons: responseReasonHistogram(logs),
    undecoded: undecodedCount(logs),
    ...(access.totalHits ? { totalHits: access.totalHits } : {}),
    ...(access.incomplete ? { incomplete: true } : {}),
    ...(!access.incomplete && options.apiProbe
      ? {
          apiProbeEvidence: correlateApiProbe(logs, host, options.apiProbe),
          apiProbeLogSeen: matchingApiProbeLogs(logs, host, options.apiProbe).length > 0,
        }
      : {}),
  };

  /** Suspicious-user logs: the malicious-user suite's own cross-check. */
  const collectSuspicious = async (): Promise<void> => {
    try {
      const suspicious = await queryAll('app_security/suspicious_user_logs', 'logs');
      const rows = suspicious.rows;
      const matching = options.vhName ? rows : rows.filter((log) => recordMatchesHost(log, host));
      result.suspicious = {
        available: true,
        sampled: matching.length,
        ...(suspicious.totalHits ? { totalHits: suspicious.totalHits } : {}),
      };
    } catch (error) {
      result.suspicious = {
        available: false,
        sampled: 0,
        reason: `suspicious-user log query failed: ${(error as Error).message}`,
      };
    }
  };

  /**
   * Security events in the same window: the attribution signal that still names
   * a layer when the access log carries no response detail.
   */
  const collectEvents = async (): Promise<void> => {
    try {
      const response = await queryAll('app_security/events', 'events');
      const records = response.rows;
      result.events = {
        available: true,
        scanned: records.length,
        types: eventTypeHistogram(records),
        ...(response.totalHits ? { totalHits: response.totalHits } : {}),
      };
    } catch (error) {
      result.events = {
        available: false,
        scanned: 0,
        types: {},
        reason: `security-event query failed: ${(error as Error).message}`,
      };
    }
  };

  if (options.suspicious) await collectSuspicious();
  if (options.events) await collectEvents();
  return result;
}
