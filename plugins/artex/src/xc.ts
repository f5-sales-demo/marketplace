// F5 Distributed Cloud configuration access for remediation.
//
// The applied F5 login profile is the source of truth for the API base, the token,
// and the namespace; the process environment is the fallback. The campaign
// found the opposite precedence: an exported XCSH_* value silently beat the
// context the operator had selected, and remediation wrote to the wrong tenant.

import type { Environment, SettingsLike } from './env';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class XcError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'XcError';
    this.status = status;
  }
}

export interface XcContext {
  apiUrl: string;
  token: string;
  namespace?: string;
  loginProfile?: string;
  /** Which source supplied the values. */
  source: 'context' | 'environment' | 'context+environment';
}

const CONTEXT_KEYS = ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_NAMESPACE'] as const;

function contextEnvironment(settings?: SettingsLike): Record<string, string> {
  const configured = settings?.get?.('bash.environment');
  if (!configured || typeof configured !== 'object' || Array.isArray(configured)) return {};
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(configured as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim()) values[name] = value.trim();
  }
  return values;
}

/**
 * Context first, environment second. Every value is trimmed and a blank value
 * never wins over a set one.
 */
export function xcContext(host: { settings?: SettingsLike; environment?: Environment }, settings?: SettingsLike) {
  const context = contextEnvironment(settings ?? host.settings);
  const environment: Environment = { ...process.env, ...(host.environment ?? {}) };
  const pick = (name: string): string | undefined => context[name] ?? environment[name]?.trim() ?? undefined;
  const apiUrl = pick('XCSH_API_URL')?.replace(/\/+$/, '');
  const token = pick('XCSH_API_TOKEN');
  const namespace = pick('XCSH_NAMESPACE');
  const fromContext = CONTEXT_KEYS.filter((name) => context[name] !== undefined).length;
  const fromEnvironment = CONTEXT_KEYS.filter((name) => context[name] === undefined && pick(name) !== undefined).length;
  const source: XcContext['source'] =
    fromContext > 0 && fromEnvironment > 0 ? 'context+environment' : fromContext > 0 ? 'context' : 'environment';
  if (!apiUrl) throw new XcError('XCSH_API_URL is not configured; apply an F5 login profile or set the variable');
  if (!token) throw new XcError('XCSH_API_TOKEN is not configured; apply an F5 login profile or set the variable');
  const loginProfile = pick('XCSH_LOGIN_PROFILE');
  return {
    apiUrl,
    token,
    ...(namespace ? { namespace } : {}),
    ...(loginProfile ? { loginProfile } : {}),
    source,
  } satisfies XcContext;
}

