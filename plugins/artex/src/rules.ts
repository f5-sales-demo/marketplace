// One template per protection layer: the smallest configuration that makes the
// matching suite's question answerable, built from the load balancer's served
// spec rather than a fixed body, so a remediation preserves what is already
// configured.

import type { PayloadSpec, SuiteKey } from './catalog/v2';
import { type TouchedObject, touched } from './receipts';
import type { XcClient, XcObject } from './xc';

export type RuleStatus = 'applied' | 'already-satisfied' | 'blocked-prerequisite';

export interface SuiteNames {
  /** Object name for one suite on this host. */
  suite(suite: SuiteKey): string;
  /** Host with non-alphanumerics replaced, bounded so prefixed names stay valid. */
  slug: string;
}

export interface RuleInput {
  suite: SuiteKey;
  namespace: string;
  host: string;
  /** A private copy of the load balancer spec; a rule mutates it and returns it. */
  spec: Record<string, unknown>;
  xc: XcClient;
  names: SuiteNames;
  payloads: readonly PayloadSpec[];
  /** Caller-supplied OpenAPI URL for the api suite, instead of a generated document. */
  specUrl?: string;
}

export interface RuleApplication {
  suite: SuiteKey;
  spec: Record<string, unknown>;
  objects: TouchedObject[];
  status: RuleStatus;
  note?: string;
}

const NAME_MAX = 63;

export function hostSlug(host: string): string {
  const slug = host
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'target';
}

/** `artex-<suite>-<host-slug>`, bounded to a DNS-1035 label. */
export function suiteName(suite: SuiteKey, host: string): string {
  const prefix = `artex-${suite.replace(/_/g, '-')}-`;
  const room = NAME_MAX - prefix.length;
  const slug = hostSlug(host).slice(0, room).replace(/-+$/, '');
  return `${prefix}${slug}`;
}

export function names(host: string): SuiteNames {
  return { suite: (suite) => suiteName(suite, host), slug: hostSlug(host) };
}

export function objectRef(value: unknown): { name: string; namespace?: string } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.name !== 'string' || !record.name) return undefined;
  return { name: record.name, ...(typeof record.namespace === 'string' ? { namespace: record.namespace } : {}) };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Deep subset check: every value the rule set is present in the served spec. */
export function confirms(patch: unknown, served: unknown): boolean {
  if (patch === null || typeof patch !== 'object') return patch === served;
  if (Array.isArray(patch)) {
    if (!Array.isArray(served) || served.length !== patch.length) return false;
    return patch.every((value, index) => confirms(value, served[index]));
  }
  if (!served || typeof served !== 'object' || Array.isArray(served)) return false;
  return Object.entries(patch as Record<string, unknown>).every(([key, value]) =>
    confirms(value, (served as Record<string, unknown>)[key]),
  );
}

export interface WriteResult {
  object: XcObject;
  touched: TouchedObject;
}

/**
 * Read, replace, then read again. The re-read is the proof that XC accepted and
 * stored the spec the rule asked for; replacement is whole-object, so the body
 * carries the prior metadata and only the fields the rule sets.
 */
export async function writeConfigObject(input: {
  xc: XcClient;
  namespace: string;
  resource: TouchedObject['resource'];
  name: string;
  spec: Record<string, unknown>;
  description?: string;
}): Promise<WriteResult> {
  const { xc, namespace, resource, name, spec } = input;
  const path = xc.configPath(namespace, resource, name);
  let before: XcObject | undefined;
  try {
    before = await xc.object(namespace, resource, name);
  } catch (error) {
    if ((error as { status?: number }).status !== 404) throw error;
  }
  const metadata = {
    ...record(before?.metadata),
    name,
    namespace,
    ...(input.description ? { description: input.description } : {}),
  };
  if (before) await xc.replace(namespace, resource, name, { metadata, spec });
  else await xc.create(namespace, resource, { metadata, spec });
  const served = await xc.object(namespace, resource, name);
  if (!confirms(spec, served.spec)) {
    throw new Error(`${resource} ${name} did not store the applied spec`);
  }
  return { object: served, touched: touched(resource, path, namespace, name, before) };
}

