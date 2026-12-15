import { expect, test } from 'bun:test';
import { API_INTEGER_PATH_PROBE_ID, PAYLOADS, type PayloadSpec, SUITE_KEYS } from '../src/catalog/v3';
import type { ArtexClient, ToolObservation, TrafficPage } from '../src/client';
import { parseTarget, payloadUrl, runVerification } from '../src/run';
import { at } from './helpers';

function payload(id: string): PayloadSpec {
  const found = PAYLOADS.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing payload ${id}`);
  return found;
}

interface FakeOptions {
  respond: (exec: { method: string; url: string }, index: number) => ToolObservation;
  exchanges?: TrafficPage['exchanges'];
  enabled?: boolean;
}

function fakeClient(options: FakeOptions): { client: ArtexClient; calls: { method: string; url: string }[] } {
  const calls: { method: string; url: string }[] = [];
  const client = {
    baseUrl: 'http://127.0.0.1:18787',
    async testHttp(exec: { method: string; url: string }) {
      const index = calls.length;
      calls.push(exec);
      return options.respond(exec, index);
    },
    async traffic(): Promise<TrafficPage> {
      return {
        enabled: options.enabled ?? true,
        count: options.exchanges?.length ?? 0,
        total: options.exchanges?.length ?? 0,
        exchanges: options.exchanges ?? [],
      };
    },
  } as unknown as ArtexClient;
  return { client, calls };
}

const served: ToolObservation = { status: 200, body: 'x'.repeat(500), failed: false, raw: '{}' };
const rejected: ToolObservation = { status: 403, body: 'Request Rejected', failed: false, raw: '{}' };

test('a bare host defaults to HTTPS and only web schemes are accepted', () => {
  expect(parseTarget('ai-waf-after.f5-sales-demo.com')).toEqual({
    origin: 'https://ai-waf-after.f5-sales-demo.com',
    host: 'ai-waf-after.f5-sales-demo.com',
  });
  expect(parseTarget('http://127.0.0.1:8080/').origin).toBe('http://127.0.0.1:8080');
  expect(parseTarget('https://example.com:8443/app/').host).toBe('example.com:8443');
  expect(() => parseTarget('ftp://example.com')).toThrow(/http or https/);
  expect(() => parseTarget('   ')).toThrow(/required/);
});

test('the payload URL is the origin plus the catalog path and query', () => {
  expect(payloadUrl('https://example.com', payload('waf-sqli-tautology'))).toBe(
    'https://example.com/?id=1%27%20OR%20%271%27%3D%271',
  );
  expect(payloadUrl('https://example.com', payload('csd-script-injection'))).toBe('https://example.com/csd-demo/');
});

test('a run classifies each payload, binds recorded exchanges, and counts requests', async () => {
  const waf = [payload('waf-sqli-tautology'), payload('waf-ssti')];
  const { client, calls } = fakeClient({
    respond: (exec) => (exec.url.includes('id=1') ? rejected : served),
    exchanges: [
      {
        id: '1796952600-0001',
        ts: '2026-12-11T00:00:01Z',
        host: 'ai-waf-after.f5-sales-demo.com',
        method: 'GET',
        url: 'https://ai-waf-after.f5-sales-demo.com/?id=1%27%20OR%20%271%27%3D%271',
        status: 403,
        content_type: 'text/html',
        resp_len: 16,
      },
      {
        id: '1796952600-0002',
        ts: '2026-12-11T00:00:02Z',
        host: 'ai-waf-after.f5-sales-demo.com',
        method: 'GET',
        url: 'https://ai-waf-after.f5-sales-demo.com/?name=%7B%7B7*7%7D%7D',
        status: 200,
        content_type: 'text/html',
        resp_len: 500,
      },
    ],
  });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://ai-waf-after.f5-sales-demo.com',
    payloads: waf,
    suites: ['waf'],
    xcTelemetry: false,
  });
  expect(calls).toHaveLength(3);
  expect(at(calls, 0).url).toBe('https://ai-waf-after.f5-sales-demo.com/');
  expect(result.rows.map((row) => row.verdict)).toEqual(['blocked', 'passed']);
  expect(result.rows.map((row) => row.matched)).toEqual([true, false]);
  expect(result.rows.map((row) => row.exchangeId)).toEqual(['1796952600-0001', '1796952600-0002']);
  expect(result.rows.map((row) => row.exchangeIds.length)).toEqual([1, 1]);
  expect(result.requestCount).toBe(2);
  expect(result.traffic).toEqual({ available: true, bound: 2, recorded: 2 });
  expect(result.catalogVersion).toMatch(/^\d+$/);
});

test('repeated payloads send every sample and use the sequence rule', async () => {
  const burst: PayloadSpec = {
    id: 'test-burst',
    suite: 'rate_limit',
    attackClass: 'test burst',
    method: 'GET',
    path: '/',
    repeat: { count: 3, intervalMs: 0 },
    expected: 'blocked',
    xcMechanism: 'rate limiter',
  };
  const { client, calls } = fakeClient({ respond: (_exec, index) => (index === 3 ? rejected : served) });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://example.com',
    payloads: [burst],
    suites: ['rate_limit'],
    xcTelemetry: false,
    sleep: async () => {},
  });
  expect(calls).toHaveLength(4);
  expect(at(result.rows, 0).samples).toHaveLength(3);
  expect(at(result.rows, 0).verdict).toBe('blocked');
  expect(at(result.rows, 0).statuses).toEqual([200, 403]);
});

test('each sample of a burst binds its own recorded exchange', async () => {
  const burst: PayloadSpec = {
    id: 'test-bind',
    suite: 'rate_limit',
    attackClass: 'test burst',
    method: 'GET',
    path: '/?probe=bind',
    repeat: { count: 3, intervalMs: 0 },
    expected: 'blocked',
    xcMechanism: 'rate limiter',
  };
  const exchange = (id: string) => ({
    id,
    ts: '2026-12-11T00:00:00Z',
    host: 'example.com',
    method: 'GET',
    url: 'https://example.com/?probe=bind',
    status: 200,
    content_type: 'text/html',
    resp_len: 500,
  });
  const { client } = fakeClient({
    respond: () => served,
    exchanges: [exchange('a'), exchange('b'), exchange('c')],
  });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://example.com',
    payloads: [burst],
    suites: ['rate_limit'],
    xcTelemetry: false,
    sleep: async () => {},
  });
  expect(at(result.rows, 0).exchangeIds).toEqual(['a', 'b', 'c']);
  expect(result.traffic).toEqual({ available: true, bound: 3, recorded: 3 });
});

test('a failed request is an error verdict, not a pass', async () => {
  const { client } = fakeClient({
    respond: (exec) => (exec.url === 'https://example.com/' ? served : { ...served, status: undefined, failed: true }),
  });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://example.com',
    payloads: [payload('waf-ssti')],
    suites: ['waf'],
    xcTelemetry: false,
  });
  expect(at(result.rows, 0).verdict).toBe('error');
  expect(at(result.rows, 0).matched).toBe(false);
});

test('traffic capture being off is reported instead of implied', async () => {
  const { client } = fakeClient({ respond: () => served, enabled: false });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://example.com',
    payloads: [payload('waf-ssti')],
    suites: ['waf'],
    xcTelemetry: false,
  });
  expect(result.traffic.available).toBe(false);
  expect(result.traffic.reason).toContain('disabled');
});

test('telemetry without tenant credentials degrades explicitly', async () => {
  const { client } = fakeClient({ respond: () => served });
  const result = await runVerification({
    client,
    environment: {},
    target: 'https://example.com',
    payloads: [payload('waf-ssti')],
    suites: ['waf'],
    xcTelemetry: true,
  });
  expect(result.telemetry?.available).toBe(false);
  expect(result.telemetry?.reason).toContain('XCSH_API_URL');
});

test('a malicious-user run asks for the suspicious-user cross-check', async () => {
  const calls: string[] = [];
  const fetchImpl = async (url: string): Promise<Response> => {
    calls.push(url);
    return new Response(JSON.stringify({ logs: [], total_hits: '0' }), { status: 200 });
  };
  const { client } = fakeClient({ respond: () => ({ ...served, status: 401, body: 'Invalid email or password.' }) });
  const result = await runVerification({
    client,
    environment: {
      XCSH_API_URL: 'https://tenant.example.com',
      XCSH_API_TOKEN: 'token',
      XCSH_NAMESPACE: 'webapp-api-protection',
    },
    target: 'https://example.com',
    payloads: [payload('malicious-user-failed-logins')],
    suites: ['malicious_user'],
    xcTelemetry: true,
    fetchImpl,
    sleep: async () => {},
  });
  expect(at(result.rows, 0).verdict).toBe('passed');
  expect(result.telemetry?.suspicious?.available).toBe(true);
  expect(calls.some((url) => url.includes('suspicious_user_logs'))).toBe(true);
  expect(result.suites).toEqual(['malicious_user']);
});

test('every suite resolves from the catalog', () => {
  for (const suite of SUITE_KEYS) expect(PAYLOADS.some((entry) => entry.suite === suite)).toBe(true);
});

test('API enforcement proof needs a captured block and its own XC OpenAPI record', async () => {
  const path = '/httpbin/bytes/not-an-int';
  const exchange = {
    id: 'exchange-1',
    ts: '2026-12-14T20:08:02Z',
    host: 'lab.example',
    method: 'GET',
    url: `https://lab.example${path}`,
    status: 403,
    content_type: 'text/plain',
    resp_len: 0,
  };
  const log = {
    domain: 'lab.example',
    method: 'GET',
    req_path: path,
    '@timestamp': '2026-12-14T20:08:03.847Z',
    req_id: 'xc-request-1',
    rsp_code: '403',
    rsp_code_details: 'oas_error',
    oas_req_status: 'OpenAPIViolation',
  };
  let waits = 0;
  const run = async (input: { log?: Record<string, unknown>; capture?: boolean; probeStatus?: number }) => {
    const { client } = fakeClient({
      respond: (exec) =>
        exec.url.endsWith(path)
          ? { status: input.probeStatus ?? 403, body: 'probe response', failed: false, raw: '{}' }
          : served,
      exchanges: input.capture === false ? [] : [exchange],
    });
    return runVerification({
      client,
      environment: {
        XCSH_API_URL: 'https://tenant.example',
        XCSH_API_TOKEN: 'token',
        XCSH_NAMESPACE: 'ns',
      },
      target: 'https://lab.example',
      payloads: [payload(API_INTEGER_PATH_PROBE_ID)],
      suites: ['api'],
      xcTelemetry: true,
      now: () => new Date('2026-12-14T20:08:02Z'),
      sleep: async () => {
        waits += 1;
      },
      fetchImpl: async (url) =>
        new Response(
          JSON.stringify(
            url.endsWith('/access_logs')
              ? { logs: [JSON.stringify(input.log ?? log)], total_hits: '1' }
              : { events: [], total_hits: '0' },
          ),
          { status: 200 },
        ),
    });
  };
  const verified = await run({});
  expect(verified.catalogVersion).toBe('3');
  expect(verified.rows[0]?.verdict).toBe('blocked');
  expect(verified.apiEnforcementEvidence?.xcRequestId).toBe('xc-request-1');
  expect(verified.apiEnforcementEvidence?.responseDetail).toBe('oas_error');
  expect(waits).toBe(0);

  const waf = await run({ log: { ...log, rsp_code_details: 'blocked_by_waf' } });
  expect(waf.apiEnforcementEvidence).toBeUndefined();
  expect(waf.telemetry?.apiProbeLogSeen).toBe(true);
  expect(waits).toBe(0);

  for (const input of [{ log: { ...log, req_path: '/httpbin/get' } }, { capture: false }, { probeStatus: 500 }]) {
    const result = await run(input);
    expect(result.apiEnforcementEvidence).toBeUndefined();
  }
  expect(waits).toBe(24);
});

