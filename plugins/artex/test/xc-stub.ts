// In-memory F5 XC for tests: the routes remediation actually calls, with the
// whole-object replacement the real API enforces.

import type { FetchLike } from '../src/client';

export interface StubCall {
  method: string;
  path: string;
  body?: unknown;
}

export interface StubState {
  lbSpec: Record<string, unknown>;
  lbMetadata: Record<string, unknown>;
  pendingDerivedGroups: Set<string>;
  objects: Map<string, { metadata: Record<string, unknown>; spec: Record<string, unknown> }>;
  calls: StubCall[];
  /** Set to make protected-domain registration answer 409. */
  protectedDomainExists: boolean;
  apiDefinitionCreateStatus?: number;
  swaggerDeleteRetains?: boolean;
}

export interface StubOptions {
  namespace: string;
  host: string;
  lbName?: string;
  lbSpec?: Record<string, unknown>;
  /** Objects that already exist, keyed `<resource>/<name>`. */
  objects?: Record<string, { metadata: Record<string, unknown>; spec: Record<string, unknown> }>;
  /** Access-log response details for the run window. */
  reasons?: Record<string, number>;
  /** Security-event types for the run window. */
  events?: string[];
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function responseCodeFor(reasons: Record<string, number>): number {
  for (const token of Object.keys(reasons)) {
    const code = /(\d{3})/.exec(token)?.[1];
    if (code) return Number(code);
  }
  return 403;
}

export function createXcStub(options: StubOptions): { fetchImpl: FetchLike; state: StubState } {
  const namespace = options.namespace;
  const host = options.host;
  const lbName = options.lbName ?? 'artex-test-lb';
  const state: StubState = {
    lbMetadata: { name: lbName, namespace, description: 'stub load balancer', labels: {} },
    pendingDerivedGroups: new Set(),
    lbSpec: options.lbSpec ?? {
      domains: [host],
      https_auto_cert: { http_redirect: true, no_mtls: {}, tls_config: { default_security: {} } },
      default_route_pools: [{ pool: { name: 'pool', namespace }, weight: 1, priority: 1 }],
      disable_waf: {},
      disable_rate_limit: {},
      disable_bot_defense: {},
      disable_api_definition: {},
      disable_client_side_defense: {},
      disable_malicious_user_detection: {},
      disable_malware_protection: {},
      l7_ddos_protection: {
        clientside_action_none: {},
        ddos_policy_none: {},
        default_rps_threshold: {},
        mitigation_block: {},
      },
      round_robin: {},
      no_challenge: {},
      user_id_client_ip: {},
      service_policies_from_namespace: {},
    },
    objects: new Map(Object.entries(options.objects ?? {})),
    calls: [],
    protectedDomainExists: true,
  };

  const key = (resource: string, name: string): string => `${resource}/${name}`;

  const fetchImpl: FetchLike = async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = new URL(input);
    const path = url.pathname;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    state.calls.push({ method, path: `${path}${url.search}`, ...(body ? { body } : {}) });

    // Telemetry
    if (path === `/api/data/namespaces/${namespace}/access_logs`) {
      const reasons = options.reasons ?? {};
      const logs = Object.entries(reasons).map(([detail, count]) => ({
        domain: host,
        rsp_code: responseCodeFor({ [detail]: count }),
        rsp_code_details: detail,
        count,
      }));
      return json({ logs, total_hits: String(logs.length) });
    }
    if (path === `/api/data/namespaces/${namespace}/app_security/events`) {
      const events = (options.events ?? []).map((type) => ({
        sec_event_type: type,
        event_time: new Date().toISOString(),
      }));
      return json({ events, total_hits: String(events.length) });
    }
    if (path === `/api/data/namespaces/${namespace}/app_security/suspicious_user_logs`) {
      return json({ logs: [], total_hits: '0' });
    }

    // CSD protected domains
    if (path === `/api/shape/csd/namespaces/${namespace}/protected_domains` && method === 'POST') {
      return state.protectedDomainExists
        ? json({ code: 6, message: 'protected domain already exists' }, 409)
        : json({ domain: String(body?.domain ?? '') });
    }

    // Stored objects: XC serves and deletes exact versions, never the name URL.
    if (path.startsWith(`/api/object_store/namespaces/${namespace}/stored_objects/swagger`)) {
      const parts = path.split('/').filter(Boolean);
      const name = parts[6];
      const version = parts[7];
      const storedVersion = 'v1-26-12-12';
      if (method === 'PUT' && name && !version) {
        const format = String(body?.content_format ?? '');
        if (!['', 'json', 'yaml', 'txt', 'bin'].includes(format))
          return json({ message: 'content_format must be one of empty, json, yaml, txt, bin' }, 400);
        state.objects.set(key('swagger_objects', `${name}/${storedVersion}`), {
          metadata: { name, namespace, version: storedVersion },
          spec: { string_value: String(body?.string_value ?? '') },
        });
        return json({ metadata: { name, namespace, version: storedVersion } });
      }
      if (method === 'GET' && name) {
        const found = version && state.objects.get(key('swagger_objects', `${name}/${version}`));
        return found ? json(found) : json({ message: 'not found' }, 404);
      }
      if (method === 'GET') {
        const wanted = url.searchParams.get('name');
        const items =
          wanted && state.objects.has(key('swagger_objects', `${wanted}/${storedVersion}`))
            ? [{ name: wanted, version: storedVersion }]
            : [];
        return json({ items });
      }
      if (method === 'DELETE' && name && version) {
        if (!state.swaggerDeleteRetains) state.objects.delete(key('swagger_objects', `${name}/${version}`));
        return json({ deleted_objects: [name] });
      }
      if (method === 'DELETE') return json({ message: 'version required' }, 404);
    }

    // Load balancers
    if (path === `/api/config/namespaces/${namespace}/http_loadbalancers` && method === 'GET') {
      return json({ items: [{ name: lbName, namespace }], errors: [] });
    }
    if (path === `/api/config/namespaces/${namespace}/http_loadbalancers/${lbName}`) {
      if (method === 'GET')
        return json({
          metadata: state.lbMetadata,
          spec: state.lbSpec,
          system_metadata: { uid: 'uid-lb', tenant: 'tenant-test' },
        });
      if (method === 'PUT') {
        const spec = structuredClone((body?.spec ?? {}) as Record<string, unknown>);
        const api = (spec.api_specification ?? {}) as Record<string, unknown>;
        if (spec.api_specification) {
          const target = (api.validation_all_spec_endpoints ?? {}) as Record<string, unknown>;
          if (!target.fall_through_mode)
            return json({ message: 'validation_all_spec_endpoints.fall_through_mode should be not nil' }, 400);
          if (!target.validation_mode)
            return json({ message: 'validation_all_spec_endpoints.validation_mode should be not nil' }, 400);
        }
        state.lbMetadata = structuredClone((body?.metadata ?? {}) as Record<string, unknown>);
        const labels = (state.lbMetadata.labels ?? {}) as Record<string, unknown>;
        if (spec.api_specification) {
          const definition = (api.api_definition ?? {}) as Record<string, unknown>;
          definition.tenant = 'tenant-test';
          labels['ves.io/api-scope'] = `ves-io-${definition.name}`;
        } else delete labels['ves.io/api-scope'];
        state.lbMetadata.labels = labels;
        state.lbSpec = spec;
        return json({ metadata: state.lbMetadata, spec: state.lbSpec });
      }
    }

    // Any other configuration collection
    const config = new RegExp(`^/api/config/namespaces/${namespace}/([a-z_]+)(?:/([a-z0-9-]+))?$`).exec(path);
    if (config) {
      const resource = config[1] ?? '';
      const name = config[2];
      if (method === 'GET' && !name) return json({ items: [] });
      if (method === 'GET' && name) {
        const found = state.objects.get(key(resource, name));
        if (!found) return json({ message: 'not found' }, 404);
        const served = structuredClone(found);
        if (resource === 'api_definitions' && state.pendingDerivedGroups.delete(name)) {
          const groups = found.spec.api_groups as { name: string; elements: unknown[] }[];
          const baseGroup = groups[0];
          const operationsGroup = groups[1];
          if (!baseGroup || !operationsGroup) throw new Error('stub API groups are missing');
          baseGroup.elements = [{ methods: ['GET'], path_regex: '/vampi' }];
          operationsGroup.elements = [{ methods: ['GET'], path_regex: '/vampi/get' }];
        }
        return json({ metadata: served.metadata, spec: served.spec, system_metadata: { uid: `uid-${name}` } });
      }
      if (method === 'POST') {
        if (resource === 'api_definitions' && state.apiDefinitionCreateStatus)
          return json({ message: 'api_group tenant limit' }, state.apiDefinitionCreateStatus);
        const created = body as { metadata?: Record<string, unknown>; spec?: Record<string, unknown> };
        const createdName = String(created?.metadata?.name ?? '');
        const createdSpec = structuredClone(created?.spec ?? {});
        if (resource === 'api_definitions') {
          createdSpec.api_groups = [
            { name: `ves-io-api-def-${createdName}-base-urls`, elements: [] },
            { name: `ves-io-api-def-${createdName}-all-operations`, elements: [] },
          ];
          state.pendingDerivedGroups.add(createdName);
        }
        state.objects.set(key(resource, createdName), {
          metadata: created?.metadata ?? {},
          spec: createdSpec,
        });
        return json({ metadata: created?.metadata, spec: created?.spec });
      }
      if (method === 'PUT' && name) {
        const replaced = body as { metadata?: Record<string, unknown>; spec?: Record<string, unknown> };
        state.objects.set(key(resource, name), { metadata: replaced?.metadata ?? {}, spec: replaced?.spec ?? {} });
        return json({ metadata: replaced?.metadata, spec: replaced?.spec });
      }
      if (method === 'DELETE' && name) {
        state.objects.delete(key(resource, name));
        return json({});
      }
    }

    return json({ message: `stub has no route for ${method} ${path}` }, 500);
  };

  return { fetchImpl, state };
}
