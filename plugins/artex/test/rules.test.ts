import { expect, test } from 'bun:test';
import { PAYLOADS, type PayloadSpec, SUITE_KEYS, type SuiteKey } from '../src/catalog/v2';
import { failingSuites } from '../src/remediate';
import { basePathFor, confirms, names, RULE_GROUPS, RULES, rootDomain, suiteName } from '../src/rules';
import { SATISFIED, type SuiteVerdict, VERDICTS, type Verdict } from '../src/verify';
import { XcClient } from '../src/xc';
import { createXcStub } from './xc-stub';

const namespace = 'r-mordasiewicz';
const host = 'artex-uat-r20261211a.bankexample.com';

function payloadsFor(suite: SuiteKey) {
  return PAYLOADS.filter((payload) => payload.suite === suite);
}

async function apply(
  suite: SuiteKey,
  options: {
    spec?: Record<string, unknown>;
    specUrl?: string;
    objects?: Record<string, { metadata: Record<string, unknown>; spec: Record<string, unknown> }>;
  } = {},
) {
  const { fetchImpl, state } = createXcStub({
    namespace,
    host,
    lbSpec: options.spec,
    ...(options.objects ? { objects: options.objects } : {}),
  });
  const client = new XcClient(
    { apiUrl: 'https://tenant.example.com', token: 'token', namespace, source: 'context' },
    { fetchImpl },
  );
  const before = (state.lbSpec ?? {}) as Record<string, unknown>;
  const spec = JSON.parse(JSON.stringify(before)) as Record<string, unknown>;
  const application = await RULES[suite]({
    suite,
    namespace,
    host,
    spec,
    xc: client,
    names: names(host),
    payloads: payloadsFor(suite),
    ...(options.specUrl ? { specUrl: options.specUrl } : {}),
  });
  return { application, state, before };
}

test('the rule table has exactly one template per suite', () => {
  expect(Object.keys(RULES).sort()).toEqual([...SUITE_KEYS].sort());
  for (const suite of SUITE_KEYS) {
    expect(RULE_GROUPS[suite].length).toBeGreaterThan(3);
    expect(suiteName(suite, host)).toMatch(/^artex-[a-z-]+-[a-z0-9-]+$/);
    expect(suiteName(suite, host).length).toBeLessThanOrEqual(63);
  }
});

test('the table maps every verdict to "satisfied" or "needs remediation"', () => {
  const outcome = (verdict: (typeof VERDICTS)[number]): SuiteVerdict => ({
    suite: 'waf',
    verdict,
    matched: 0,
    total: 1,
    basis: 'test',
  });
  const remediated = VERDICTS.filter((verdict) => !SATISFIED.has(verdict));
  for (const verdict of VERDICTS) {
    const needs = failingSuites([outcome(verdict)]).length === 1;
    expect(needs).toBe(!SATISFIED.has(verdict));
  }
  const expectedRemediated: Verdict[] = [
    'absent',
    'altered',
    'blocked-prerequisite',
    'error',
    'inconclusive',
    'masked',
    'partial',
    'passed',
  ];
  expect([...remediated].sort()).toEqual(expectedRemediated.sort());
  expect(remediated).toHaveLength(8);
  expect(failingSuites([outcome('blocked'), outcome('present')])).toEqual([]);
});

test('waf attaches a blocking app firewall and drops the disable member', async () => {
  const { application, state } = await apply('waf');
  expect(application.status).toBe('applied');
  expect(application.spec.app_firewall).toEqual({ name: 'artex-waf-artex-uat-r20261211a-bankexample-com', namespace });
  expect('disable_waf' in application.spec).toBe(false);
  const firewall = state.objects.get('app_firewalls/artex-waf-artex-uat-r20261211a-bankexample-com');
  expect(firewall?.spec).toEqual({
    blocking: {},
    default_detection_settings: {},
    default_bot_setting: {},
    allow_all_response_codes: {},
    default_anonymization: {},
    use_default_blocking_page: {},
    disable_ai_enhancements: {},
  });
  expect(application.objects[0]?.existedBefore).toBe(false);
  expect(application.objects[0]?.path).toBe(
    `/api/config/namespaces/${namespace}/app_firewalls/artex-waf-artex-uat-r20261211a-bankexample-com`,
  );
});