/** Base path a rate rule covers: the directory of the suite's first payload. */
export function basePathFor(payloads: readonly PayloadSpec[]): string {
  const first = payloads[0];
  const clean = (first?.path ?? '/').split('?')[0] || '/';
  if (clean.endsWith('/')) return clean.replace(/\/{2,}/g, '/');
  const trimmed = clean.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index <= 0 ? '/' : `${trimmed.slice(0, index + 1)}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hostOnly(host: string): string {
  return host.replace(/:\d+$/, '').toLowerCase();
}

/** Root domain for a host: `a.b.example.com` registers `example.com`. */
export function rootDomain(host: string): string {
  const labels = hostOnly(host).split('.');
  if (labels.length <= 2) return labels.join('.');
  return labels.slice(-2).join('.');
}

/** Deterministic OpenAPI document describing the API suite's payload paths. */
export function openApiDocument(host: string, payloads: readonly PayloadSpec[]): string {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const payload of payloads) {
    const path = (payload.path.split('?')[0] ?? '/').replace(/\/+$/, '') || '/';
    const entry: Record<string, unknown> = paths[path] ?? {};
    paths[path] = entry;
    entry[payload.method.toLowerCase()] = {
      operationId: payload.id,
      requestBody:
        payload.method === 'POST'
          ? {
              required: true,
              content: {
                'application/json': {
                  schema: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } },
                },
              },
            }
          : undefined,
      responses: { 200: { description: 'served' } },
    };
  }
  return JSON.stringify({
    openapi: '3.0.1',
    info: { title: `${host} ARTEX API`, version: '1' },
    servers: [{ url: `https://${hostOnly(host)}` }],
    paths,
  });
}

const VERSION_PATTERN = /v[0-9]+(-[0-9]{2}){3}/;