test('the API probe waits briefly for its own delayed XC access record', async () => {
  const path = '/httpbin/bytes/not-an-int';
  const { client } = fakeClient({
    respond: (exec) => (exec.url.endsWith(path) ? rejected : served),
    exchanges: [
      {
        id: 'exchange-delayed',
        ts: '2026-12-14T20:08:02Z',
        host: 'lab.example',
        method: 'GET',
        url: `https://lab.example${path}`,
        status: 403,
        content_type: 'text/plain',
        resp_len: 0,
      },
    ],
  });
  let accessQueries = 0;
  let waits = 0;
  const result = await runVerification({
    client,
    environment: { XCSH_API_URL: 'https://tenant.example', XCSH_API_TOKEN: 'token', XCSH_NAMESPACE: 'ns' },
    target: 'https://lab.example',
    payloads: [payload(API_INTEGER_PATH_PROBE_ID)],
    suites: ['api'],
    xcTelemetry: true,
    now: () => new Date('2026-12-14T20:08:02Z'),
    sleep: async () => {
      waits += 1;
    },
    fetchImpl: async (url) => {
      if (!url.endsWith('/access_logs'))
        return new Response(JSON.stringify({ events: [], total_hits: '0' }), { status: 200 });
      accessQueries += 1;
      const logs =
        accessQueries === 1
          ? []
          : [
              JSON.stringify({
                domain: 'lab.example',
                method: 'GET',
                req_path: path,
                '@timestamp': '2026-12-14T20:08:03.847Z',
                req_id: 'xc-delayed',
                rsp_code: '403',
                rsp_code_details: 'oas_error',
                oas_req_status: 'OpenAPIViolation',
              }),
            ];
      return new Response(JSON.stringify({ logs, total_hits: String(logs.length) }), { status: 200 });
    },
  });
  expect(accessQueries).toBe(2);
  expect(waits).toBe(1);
  expect(result.apiEnforcementEvidence?.xcRequestId).toBe('xc-delayed');
});