export interface XcClientOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export interface XcObject {
  metadata?: Record<string, unknown>;
  spec?: Record<string, unknown>;
  system_metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

function failure(status: number, statusText: string, body: string): string {
  try {
    const value = JSON.parse(body) as Record<string, unknown>;
    const message = value.message ?? value.error;
    if (typeof message === 'string' && message) return `HTTP ${status}: ${message}`;
  } catch {
    // Plain-text body.
  }
  const trimmed = body.trim();
  return trimmed ? `HTTP ${status}: ${trimmed.slice(0, 300)}` : `HTTP ${status} ${statusText}`.trim();
}

export class XcClient {
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(
    readonly context: XcContext,
    options: XcClientOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  get baseUrl(): string {
    return this.context.apiUrl;
  }

  get namespace(): string | undefined {
    return this.context.namespace;
  }

  /** The URL a stored object is written to and read from. */
  url(path: string): string {
    return `${this.context.apiUrl}${path}`;
  }

  configPath(namespace: string, resource: string, name?: string): string {
    const suffix = name ? `/${encodeURIComponent(name)}` : '';
    return `/api/config/namespaces/${encodeURIComponent(namespace)}/${resource}${suffix}`;
  }

  async request<T = XcObject>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { authorization: `APIToken ${this.context.token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await this.fetchImpl(this.url(path), {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    if (!response.ok)
      throw new XcError(
        `${method} ${path} failed: ${failure(response.status, response.statusText, text)}`,
        response.status,
      );
    if (!text) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new XcError(`${method} ${path} returned a body that is not JSON`, response.status);
    }
  }

  get<T = XcObject>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  put<T = XcObject>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PUT', path, body);
  }

  post<T = XcObject>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  async remove(path: string): Promise<void> {
    await this.request('DELETE', path);
  }

  /** Names in a collection. The list omits specs, so a caller reads each object it needs. */
  async list(namespace: string, resource: string): Promise<string[]> {
    const response = await this.get<{ items?: unknown[] }>(this.configPath(namespace, resource));
    const items = Array.isArray(response.items) ? response.items : [];
    return items
      .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).name : undefined))
      .filter((name): name is string => typeof name === 'string' && name !== '');
  }

  /** A configuration object with its spec, metadata, and UID. */
  async object(namespace: string, resource: string, name: string): Promise<XcObject> {
    return this.get<XcObject>(this.configPath(namespace, resource, name));
  }

  /**
   * Replace an object. The replacement is whole-object: every field the caller
   * wants to keep has to be in the body, which is why the caller reads first.
   */
  async replace(namespace: string, resource: string, name: string, body: unknown): Promise<XcObject> {
    return this.put<XcObject>(this.configPath(namespace, resource, name), body);
  }

  async create(namespace: string, resource: string, body: unknown): Promise<XcObject> {
    return this.post<XcObject>(this.configPath(namespace, resource), body);
  }

  async delete(namespace: string, resource: string, name: string): Promise<void> {
    await this.remove(this.configPath(namespace, resource, name));
  }

  storedObjectPath(namespace: string, name?: string): string {
    const suffix = name ? `/${encodeURIComponent(name)}` : '';
    return `/api/object_store/namespaces/${encodeURIComponent(namespace)}/stored_objects/swagger${suffix}`;
  }
}

export interface LoadBalancerCandidate {
  name: string;
  namespace: string;
  domains: string[];
  uid?: string;
}

/** `https://Host.example.com:8443/path` -> `host.example.com`: the host a domain matches. */
export function hostOnly(host: string): string {
  const withoutScheme = host.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const authority = withoutScheme.split('/')[0] ?? '';
  return authority.replace(/:\d+$/, '').toLowerCase();
}

/** Load balancers whose domains match the verified host, exactly. */
export function matchLoadBalancers<T extends Pick<LoadBalancerCandidate, 'domains'>>(
  candidates: readonly T[],
  host: string,
): T[] {
  const wanted = hostOnly(host);
  return candidates.filter((candidate) => candidate.domains.some((domain) => hostOnly(domain) === wanted));
}

export interface ResolvedLoadBalancer {
  name: string;
  namespace: string;
  uid?: string;
  object: XcObject;
}

/**
 * Resolve the load balancer behind a host. Zero or more than one match is a
 * refusal that names the candidates, because guessing which object to change
 * would edit the wrong configuration.
 */
export async function resolveLoadBalancer(input: {
  client: XcClient;
  namespace: string;
  host: string;
  concurrency?: number;
}): Promise<ResolvedLoadBalancer> {
  const { client, namespace, host } = input;
  const names = await client.list(namespace, 'http_loadbalancers');
  const candidates: (LoadBalancerCandidate & { object: XcObject })[] = [];
  const width = Math.max(1, input.concurrency ?? 6);
  for (let index = 0; index < names.length; index += width) {
    const slice = names.slice(index, index + width);
    const objects = await Promise.all(
      slice.map(async (name) => ({ name, object: await client.object(namespace, 'http_loadbalancers', name) })),
    );
    for (const { name, object } of objects) {
      const spec = (object.spec ?? {}) as Record<string, unknown>;
      const domains = Array.isArray(spec.domains)
        ? spec.domains.filter((value): value is string => typeof value === 'string')
        : [];
      const uid = typeof object.system_metadata?.uid === 'string' ? object.system_metadata.uid : undefined;
      candidates.push({ name, namespace, domains, ...(uid ? { uid } : {}), object });
    }
  }
  const matches = matchLoadBalancers(candidates, host);
  if (matches.length === 0) {
    const known = candidates
      .filter((candidate) => candidate.domains.length > 0)
      .map((candidate) => `${candidate.name} (${candidate.domains.join(', ')})`)
      .sort();
    throw new XcError(
      `no HTTP load balancer in namespace ${namespace} serves ${hostOnly(host)}; candidates: ${known.length ? known.join('; ') : 'none with domains'}`,
    );
  }
  if (matches.length > 1) {
    const listed = matches.map((candidate) => `${candidate.name} (${candidate.domains.join(', ')})`).sort();
    throw new XcError(
      `${matches.length} HTTP load balancers in namespace ${namespace} serve ${hostOnly(host)}: ${listed.join('; ')}; refusing to guess`,
    );
  }
  const match = matches[0];
  if (!match) throw new XcError(`no HTTP load balancer in namespace ${namespace} serves ${hostOnly(host)}`);
  return { name: match.name, namespace, ...(match.uid ? { uid: match.uid } : {}), object: match.object };
}
