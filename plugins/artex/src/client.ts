import type { Environment } from './env';

export const DEFAULT_ARTEX_URL = 'http://127.0.0.1:8787';
export const DEFAULT_TIMEOUT_MS = 30_000;
const LOGIN_USERNAME = 'ARTEX';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ArtexError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ArtexError';
    this.status = status;
  }
}

export interface ArtexCredentials {
  url: string;
  password?: string;
  token?: string;
  timeoutMs?: number;
}

/** ARTEX connection settings from the environment, with the documented local default. */
export function resolveCredentials(environment: Environment): ArtexCredentials {
  const url = environment.ARTEX_URL?.trim() || DEFAULT_ARTEX_URL;
  return {
    url: url.replace(/\/+$/, ''),
    password: environment.ARTEX_PASSWORD,
    token: environment.ARTEX_TOKEN,
  };
}

export interface HttpExec {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeout_ms?: number;
  use_recording_proxy?: boolean;
}

export interface ToolObservation {
  /** Response status from the recorded exchange; absent when the request failed. */
  status?: number;
  body: string;
  /** True when ARTEX reported the request itself failed (DNS, TLS, timeout). */
  failed: boolean;
  /** Failure text, or the raw output when it was not a JSON envelope. */
  error?: string;
  raw: string;
}

export interface TrafficExchange {
  id: string;
  ts: string;
  host: string;
  method: string;
  url: string;
  status: number;
  content_type: string;
  resp_len: number;
}

export interface TrafficPage {
  enabled: boolean;
  proxy?: string;
  count: number;
  total: number;
  exchanges: TrafficExchange[];
}

export interface TaskReference {
  id: string;
  [key: string]: unknown;
}

function parseObservation(raw: string): ToolObservation {
  try {
    const value = JSON.parse(raw) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      const status = typeof record.status === 'number' ? record.status : undefined;
      const body = typeof record.body === 'string' ? record.body : raw;
      return { status, body, failed: false, raw };
    }
  } catch {
    // Not parseable as a whole: a large body is truncated by the tool-output
    // capture, so the status is recovered from the envelope prefix.
    const status = /"status"\s*:\s*(\d{3})/.exec(raw);
    if (status?.[1]) return { status: Number(status[1]), body: raw, failed: false, raw };
  }
  return { body: raw, failed: false, raw };
}

export interface ArtexClientOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export class ArtexClient {
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private token?: string;

  constructor(
    private readonly credentials: ArtexCredentials,
    options: ArtexClientOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? credentials.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.token = credentials.token;
  }

  get baseUrl(): string {
    return this.credentials.url;
  }

  get authenticated(): boolean {
    return Boolean(this.token);
  }

  private url(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    return this.fetchImpl(this.url(path), {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(this.timeoutMs),
    });
  }

  private async message(response: Response): Promise<string> {
    const text = await response.text();
    if (!text) return `${response.status} ${response.statusText}`;
    try {
      const value = JSON.parse(text) as Record<string, unknown>;
      const message = value.message ?? value.error;
      if (typeof message === 'string' && message) return message;
    } catch {
      // Plain-text error body.
    }
    return text.slice(0, 400);
  }

