import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CAMPAIGN_TRAFFIC_PAUSE, CampaignController, CampaignStore, campaignPayloads } from '../src/campaign';
import { API_INTEGER_PATH_PROBE_ID } from '../src/catalog/v3';
import { ArtexClient } from '../src/client';
import type { RunResult } from '../src/run';
import { XcClient } from '../src/xc';
import { createXcStub } from './xc-stub';

const host = 'artex-uat-r20261211a.bankexample.com';
const namespace = 'ns';
const target = `https://${host}`;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'artex-campaign-test-'));
  const store = new CampaignStore(root);
  const xcStub = createXcStub({ namespace, host });
  const xc = new XcClient(
    { apiUrl: 'https://tenant.example', token: 'private', namespace, source: 'context' },
    { fetchImpl: xcStub.fetchImpl },
  );
  let afterEvidence: RunResult['apiEnforcementEvidence'];
  let afterVerdict: RunResult['suiteVerdicts'][number] | undefined;
  let verifyCalls = 0;
  let trafficCount = 0;
  let trafficTimestamp: string | undefined;
  let paused = 0;
  let taskId = 10;
  const created: Record<string, unknown>[] = [];
  const artex = new ArtexClient(
    { url: 'http://artex.example', token: 'private' },
    {
      fetchImpl: async (input, init) => {
        const url = new URL(input);
        const method = init?.method ?? 'GET';
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
        if (url.pathname === '/api/stats') return json({ traffic_enabled: true });
        if (url.pathname === '/api/settings/noise') return json({ profile: 'quiet' });
        if (url.pathname === '/api/tasks' && method === 'POST') {
          created.push(body);
          taskId += 1;
          return json({ id: String(taskId) });
        }
        if (/^\/api\/tasks\/\d+$/.test(url.pathname))
          return json({ id: url.pathname.split('/').at(-1), status: 'running' });
        if (url.pathname.endsWith('/control')) {
          paused += 1;
          return json({ ok: true });
        }
        if (url.pathname.includes('/findings')) return json([]);
        if (url.pathname.endsWith('/outcome')) return json({});
        if (url.pathname.endsWith('/coverage')) return json({ by_type: [] });
        if (url.pathname.startsWith('/api/intercept/task/')) return json({ items: [] });
        if (url.pathname === '/api/llm/records/by-model') return json({ models: [] });
        if (url.pathname === '/api/traffic')
          return json({
            enabled: true,
            count: trafficCount,
            total: trafficCount,
            exchanges: Array.from({ length: trafficCount }, (_, index) => ({
              id: String(index),
              ts: trafficTimestamp ?? new Date().toISOString(),
              host,
              method: 'GET',
              url: `${target}/health`,
              status: 200,
              content_type: 'text/plain',
              resp_len: 2,
            })),
          });
        if (url.pathname === '/api/tools/custom/test')
          return json({ output: JSON.stringify({ status: 200, body: 'OK' }) });
        throw new Error(`unexpected ARTEX route ${method} ${url.pathname}`);
      },
    },
  );
  const options = {
    store,
    telemetry: async () => ({
      available: true,
      window: { start: '', end: '' },
      scanned: 0,
      sampled: 0,
      codes: {},
      reasons: {},
      undecoded: 0,
      events: { available: true, scanned: 0, types: {} },
    }),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          openapi: '3.0.1',
          info: { title: 'lab', version: '1' },
          paths: { '/get': { get: { responses: { 200: { description: 'OK' } } } } },
        }),
      ),
    verify: async () => {
      verifyCalls += 1;
      return {
        runId: '01K00000000000000000000000',
        suiteVerdicts: [
          verifyCalls > 1 && afterVerdict ? afterVerdict : { suite: 'api', verdict: 'passed', basis: 'fixture' },
        ],
        ...(verifyCalls > 1 && afterEvidence ? { apiEnforcementEvidence: afterEvidence } : {}),
      } as unknown as RunResult;
    },
  };
  const controller = (now?: () => Date) =>
    new CampaignController(artex, xc, {}, { ...options, ...(now ? { now } : {}) });
  return {
    root,
    store,
    controller,
    xcStub,
    created,
    get paused() {
      return paused;
    },
    set afterEvidence(value: RunResult['apiEnforcementEvidence']) {
      afterEvidence = value;
    },
    set afterVerdict(value: RunResult['suiteVerdicts'][number]) {
      afterVerdict = value;
    },
    set trafficCount(value: number) {
      trafficCount = value;
    },
    set trafficTimestamp(value: string) {
      trafficTimestamp = value;
    },
  };
}