test('waf switches a referenced monitoring firewall to blocking and keeps it', async () => {
  const { application, state } = await apply('waf', {
    spec: { domains: [host], app_firewall: { name: 'existing-waf', namespace } },
    objects: {
      'app_firewalls/existing-waf': {
        metadata: { name: 'existing-waf' },
        spec: { monitoring: {}, default_detection_settings: {} },
      },
    },
  });
  expect(application.spec.app_firewall).toEqual({ name: 'existing-waf', namespace });
  const written = state.objects.get('app_firewalls/existing-waf');
  expect(written?.spec.blocking).toEqual({});
  expect('monitoring' in (written?.spec ?? {})).toBe(false);
  expect(application.objects[0]?.existedBefore).toBe(true);
  expect(application.objects[0]?.priorSpec).toEqual({ monitoring: {}, default_detection_settings: {} });
});

test('rate limit adds one scoped rule and removes the conflicting member', async () => {
  const { application, state } = await apply('rate_limit');
  expect(application.spec.api_rate_limit).toEqual({
    no_ip_allowed_list: {},
    server_url_rules: [
      {
        base_path: '/',
        specific_domain: host,
        client_matcher: { any_client: {}, any_ip: {} },
        inline_rate_limiter: { threshold: 5, unit: 'SECOND' },
      },
    ],
  });
  expect('disable_rate_limit' in application.spec).toBe(false);
  const put = state.calls.filter((call) => call.method === 'PUT');
  expect(put).toHaveLength(0);
});

test('a deep base path keeps the directory the payloads exercise', () => {
  expect(basePathFor(payloadsFor('rate_limit'))).toBe('/');
  const burst = payloadsFor('rate_limit')[0] as PayloadSpec;
  expect(basePathFor([{ ...burst, path: '/httpbin/anything' }])).toBe('/httpbin/');
});

test('bot defense protects the suite endpoints with a block mitigation', async () => {
  const { application } = await apply('bot');
  const defense = application.spec.bot_defense as Record<string, unknown>;
  const policy = defense.policy as Record<string, unknown>;
  expect(defense.regional_endpoint).toBe('US');
  expect(policy.javascript_mode).toBe('SYNC_JS_CACHING');
  expect(policy.js_insert_all_pages).toEqual({ javascript_location: 'AFTER_HEAD' });
  const endpoints = policy.protected_app_endpoints as Record<string, unknown>[];
  expect(endpoints).toHaveLength(1);
  expect(endpoints[0]).toMatchObject({
    domain: { exact_value: host },
    http_methods: ['METHOD_GET'],
    mitigation: { block: { status: 'Forbidden' } },
    path: { regex: '^/$' },
    protocol: 'HTTPS',
  });
  expect('disable_bot_defense' in application.spec).toBe(false);
});

test('csd selects exactly one insertion policy and reports a registered domain', async () => {
  const { application } = await apply('csd');
  expect(application.spec.client_side_defense).toEqual({ policy: { js_insert_all_pages: {} } });
  expect('disable_client_side_defense' in application.spec).toBe(false);
  expect(application.note).toContain('already registered');
  expect(rootDomain(host)).toBe('bankexample.com');
});

test('malicious user creates the policy and enables detection', async () => {
  const { application, state } = await apply('malicious_user');
  expect(application.spec.enable_malicious_user_detection).toEqual({});
  expect(application.spec.malicious_user_mitigation).toEqual({
    name: 'artex-malicious-user-artex-uat-r20261211a-bankexample-com',
    namespace,
  });
  expect('disable_malicious_user_detection' in application.spec).toBe(false);
  expect(
    state.objects.get('malicious_user_mitigations/artex-malicious-user-artex-uat-r20261211a-bankexample-com')?.spec,
  ).toEqual({
    mitigation_type: { rules: [{ threat_level: { low: {} }, mitigation_action: { block_temporarily: {} } }] },
  });
});

