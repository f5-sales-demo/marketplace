import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ArtexClient, FetchLike, ToolObservation } from '../src/client';
import { type Receipt, ReceiptStore } from '../src/receipts';
import { remediate } from '../src/remediate';
import { rollback } from '../src/rollback';
import { RunStore } from '../src/runs';
import { createXcStub, type StubState } from './xc-stub';

const namespace = 'r-mordasiewicz';
const host = 'artex-uat-r20261211a.bankexample.com';
const target = `https://${host}`;
const lbName = 'artex-uat-r20261211a-lb';

const served: ToolObservation = { status: 200, body: 'o'.repeat(500), failed: false, raw: '{}' };
const rejected: ToolObservation = { status: 403, body: 'Request Rejected', failed: false, raw: '{}' };

/** ARTEX stand-in whose answers follow the load balancer's current configuration. */
function artexClient(state: () => StubState): ArtexClient {
  const defended = (): boolean => {
    const spec = state().lbSpec;
    return Boolean(spec.app_firewall) || Boolean(spec.api_rate_limit) || Boolean(spec.bot_defense);
  };
  return {
    baseUrl: 'http://127.0.0.1:18787',
    async testHttp(exec: { method: string; url: string }): Promise<ToolObservation> {
      // The baseline is the one GET of the bare origin; every payload carries
      // its own path or query.
      if (exec.method === 'GET' && exec.url === `${target}/`) return served;
      return defended() ? rejected : served;
    },
    async traffic() {
      return { enabled: true, count: 0, total: 0, exchanges: [] };
    },
  } as unknown as ArtexClient;
}

function stores() {
  const root = mkdtempSync(join(tmpdir(), 'artex-loop-'));
  return { runStore: new RunStore(join(root, 'runs')), receiptStore: new ReceiptStore(join(root, 'receipts')) };
}

const environment = {
  XCSH_API_URL: 'https://tenant.example.com',
  XCSH_API_TOKEN: 'token',
  XCSH_NAMESPACE: namespace,
};

test('verify, remediate, re-verify flips the verdict and records a receipt first', async () => {
  const { fetchImpl, state } = createXcStub({ namespace, host, lbName, reasons: { blocked_by_waf: 2 } });
  const { runStore, receiptStore } = stores();
  const client = artexClient(() => state);

  // The receipt must already exist when the first mutation arrives.
  let receiptAtFirstWrite: boolean | undefined;
  const observed: FetchLike = async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    if (
      method !== 'GET' &&
      receiptAtFirstWrite === undefined &&
      new URL(input).pathname.includes('/http_loadbalancers/')
    ) {
      receiptAtFirstWrite = readdirSync(receiptStore.path).length > 0;
    }
    return fetchImpl(input, init);
  };

  const result = await remediate({
    client,
    environment,
    target,
    suites: ['waf'],
    apply: true,
    convergenceBudgetMs: 0,
    attributionBudgetMs: 0,
    fetchImpl: observed,
    runStore,
    receiptStore,
  });

  expect(result.before.map((entry) => entry.verdict)).toEqual(['passed']);
  expect(result.after.map((entry) => entry.verdict)).toEqual(['blocked']);
  expect(result.after[0]?.actingLayer).toBe('waf');
  expect(result.applied).toHaveLength(1);
  expect(result.applied[0]?.suite).toBe('waf');
  expect(result.applied[0]?.status).toBe('applied');
  expect(receiptAtFirstWrite).toBe(true);

  const lbPut = state.calls.find(
    (call) => call.method === 'PUT' && call.path.includes(`/http_loadbalancers/${lbName}`),
  );
  const body = lbPut?.body as { metadata: Record<string, unknown>; spec: Record<string, unknown> };
  expect(body.spec.app_firewall).toEqual({
    name: 'artex-waf-artex-uat-r20261211a-bankexample-com',
    namespace,
  });
  expect('disable_waf' in body.spec).toBe(false);
  // Replacement is whole-object: the fields the caller did not change are carried.
  expect(body.spec.domains).toEqual([host]);
  expect(body.spec.https_auto_cert).toBeDefined();
  expect(body.metadata.description).toBe('stub load balancer');

  const receipt = receiptStore.load(result.runId) as Receipt;
  expect(receipt.loadBalancer.priorSpec.disable_waf).toEqual({});
  expect(receipt.loadBalancer.name).toBe(lbName);
  expect(receipt.before[0]?.verdict).toBe('passed');
  expect(receipt.objects.map((object) => object.resource)).toEqual(['app_firewalls']);
  expect(runStore.list()).toHaveLength(2);
  expect(result.runId).not.toBe(result.afterRunId);

  const rolled = await rollback({
    runId: result.runId,
    client,
    environment,
    receiptStore,
    runStore,
    fetchImpl,
    convergenceBudgetMs: 0,
    attributionBudgetMs: 0,
  });
  expect(rolled.restored).toBe(true);
  expect(rolled.after.map((entry) => entry.verdict)).toEqual(['passed']);
  expect(rolled.deletedObjects).toEqual(['app_firewalls/artex-waf-artex-uat-r20261211a-bankexample-com']);
  expect(state.lbSpec).toEqual(receipt.loadBalancer.priorSpec);
  expect(state.objects.has('app_firewalls/artex-waf-artex-uat-r20261211a-bankexample-com')).toBe(false);
});