test('guided API probe requires a reviewed integer-path contract', () => {
  expect(campaignPayloads('api', []).some((item) => item.id === API_INTEGER_PATH_PROBE_ID)).toBe(false);
  const document = {
    name: 'contract',
    prefix: '/httpbin',
    source: `${target}/httpbin/spec.json`,
    document: {
      openapi: '3.0.3',
      info: { title: 'lab' },
      servers: [{ url: target }],
      paths: {
        '/httpbin/bytes/{n}': {
          get: { parameters: [{ name: 'n', in: 'path', required: true, schema: { type: 'integer' } }] },
        },
      },
    },
  };
  expect(campaignPayloads('api', [document]).some((item) => item.id === API_INTEGER_PATH_PROBE_ID)).toBe(true);
  const parameter = document.document.paths['/httpbin/bytes/{n}'].get.parameters[0];
  if (!parameter) throw new Error('missing integer parameter');
  parameter.schema.type = 'string';
  expect(campaignPayloads('api', [document]).some((item) => item.id === API_INTEGER_PATH_PROBE_ID)).toBe(false);
});

test('start binds exact host/LB, target gate, quiet profile, private state and resumes', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess the lab API' });
    expect(campaign.mode).toBe('guided');
    expect(campaign.lb.name).toBe('artex-test-lb');
    expect(f.created[0]?.target_gate).toBe(true);
    expect(f.created[0]?.timeout_seconds).toBe(1_800);
    expect(((f.created[0]?.intercept_rules ?? []) as Record<string, unknown>[])[0]?.pattern).toBe(host);
    expect(statSync(f.store.file(campaign.id)).mode & 0o777).toBe(0o600);
    await expect(f.controller().observe(campaign.id)).resolves.toMatchObject({ campaign: { id: campaign.id } });
    expect(readFileSync(f.store.file(campaign.id), 'utf8')).not.toContain('private');
    expect(f.controller().nextRound(campaign.id, 'Repeat')).rejects.toThrow('operator command');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('observed traffic pause records a partial round and stops ARTEX', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    f.trafficCount = CAMPAIGN_TRAFFIC_PAUSE;
    const observation = await f.controller().observe(campaign.id);
    expect(observation.campaign.status).toBe('paused');
    expect(observation.campaign.rounds[0]?.partial).toContain('observed traffic reached');
    expect(f.paused).toBe(1);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('traffic in the round start second is counted despite ARTEX second-resolution timestamps', async () => {
  const f = fixture();
  const now = () => new Date('2026-12-14T02:04:31.500Z');
  try {
    const campaign = await f.controller(now).start({ target, goal: 'Assess' });
    f.trafficCount = 1;
    f.trafficTimestamp = '2026-12-14T02:04:31Z';
    expect((await f.controller(now).observe(campaign.id)).traffic.observed).toBe(1);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('API proposal maps an authoritative contract and apply rejects XC drift', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    expect(proposal.documents?.[0]?.document.paths['/vampi/get']).toBeDefined();
    expect(f.controller().apply(campaign.id, proposal.id)).rejects.toThrow('operator command');
    f.xcStub.state.lbSpec.disable_bot_defense = { drifted: true };
    expect(f.controller().apply(campaign.id, proposal.id, true)).rejects.toThrow('configuration drift');
    expect(f.xcStub.state.calls.filter((call) => call.method === 'PUT' || call.method === 'POST')).toEqual([]);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('autonomous mode refuses unverified pricing before starting a task', async () => {
  const f = fixture();
  try {
    expect(f.controller().start({ target, goal: 'Assess', mode: 'autonomous' })).rejects.toThrow(
      'verified model pricing',
    );
    expect(f.created).toHaveLength(0);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('reviewed API proposal writes only campaign objects and restores them with a matching receipt', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const before = structuredClone(f.xcStub.state.lbSpec);
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    expect(proposal.afterSpec.api_specification).toMatchObject({
      validation_all_spec_endpoints: {
        fall_through_mode: { fall_through_mode_allow: {} },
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
    const receipt = await f.controller().apply(campaign.id, proposal.id, true);
    expect(receipt.state).toBe('applied');
    expect(receipt.afterRunId).toBeDefined();
    const lbAfter = receipt.lbAfter;
    if (!lbAfter) throw new Error('missing LB write receipt');
    const api = lbAfter.spec?.api_specification as Record<string, unknown>;
    expect((api.api_definition as Record<string, unknown>).tenant).toBe('tenant-test');
    expect(lbAfter.metadata?.labels).toMatchObject({ 'ves.io/api-scope': `ves-io-${proposal.definitionName}` });
    expect(f.xcStub.state.lbSpec.api_specification).toBeDefined();
    expect(f.xcStub.state.objects.has(`api_definitions/${proposal.definitionName}`)).toBe(true);
    const restored = await f.controller().rollback(campaign.id);
    expect(restored.state).toBe('restored');
    expect(f.xcStub.state.lbSpec).toEqual(before);
    expect(f.xcStub.state.lbMetadata.labels).toEqual({});
    expect(f.xcStub.state.objects.has(`api_definitions/${proposal.definitionName}`)).toBe(false);
    expect([...f.xcStub.state.objects.keys()].filter((key) => key.startsWith('swagger_objects/'))).toEqual([]);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('rollback preserves a campaign API definition changed outside derived groups', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    await f.controller().apply(campaign.id, proposal.id, true);
    const definition = f.xcStub.state.objects.get(`api_definitions/${proposal.definitionName}`);
    if (!definition) throw new Error('missing definition');
    definition.spec.swagger_specs = ['https://another.example/spec'];
    await expect(f.controller().rollback(campaign.id)).rejects.toThrow('api_definitions');
    expect(f.store.load(campaign.id).receipt?.state).toBe('drift');
    expect(f.xcStub.state.objects.has(`api_definitions/${proposal.definitionName}`)).toBe(true);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('rollback preserves a campaign API definition with changed group identity', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    await f.controller().apply(campaign.id, proposal.id, true);
    const definition = f.xcStub.state.objects.get(`api_definitions/${proposal.definitionName}`);
    if (!definition) throw new Error('missing definition');
    const groups = definition.spec.api_groups as { name: string }[];
    const firstGroup = groups[0];
    if (!firstGroup) throw new Error('missing API group');
    firstGroup.name = 'external-group';
    await expect(f.controller().rollback(campaign.id)).rejects.toThrow('api_definitions');
    expect(f.store.load(campaign.id).receipt?.state).toBe('drift');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('campaign receipt distinguishes request-specific API proof from mixed suite verdicts', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    f.afterEvidence = {
      path: '/httpbin/bytes/not-an-int',
      method: 'GET',
      exchangeAt: '2026-12-14T20:08:02Z',
      xcRequestId: 'request-1',
      xcObservedAt: '2026-12-14T20:08:03.847Z',
      responseCode: '403',
      responseDetail: 'oas_error',
      requestStatus: 'OpenAPIViolation',
    };
    const receipt = await f.controller().apply(campaign.id, proposal.id, true);
    expect(receipt.state).toBe('applied');
    expect(receipt.afterVerdicts?.[0]?.verdict).toBe('passed');
    expect(receipt.enforcement).toBe('verified');
    expect(receipt.enforcementEvidence?.xcRequestId).toBe('request-1');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('an aggregate API verdict alone cannot verify campaign enforcement', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    f.afterVerdict = {
      suite: 'api',
      verdict: 'blocked',
      actingLayer: 'api',
      matched: 1,
      total: 1,
      basis: 'aggregate XC reason without request-specific proof',
    };
    const receipt = await f.controller().apply(campaign.id, proposal.id, true);
    expect(receipt.afterVerdicts?.[0]?.verdict).toBe('blocked');
    expect(receipt.enforcement).toBe('unverified');
    expect(receipt.enforcementEvidence).toBeUndefined();
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('failed API definition creation restores both exact stored-contract versions', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const before = structuredClone(f.xcStub.state.lbSpec);
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [
        { url: `${target}/httpbin/spec.json`, prefix: '/httpbin' },
        { url: `${target}/vampi/openapi.json`, prefix: '/vampi' },
      ],
    });
    f.xcStub.state.apiDefinitionCreateStatus = 429;
    await expect(f.controller().apply(campaign.id, proposal.id, true)).rejects.toThrow('api_group tenant limit');
    expect(f.store.load(campaign.id).receipt?.state).toBe('restored');
    expect(f.xcStub.state.lbSpec).toEqual(before);
    expect([...f.xcStub.state.objects.keys()].filter((key) => key.startsWith('swagger_objects/'))).toEqual([]);
    expect(f.xcStub.state.objects.has(`api_definitions/${proposal.definitionName}`)).toBe(false);
    for (const document of proposal.documents ?? []) {
      const path = `/api/object_store/namespaces/${namespace}/stored_objects/swagger/${document.name}/v1-26-12-12`;
      expect(f.xcStub.state.calls.some((call) => call.method === 'DELETE' && call.path === path)).toBe(true);
      expect(f.xcStub.state.calls.filter((call) => call.method === 'GET' && call.path === path)).toHaveLength(2);
    }
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('restore fails when XC acknowledges deletion but still serves the contract', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    f.xcStub.state.apiDefinitionCreateStatus = 429;
    f.xcStub.state.swaggerDeleteRetains = true;
    await expect(f.controller().apply(campaign.id, proposal.id, true)).rejects.toThrow('remains after deletion');
    expect(f.store.load(campaign.id).receipt?.state).toBe('restore_failed');
    expect([...f.xcStub.state.objects.keys()].some((key) => key.startsWith('swagger_objects/'))).toBe(true);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('legacy receipt without a Swagger version fails closed', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    await f.controller().apply(campaign.id, proposal.id, true);
    const saved = f.store.load(campaign.id);
    const swagger = saved.receipt?.objects.find((object) => object.kind === 'swagger');
    if (!swagger) throw new Error('missing Swagger receipt');
    delete swagger.version;
    f.store.save(saved);
    await expect(f.controller().rollback(campaign.id)).rejects.toThrow('version');
    expect(f.store.load(campaign.id).receipt?.state).toBe('restore_failed');
    expect([...f.xcStub.state.objects.keys()].some((key) => key.startsWith('swagger_objects/'))).toBe(true);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('rollback stops on a concurrent XC change and preserves the changed object', async () => {
  const f = fixture();
  try {
    const campaign = await f.controller().start({ target, goal: 'Assess' });
    const proposal = await f.controller().propose(campaign.id, {
      kind: 'api',
      reason: 'API coverage gap',
      contracts: [{ url: `${target}/vampi/openapi.json`, prefix: '/vampi' }],
    });
    await f.controller().apply(campaign.id, proposal.id, true);
    f.xcStub.state.lbSpec.round_robin = { external_change: true };
    await expect(f.controller().rollback(campaign.id)).rejects.toThrow('load balancer changed');
    expect(f.xcStub.state.lbSpec.round_robin).toEqual({ external_change: true });
    expect(f.store.load(campaign.id).receipt?.state).toBe('drift');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