function findVersion(value: unknown, depth = 0): string | undefined {
  if (depth > 4) return undefined;
  if (typeof value === 'string')
    return VERSION_PATTERN.test(value) ? (VERSION_PATTERN.exec(value)?.[0] ?? undefined) : undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVersion(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const found = findVersion(item, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * The versioned stored-object path an API definition references. The pattern XC
 * validates is `/api/object_store/namespaces/<ns>/stored_objects/swagger/<name>/<vY-MM-DD>`.
 */
export async function storeSwaggerObject(input: {
  xc: XcClient;
  namespace: string;
  name: string;
  document: string;
}): Promise<{ url: string; touched: TouchedObject; version: string }> {
  const { xc, namespace, name, document } = input;
  const path = xc.storedObjectPath(namespace, name);
  // XC stores the serialized OpenAPI document as JSON; its version lives in string_value.
  const body = { name, namespace, object_type: 'swagger', content_format: 'json', string_value: document };
  const response = await xc.put<XcObject>(path, body);
  let version = findVersion(response);
  if (!version) {
    const listed = await xc.get<Record<string, unknown>>(
      `${xc.storedObjectPath(namespace)}?name=${encodeURIComponent(name)}`,
    );
    version = findVersion(listed);
  }
  if (!version) throw new Error(`stored object ${name} was written but XC returned no version to reference`);
  return {
    url: xc.url(`${path}/${version}`),
    version,
    touched: touched('swagger_objects', path, namespace, name),
  };
}

function ruleWaf(input: RuleInput): RuleApplication {
  const { spec } = input;
  const existing = objectRef(spec.app_firewall);
  const name = existing?.name ?? input.names.suite('waf');
  spec.app_firewall = { name, namespace: existing?.namespace ?? input.namespace };
  delete spec.disable_waf;
  return { suite: 'waf', spec, objects: [], status: 'applied' };
}

async function applyWaf(input: RuleInput): Promise<RuleApplication> {
  const { xc, namespace, spec } = input;
  const existing = objectRef(spec.app_firewall);
  const target = existing?.name ?? input.names.suite('waf');
  if (existing) {
    const served = await xc.object(namespace, 'app_firewalls', existing.name).catch((error: unknown) => {
      if ((error as { status?: number }).status === 404) return undefined;
      throw error;
    });
    if (!served) {
      // The referenced firewall is gone: create the prefixed one and repoint.
      const created = await writeConfigObject({
        xc,
        namespace,
        resource: 'app_firewalls',
        name: input.names.suite('waf'),
        spec: {
          blocking: {},
          default_detection_settings: {},
          default_bot_setting: {},
          allow_all_response_codes: {},
          default_anonymization: {},
          use_default_blocking_page: {},
          disable_ai_enhancements: {},
        },
        description: 'ARTEX remediation: app firewall in blocking mode',
      });
      spec.app_firewall = { name: input.names.suite('waf'), namespace };
      delete spec.disable_waf;
      return {
        suite: 'waf',
        spec,
        objects: [created.touched],
        status: 'applied',
        note: `the referenced app firewall ${existing.name} no longer exists; attached a new one`,
      };
    }
    const servedSpec = record(served.spec);
    if (servedSpec.blocking && Object.keys(record(servedSpec.blocking)).length === 0 && !servedSpec.monitoring) {
      return {
        ...ruleWaf(input),
        status: 'already-satisfied',
        note: `app firewall ${existing.name} is already in blocking mode; the suite is failing for another reason`,
      };
    }
    const next: Record<string, unknown> = { ...servedSpec, blocking: {} };
    delete next.monitoring;
    const written = await writeConfigObject({
      xc,
      namespace,
      resource: 'app_firewalls',
      name: existing.name,
      spec: next,
      description: typeof served.metadata?.description === 'string' ? served.metadata.description : undefined,
    });
    return { ...ruleWaf(input), objects: [written.touched] };
  }
  const written = await writeConfigObject({
    xc,
    namespace,
    resource: 'app_firewalls',
    name: target,
    spec: {
      blocking: {},
      default_detection_settings: {},
      default_bot_setting: {},
      allow_all_response_codes: {},
      default_anonymization: {},
      use_default_blocking_page: {},
      disable_ai_enhancements: {},
    },
    description: 'ARTEX remediation: app firewall in blocking mode',
  });
  return { ...ruleWaf(input), objects: [written.touched] };
}

function ruleRateLimit(input: RuleInput): RuleApplication {
  const { spec } = input;
  const prior = record(spec.api_rate_limit);
  const basePath = basePathFor(input.payloads);
  const rule = {
    base_path: basePath,
    specific_domain: hostOnly(input.host),
    client_matcher: { any_client: {}, any_ip: {} },
    inline_rate_limiter: { threshold: 5, unit: 'SECOND' },
  };
  const kept = array(prior.server_url_rules).filter((entry) => record(entry).base_path !== basePath);
  spec.api_rate_limit = {
    ...prior,
    no_ip_allowed_list: record(prior.no_ip_allowed_list) ?? {},
    server_url_rules: [...kept, rule],
  };
  delete spec.disable_rate_limit;
  delete spec.rate_limit;
  return { suite: 'rate_limit', spec, objects: [], status: 'applied' };
}

function protectedEndpoints(input: RuleInput): Record<string, unknown>[] {
  const seen = new Set<string>();
  const endpoints: Record<string, unknown>[] = [];
  for (const payload of input.payloads) {
    const path = payload.path.split('?')[0] ?? '/';
    const key = `${payload.method} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const name = (path === '/' ? 'root' : hostSlug(path)).slice(0, NAME_MAX);
    endpoints.push({
      domain: { exact_value: hostOnly(input.host) },
      ...(payload.method === 'POST' ? { flow_label: { account_management: { create: {} } } } : {}),
      headers: [],
      http_methods: [`METHOD_${payload.method}`],
      metadata: { name, disable: false, description: `ARTEX remediation: ${key}` },
      mitigate_good_bots: {},
      mitigation: { block: { status: 'Forbidden' } },
      path: { regex: `^${escapeRegex(path)}$` },
      protocol: 'HTTPS',
      query_params: [],
      web: {},
    });
  }
  return endpoints;
}

function ruleBot(input: RuleInput): RuleApplication {
  const { spec } = input;
  const prior = record(spec.bot_defense);
  const priorPolicy = record(prior.policy);
  spec.bot_defense = {
    enable_cors_support: {},
    policy: {
      disable_mobile_sdk: {},
      javascript_mode: 'SYNC_JS_CACHING',
      js_download_path: '/common.js',
      js_insert_all_pages: { javascript_location: 'AFTER_HEAD' },
      ...priorPolicy,
      protected_app_endpoints: protectedEndpoints(input),
    },
    regional_endpoint: typeof prior.regional_endpoint === 'string' ? prior.regional_endpoint : 'US',
    timeout: typeof prior.timeout === 'number' ? prior.timeout : 1000,
  };
  delete spec.disable_bot_defense;
  delete spec.bot_defense_advanced_protection;
  return { suite: 'bot', spec, objects: [], status: 'applied' };
}

async function applyCsd(input: RuleInput): Promise<RuleApplication> {
  const { spec, xc, namespace } = input;
  spec.client_side_defense = { policy: { js_insert_all_pages: {} } };
  delete spec.disable_client_side_defense;
  const domain = rootDomain(input.host);
  let note: string | undefined;
  try {
    await xc.post(`/api/shape/csd/namespaces/${encodeURIComponent(namespace)}/protected_domains`, { domain });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409) note = `protected domain ${domain} was already registered`;
    else if (status === 400 && /exist/i.test((error as Error).message))
      note = `protected domain ${domain} was already registered`;
    else note = `protected domain ${domain} registration failed: ${(error as Error).message}`;
  }
  return { suite: 'csd', spec, objects: [], status: 'applied', ...(note ? { note } : {}) };
}

async function applyMaliciousUser(input: RuleInput): Promise<RuleApplication> {
  const { spec, xc, namespace } = input;
  const name = objectRef(spec.malicious_user_mitigation)?.name ?? input.names.suite('malicious_user');
  const written = await writeConfigObject({
    xc,
    namespace,
    resource: 'malicious_user_mitigations',
    name,
    spec: { mitigation_type: { rules: [{ threat_level: { low: {} }, mitigation_action: { block_temporarily: {} } }] } },
    description: 'ARTEX remediation: low threat level blocks temporarily',
  });
  spec.enable_malicious_user_detection = {};
  delete spec.disable_malicious_user_detection;
  spec.malicious_user_mitigation = { name, namespace };
  return { suite: 'malicious_user', spec, objects: [written.touched], status: 'applied' };
}

function ruleDdos(input: RuleInput): RuleApplication {
  const { spec } = input;
  const prior = record(spec.l7_ddos_protection);
  const next: Record<string, unknown> = { ...prior, default_rps_threshold: {}, mitigation_block: {} };
  // A custom threshold and the default threshold are one choice.
  delete next.rps_threshold;
  spec.l7_ddos_protection = next;
  return { suite: 'ddos_l7', spec, objects: [], status: 'applied' };
}

/** XC validation target shape shared by campaign and direct remediation. */
export function apiSpecification(name: string, namespace: string): Record<string, unknown> {
  return {
    api_definition: { name, namespace },
    validation_all_spec_endpoints: {
      fall_through_mode: { fall_through_mode_allow: {} },
      settings: { oversized_body_skip_validation: {} },
      validation_mode: {
        skip_response_validation: {},
        validation_mode_active: {
          enforcement_block: {},
          request_validation_properties: [
            'PROPERTY_QUERY_PARAMETERS',
            'PROPERTY_PATH_PARAMETERS',
            'PROPERTY_CONTENT_TYPE',
            'PROPERTY_HTTP_BODY',
          ],
        },
      },
    },
  };
}

async function applyApi(input: RuleInput): Promise<RuleApplication> {
  const { spec, xc, namespace } = input;
  const name = input.names.suite('api');
  const objects: TouchedObject[] = [];
  let specUrl = input.specUrl;
  if (!specUrl) {
    const stored = await storeSwaggerObject({
      xc,
      namespace,
      name,
      document: openApiDocument(input.host, input.payloads),
    });
    objects.push(stored.touched);
    specUrl = stored.url;
  }
  const definition = await writeConfigObject({
    xc,
    namespace,
    resource: 'api_definitions',
    name,
    spec: { swagger_specs: [specUrl] },
    description: 'ARTEX remediation: OpenAPI definition for the verified endpoints',
  });
  objects.push(definition.touched);
  spec.api_specification = apiSpecification(name, namespace);
  delete spec.disable_api_definition;
  return { suite: 'api', spec, objects, status: 'applied' };
}

function ruleMalware(input: RuleInput): RuleApplication {
  const { spec } = input;
  const hasSettings = 'malware_protection_settings' in spec;
  const hasDisable = 'disable_malware_protection' in spec;
  if (!hasSettings && !hasDisable) {
    return {
      suite: 'malware',
      spec,
      objects: [],
      status: 'blocked-prerequisite',
      note: 'the served spec carries neither malware_protection_settings nor disable_malware_protection; the oneOf group was not guessed',
    };
  }
  const prior = record(spec.malware_protection_settings);
  const kept = array(prior.malware_protection_rules).filter(
    (entry) => record(record(entry).metadata).name !== 'artex-malware-rule',
  );
  spec.malware_protection_settings = {
    ...prior,
    malware_protection_rules: [
      ...kept,
      {
        metadata: {
          name: 'artex-malware-rule',
          description: 'ARTEX remediation: scan uploads on every path',
          disable: false,
        },
        domain: { any_domain: {} },
        http_methods: ['POST', 'PUT'],
        path: { prefix: '/' },
        action: { block: {} },
      },
    ],
  };
  delete spec.disable_malware_protection;
  return { suite: 'malware', spec, objects: [], status: 'applied' };
}

export type Rule = (input: RuleInput) => Promise<RuleApplication>;

/**
 * The rule table. Every suite has exactly one template; `null` free functions
 * are wrapped so the table stays a total map over the catalog's suite keys.
 */
export const RULES: Record<SuiteKey, Rule> = {
  waf: applyWaf,
  api: applyApi,
  bot: async (input) => ruleBot(input),
  rate_limit: async (input) => ruleRateLimit(input),
  ddos_l7: async (input) => ruleDdos(input),
  csd: applyCsd,
  malicious_user: applyMaliciousUser,
  malware: async (input) => ruleMalware(input),
};

/** The oneOf group whose membership a rule replaces, for the report. */
export const RULE_GROUPS: Record<SuiteKey, string> = {
  waf: 'waf_choice (app_firewall)',
  api: 'api_definition_choice (api_specification)',
  bot: 'bot_defense_choice (bot_defense)',
  rate_limit: 'rate_limit_choice (api_rate_limit)',
  ddos_l7: 'l7_ddos_protection',
  csd: 'client_side_defense_choice (client_side_defense)',
  malicious_user: 'malicious_user_detection_choice (enable_malicious_user_detection)',
  malware: 'malware_protection (malware_protection_settings)',
};