test('a remediation of several suites writes one whole-object replacement each', async () => {
  const { fetchImpl, state } = createXcStub({ namespace, host, lbName, reasons: { blocked_by_waf: 4 } });
  const { runStore, receiptStore } = stores();

  const result = await remediate({
    client: artexClient(() => state),
    environment,
    target,
    suites: ['rate_limit', 'bot'],
    apply: true,
    convergenceBudgetMs: 0,
    attributionBudgetMs: 0,
    fetchImpl,
    runStore,
    receiptStore,
    sleep: async () => {},
  });

  expect(result.applied.map((entry) => entry.suite)).toEqual(['rate_limit', 'bot']);
  const puts = state.calls.filter(
    (call) => call.method === 'PUT' && call.path.includes(`/http_loadbalancers/${lbName}`),
  );
  expect(puts).toHaveLength(2);
  const first = puts[0]?.body as { spec: Record<string, unknown> };
  const last = puts[1]?.body as { spec: Record<string, unknown> };
  expect(first.spec.api_rate_limit).toEqual({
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
  expect('disable_rate_limit' in first.spec).toBe(false);
  // The second replacement still carries the first suite's change.
  expect(last.spec.api_rate_limit).toEqual(first.spec.api_rate_limit);
  expect((last.spec.bot_defense as Record<string, unknown>).regional_endpoint).toBe('US');
  expect('disable_bot_defense' in last.spec).toBe(false);
});

test('the api suite stores the document before it references it', async () => {
  const { fetchImpl, state } = createXcStub({ namespace, host, lbName, reasons: { api_sec_event: 1 } });
  const { runStore, receiptStore } = stores();

  const result = await remediate({
    client: artexClient(() => state),
    environment,
    target,
    suites: ['api'],
    apply: true,
    convergenceBudgetMs: 0,
    attributionBudgetMs: 0,
    fetchImpl,
    runStore,
    receiptStore,
  });

  const writes = state.calls.filter((call) => call.method !== 'GET');
  const stored = writes.findIndex((call) => call.path.includes('/stored_objects/swagger/'));
  const definition = writes.findIndex((call) => call.path.includes('/api_definitions'));
  const loadBalancer = writes.findIndex((call) => call.path.includes(`/http_loadbalancers/${lbName}`));
  expect(stored).toBeGreaterThanOrEqual(0);
  expect(stored).toBeLessThan(definition);
  expect(definition).toBeLessThan(loadBalancer);

  const lbPut = writes[loadBalancer]?.body as { spec: Record<string, unknown> };
  expect(lbPut.spec.api_specification).toEqual({
    api_definition: { name: 'artex-api-artex-uat-r20261211a-bankexample-com', namespace },
    validation_all_spec_endpoints: {
      settings: { validation_mode: { validation_mode_active: { enforcement_block: {} } } },
    },
  });
  const receipt = receiptStore.load(result.runId) as Receipt;
  expect(receipt.objects.map((object) => object.resource)).toEqual(['swagger_objects', 'api_definitions']);
});

test('convergence probes the suite payload instead of sleeping a fixed time', async () => {
  const { fetchImpl, state } = createXcStub({ namespace, host, lbName, reasons: { blocked_by_waf: 2 } });
  const { runStore, receiptStore } = stores();
  const waits: number[] = [];

  const result = await remediate({
    client: artexClient(() => state),
    environment,
    target,
    suites: ['waf'],
    apply: true,
    convergenceBudgetMs: 40_000,
    attributionBudgetMs: 20_000,
    sleep: async (ms) => {
      waits.push(ms);
    },
    fetchImpl,
    runStore,
    receiptStore,
  });

  // The first probe is immediate; the change is already observable, so no wait.
  expect(waits).toEqual([]);
  expect(result.convergence).toHaveLength(1);
  expect(result.convergence[0]).toMatchObject({ suite: 'waf', probed: true, converged: true, attempts: 1 });
  expect(result.convergence[0]?.observed).toBe('blocked');
  expect(result.after[0]?.verdict).toBe('blocked');
  expect(result.after[0]?.actingLayer).toBe('waf');
  expect(result.attribution).toEqual({ layer: 'waf', waitedMs: 0, timedOut: false });
});

test('a plan writes nothing and keeps the run id as the after run', async () => {
  const { fetchImpl, state } = createXcStub({ namespace, host, lbName });
  const { runStore, receiptStore } = stores();

  const result = await remediate({
    client: artexClient(() => state),
    environment,
    target,
    suites: ['waf'],
    apply: false,
    convergenceBudgetMs: 0,
    attributionBudgetMs: 0,
    fetchImpl,
    runStore,
    receiptStore,
  });

  const configurationWrites = state.calls.filter(
    (call) =>
      call.method !== 'GET' && (call.path.startsWith('/api/config/') || call.path.startsWith('/api/object_store/')),
  );
  expect(configurationWrites).toEqual([]);
  expect(result.receiptPath).toBe('');
  expect(result.applied[0]?.note).toContain('planned only');
  expect(result.runId).toBe(result.afterRunId);
  expect(existsSync(join(receiptStore.path, `${result.runId}.json`))).toBe(false);
  expect(runStore.list()).toHaveLength(1);
});

test('rollback without a receipt is refused by name', async () => {
  const { fetchImpl } = createXcStub({ namespace, host, lbName });
  const { runStore, receiptStore } = stores();
  await expect(
    rollback({
      runId: '01KCG6XQ4R7Z3W8T2M4N6P8Q0S',
      client: artexClient(() => ({ lbSpec: {}, objects: new Map(), calls: [], protectedDomainExists: false })),
      environment,
      receiptStore,
      runStore,
      fetchImpl,
      convergenceBudgetMs: 0,
      attributionBudgetMs: 0,
    }),
  ).rejects.toThrow(/no receipt for run/);
});