test('l7 ddos uses the default threshold with block mitigation', async () => {
  const { application } = await apply('ddos_l7', {
    spec: { domains: [host], l7_ddos_protection: { rps_threshold: 5000, ddos_policy_none: {} } },
  });
  expect(application.spec.l7_ddos_protection).toEqual({
    ddos_policy_none: {},
    default_rps_threshold: {},
    mitigation_block: {},
  });
});

test('api stores the document, references the version, and enforces the schema', async () => {
  const { application, state } = await apply('api');
  const stored = state.calls.find((call) => call.method === 'PUT' && call.path.includes('/stored_objects/swagger/'));
  const body = stored?.body as Record<string, unknown>;
  expect(body.object_type).toBe('swagger');
  expect(body.content_format).toBe('json');
  expect(JSON.parse(String(body.string_value))).toMatchObject({ openapi: '3.0.1' });
  expect(body.string_value).toContain('"openapi":"3.0.1"');
  expect(body.string_value).toContain('/httpbin/anything');

  const definition = state.objects.get('api_definitions/artex-api-artex-uat-r20261211a-bankexample-com');
  expect(definition?.spec.swagger_specs).toEqual([
    `https://tenant.example.com/api/object_store/namespaces/${namespace}/stored_objects/swagger/artex-api-artex-uat-r20261211a-bankexample-com/v1-26-12-12`,
  ]);
  expect(application.spec.api_specification).toEqual({
    api_definition: { name: 'artex-api-artex-uat-r20261211a-bankexample-com', namespace },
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
  });
  expect('disable_api_definition' in application.spec).toBe(false);
});

test('api honours a caller-supplied OpenAPI URL instead of generating one', async () => {
  const url = 'https://schemas.example.com/api/object_store/namespaces/ns/stored_objects/swagger/spec/v1-26-01-01';
  const { application, state } = await apply('api', { specUrl: url });
  expect(state.calls.some((call) => call.path.includes('/stored_objects/swagger/'))).toBe(false);
  expect(
    state.objects.get('api_definitions/artex-api-artex-uat-r20261211a-bankexample-com')?.spec.swagger_specs,
  ).toEqual([url]);
  expect(application.status).toBe('applied');
});

test('malware replaces the disable member when the served spec has it', async () => {
  const { application } = await apply('malware');
  const settings = application.spec.malware_protection_settings as Record<string, unknown>;
  expect('disable_malware_protection' in application.spec).toBe(false);
  const rules = settings.malware_protection_rules as Record<string, unknown>[];
  expect(rules).toHaveLength(1);
  expect(rules[0]).toMatchObject({
    metadata: { name: 'artex-malware-rule' },
    domain: { any_domain: {} },
    http_methods: ['POST', 'PUT'],
    path: { prefix: '/' },
    action: { block: {} },
  });
});

test('malware reads the group from the served spec and refuses to guess it', async () => {
  const { application, state } = await apply('malware', { spec: { domains: [host], round_robin: {} } });
  expect(application.status).toBe('blocked-prerequisite');
  expect(application.note).toContain('malware_protection_settings');
  expect(state.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
});

test('the confirmation check compares the applied subset only', () => {
  expect(confirms({ app_firewall: { name: 'a' } }, { app_firewall: { name: 'a', namespace: 'x' }, domains: [] })).toBe(
    true,
  );
  expect(confirms({ app_firewall: { name: 'a' } }, { app_firewall: { name: 'b' } })).toBe(false);
  expect(confirms({ server_url_rules: [{ base_path: '/' }] }, { server_url_rules: [{ base_path: '/x' }] })).toBe(false);
});