  async login(): Promise<string> {
    if (!this.credentials.password) {
      throw new ArtexError(
        'ARTEX_PASSWORD is not set and no ARTEX_TOKEN was supplied. Set ARTEX_PASSWORD (the ARTEX admin password) or ARTEX_TOKEN.',
      );
    }
    const response = await this.send('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: LOGIN_USERNAME, password: this.credentials.password }),
    });
    if (!response.ok)
      throw new ArtexError(
        `ARTEX login failed (HTTP ${response.status}): ${await this.message(response)}`,
        response.status,
      );
    const body = (await response.json()) as { token?: unknown };
    if (typeof body.token !== 'string' || !body.token) {
      throw new ArtexError('ARTEX login returned no token');
    }
    this.token = body.token;
    return body.token;
  }

  private async ensureToken(): Promise<string> {
    if (this.token) return this.token;
    return this.login();
  }

  async requestJson<T>(method: string, path: string, body?: unknown, retryOn401 = true): Promise<T> {
    const token = await this.ensureToken();
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await this.send(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 401 && retryOn401) {
      this.token = undefined;
      await this.ensureToken();
      return this.requestJson<T>(method, path, body, false);
    }
    if (!response.ok)
      throw new ArtexError(
        `ARTEX ${method} ${path} failed (HTTP ${response.status}): ${await this.message(response)}`,
        response.status,
      );
    return (await response.json()) as T;
  }

  /** Health; with a token the service also reports its version. */
  async health(): Promise<Record<string, unknown>> {
    const response = await this.send('/api/health', {
      method: 'GET',
      ...(this.token ? { headers: { authorization: `Bearer ${this.token}` } } : {}),
    });
    if (!response.ok)
      throw new ArtexError(
        `ARTEX health check failed (HTTP ${response.status}): ${await this.message(response)}`,
        response.status,
      );
    return (await response.json()) as Record<string, unknown>;
  }

  /** Whether the admin password exists. The route is unauthenticated, so no token is needed. */
  async authStatus(): Promise<{ initialized?: boolean }> {
    const response = await this.send('/api/auth/status', { method: 'GET' });
    if (!response.ok)
      throw new ArtexError(
        `ARTEX auth status failed (HTTP ${response.status}): ${await this.message(response)}`,
        response.status,
      );
    return (await response.json()) as { initialized?: boolean };
  }

  /** First-run initialisation: the one-time setup token and the new admin password. */
  async authInit(password: string, setupToken: string): Promise<string> {
    const response = await this.send('/api/auth/init', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password, setup_token: setupToken }),
    });
    if (!response.ok)
      throw new ArtexError(
        `ARTEX auth init failed (HTTP ${response.status}): ${await this.message(response)}`,
        response.status,
      );
    const body = (await response.json()) as { token?: unknown };
    if (typeof body.token !== 'string' || !body.token) throw new ArtexError('ARTEX auth init returned no token');
    this.token = body.token;
    return body.token;
  }

  /** Configure ARTEX's supported OpenAI-compatible transport. */
  setLlm(config: {
    provider: string;
    model: string;
    base_url: string;
    api_key: string;
  }): Promise<Record<string, unknown>> {
    return this.requestJson('POST', '/api/llm', config);
  }

  /** The harmless model request that proves the configured provider. */
  llmTest(config: { provider: string; model: string; base_url: string }): Promise<Record<string, unknown>> {
    return this.requestJson('POST', '/api/llm/test', config);
  }

  stats(): Promise<Record<string, unknown>> {
    return this.requestJson('GET', '/api/stats');
  }

  llm(): Promise<Record<string, unknown>> {
    return this.requestJson('GET', '/api/llm');
  }

  traffic(host: string, size = 500, page = 0): Promise<TrafficPage> {
    const query = new URLSearchParams({ host, size: String(size), page: String(page) });
    return this.requestJson('GET', `/api/traffic?${query.toString()}`);
  }

  trafficExchange(id: string): Promise<{ req: string; resp: string }> {
    return this.requestJson('GET', `/api/traffic/exchange?id=${encodeURIComponent(id)}`);
  }

  /** Execute one HTTP request through the recording proxy. No model is involved. */
  async testHttp(exec: HttpExec): Promise<ToolObservation> {
    const response = await this.requestJson<{ output?: unknown; is_error?: unknown }>(
      'POST',
      '/api/tools/custom/test',
      {
        kind: 'http',
        exec: { ...exec, use_recording_proxy: true },
      },
    );
    const raw = typeof response.output === 'string' ? response.output : JSON.stringify(response.output ?? '');
    const observation = parseObservation(raw);
    if (response.is_error === true) return { ...observation, failed: true, error: raw };
    return observation;
  }

  createTask(payload: Record<string, unknown>): Promise<TaskReference> {
    return this.requestJson('POST', '/api/tasks', payload);
  }

  task(id: string): Promise<Record<string, unknown>> {
    return this.requestJson('GET', `/api/tasks/${encodeURIComponent(id)}`);
  }

  outcome(id: string): Promise<Record<string, unknown>> {
    return this.requestJson('GET', `/api/tasks/${encodeURIComponent(id)}/outcome`);
  }

  findings(id: string): Promise<unknown> {
    return this.requestJson('GET', `/api/exploration/findings?task=${encodeURIComponent(id)}`);
  }
}
