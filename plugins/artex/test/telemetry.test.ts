import { expect, test } from 'bun:test';
import {
  buildLogRequest,
  collectTelemetry,
  correlateApiProbe,
  extractResponseCode,
  extractResponseReason,
  LOG_DELIVERY_MARGIN_MS,
  MIN_TELEMETRY_WINDOW_MS,
  recordMatchesHost,
  responseCodeHistogram,
  responseReasonHistogram,
  telemetryWindow,
  undecodedCount,
  virtualHostQuery,
} from '../src/telemetry';
import { at } from './helpers';

const window = { start: '2026-12-11T00:00:00.000Z', end: '2026-12-11T00:10:00.000Z' };

test('a short run is widened to the API minimum without moving the start', () => {
  const start = new Date('2026-12-11T00:00:00.000Z');
  const short = telemetryWindow(start, new Date('2026-12-11T00:00:04.000Z'));
  expect(short.start).toBe(start.toISOString());
  expect(Date.parse(short.end) - start.getTime()).toBe(MIN_TELEMETRY_WINDOW_MS + LOG_DELIVERY_MARGIN_MS);
  const long = telemetryWindow(start, new Date('2026-12-11T00:02:10.000Z'));
  expect(long.end).toBe('2026-12-11T00:04:10.000Z');
});

test('the log request uses the documented matcher and window', () => {
  expect(virtualHostQuery('ai-waf-after.f5-sales-demo.com')).toBe('{vh_name="ai-waf-after.f5-sales-demo.com"}');
  expect(buildLogRequest(window, 500, 'ves-io-http-loadbalancer-ai-waf-after')).toEqual({
    start_time: window.start,
    end_time: window.end,
    query: '{vh_name="ves-io-http-loadbalancer-ai-waf-after"}',
    limit: 500,
    sort: 'DESCENDING',
  });
  expect(buildLogRequest(window)).toEqual({
    start_time: window.start,
    end_time: window.end,
    limit: 500,
    sort: 'DESCENDING',
  });
});

test('response codes are read from objects, JSON strings, and one level below', () => {
  expect(extractResponseCode({ rsp_code: 403 })).toBe('403');
  expect(extractResponseCode({ rsp_code: '429' })).toBe('429');
  expect(extractResponseCode(JSON.stringify({ rsp_code: '403', domain: 'example.com' }))).toBe('403');
  expect(extractResponseCode({ rsp_code_details: { rsp_code: 503 } })).toBe('503');
  expect(extractResponseCode({ response_code: '200' })).toBe('200');
  expect(extractResponseCode({ method: 'GET' })).toBeUndefined();
  expect(extractResponseCode('not a record')).toBeUndefined();
  expect(extractResponseCode('{broken')).toBeUndefined();
});

test('the block reason is reported alongside the code', () => {
  const record = JSON.stringify({ rsp_code: '403', rsp_code_details: 'blocked_by_waf' });
  expect(extractResponseReason(record)).toBe('blocked_by_waf');
  expect(responseReasonHistogram([record, record, { rsp_code: '200' }])).toEqual({ blocked_by_waf: 2 });
});

test('records are matched to the verified host by domain or virtual-host name', () => {
  expect(recordMatchesHost({ domain: 'ai-waf-after.f5-sales-demo.com' }, 'ai-waf-after.f5-sales-demo.com')).toBe(true);
  expect(
    recordMatchesHost(
      JSON.stringify({ authority: 'AI-WAF-AFTER.f5-sales-demo.com:443' }),
      'ai-waf-after.f5-sales-demo.com',
    ),
  ).toBe(true);
  expect(
    recordMatchesHost({ original_authority: 'ai-waf-after.f5-sales-demo.com' }, 'ai-waf-after.f5-sales-demo.com'),
  ).toBe(true);
  expect(
    recordMatchesHost({ vh_name: 'ves-io-http-loadbalancer-ai-waf-after' }, 'ai-waf-after.f5-sales-demo.com'),
  ).toBe(true);
  expect(recordMatchesHost({ domain: 'other.example.com' }, 'ai-waf-after.f5-sales-demo.com')).toBe(false);
  expect(recordMatchesHost('not a record', 'ai-waf-after.f5-sales-demo.com')).toBe(false);
});

test('the histogram counts only decoded records', () => {
  const logs = [{ rsp_code: 403 }, { rsp_code: 403 }, { rsp_code: 200 }, { method: 'GET' }];
  expect(responseCodeHistogram(logs)).toEqual({ '200': 1, '403': 2 });
  expect(undecodedCount(logs)).toBe(1);
});

test('missing tenant configuration degrades with a stated reason', async () => {
  const result = await collectTelemetry({ environment: {}, host: 'example.com', window });
  expect(result.available).toBe(false);
  expect(result.reason).toBe('XCSH_API_URL is not configured');
  expect(result.codes).toEqual({});
  expect(result.window).toEqual(window);
});

test('the namespace comes from the environment unless it is supplied', async () => {
  const partial = await collectTelemetry({
    environment: { XCSH_API_URL: 'https://tenant.example.com/', XCSH_API_TOKEN: 'token' },
    host: 'example.com',
    window,
  });
  expect(partial.available).toBe(false);
  expect(partial.reason).toBe('XCSH_NAMESPACE is not configured');
});

test('a successful query reports the histogram and suspicious-user cross-check', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const host = 'ai-waf-after.f5-sales-demo.com';
  const record = (body: Record<string, unknown>) => JSON.stringify(body);
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init: init ?? {} });
    if (url.endsWith('/access_logs'))
      return new Response(
        JSON.stringify({
          logs: [
            record({ domain: host, rsp_code: '403', rsp_code_details: 'blocked_by_waf' }),
            record({ domain: host, rsp_code: '200' }),
            record({ domain: 'other.example.com', rsp_code: '200' }),
          ],
          total_hits: '3',
        }),
        { status: 200 },
      );
    return new Response(JSON.stringify({ logs: [record({ domain: host, user: 'artex' })], total_hits: '1' }), {
      status: 200,
    });
  };
  const result = await collectTelemetry({
    environment: {
      XCSH_API_URL: 'https://tenant.example.com/',
      XCSH_API_TOKEN: 'token',
      XCSH_NAMESPACE: 'webapp-api-protection',
    },
    host: 'ai-waf-after.f5-sales-demo.com',
    window,
    suspicious: true,
    fetchImpl,
  });
  expect(result.available).toBe(true);
  expect(result.scanned).toBe(3);
  expect(result.sampled).toBe(2);
  expect(result.codes).toEqual({ '200': 1, '403': 1 });
  expect(result.reasons).toEqual({ blocked_by_waf: 1 });
  expect(result.totalHits).toBe('3');
  expect(result.suspicious).toEqual({ available: true, sampled: 1, totalHits: '1' });
  expect(at(calls, 0).url).toBe('https://tenant.example.com/api/data/namespaces/webapp-api-protection/access_logs');
  expect((at(calls, 0).init.headers as Record<string, string>).authorization).toBe('APIToken token');
  expect(at(calls, 1).url).toContain('/app_security/suspicious_user_logs');
  expect(JSON.parse(String(at(calls, 0).init.body))).not.toHaveProperty('query');
});

test('a captured API probe matches only its own OpenAPI violation record', () => {
  const probe = { path: '/httpbin/bytes/not-an-int', method: 'GET' as const, exchangeAt: '2026-12-14T20:08:02Z' };
  const row = {
    domain: 'lab.example',
    method: 'GET',
    req_path: probe.path,
    '@timestamp': '2026-12-14T20:08:03.847Z',
    req_id: 'request-1',
    rsp_code: '403',
    rsp_code_details: 'oas_error',
    oas_req_status: 'OpenAPIViolation',
  };
  expect(correlateApiProbe([JSON.stringify(row)], 'lab.example', probe)).toMatchObject({
    xcRequestId: 'request-1',
    responseDetail: 'oas_error',
  });
  for (const changed of [
    { ...row, domain: 'other.example' },
    { ...row, method: 'POST' },
    { ...row, req_path: '/httpbin/get' },
    { ...row, '@timestamp': '2026-12-14T20:09:03Z' },
    { ...row, rsp_code_details: 'blocked_by_waf' },
    { ...row, oas_req_status: 'Allowed' },
    { ...row, req_id: '' },
  ])
    expect(correlateApiProbe([changed], 'lab.example', probe)).toBeUndefined();
  expect(correlateApiProbe([row, row], 'lab.example', probe)).toBeUndefined();
  expect(correlateApiProbe([row], 'lab.example', { ...probe, exchangeAt: 'invalid' })).toBeUndefined();
});

test('a rejected query degrades with the service message', async () => {
  const result = await collectTelemetry({
    environment: { XCSH_API_URL: 'https://tenant.example.com', XCSH_API_TOKEN: 'token', XCSH_NAMESPACE: 'ns' },
    host: 'example.com',
    window,
    fetchImpl: async () => new Response(JSON.stringify({ message: 'permission denied' }), { status: 403 }),
  });
  expect(result.available).toBe(false);
  expect(result.reason).toContain('permission denied');
});

test('a failed suspicious-user query does not discard the access-log result', async () => {
  const result = await collectTelemetry({
    environment: { XCSH_API_URL: 'https://tenant.example.com', XCSH_API_TOKEN: 'token', XCSH_NAMESPACE: 'ns' },
    host: 'example.com',
    window,
    suspicious: true,
    fetchImpl: async (url) =>
      url.endsWith('/access_logs')
        ? new Response(JSON.stringify({ logs: [{ domain: 'example.com', rsp_code: 200 }] }), { status: 200 })
        : new Response(JSON.stringify({ message: 'unavailable' }), { status: 503 }),
  });
  expect(result.available).toBe(true);
  expect(result.codes).toEqual({ '200': 1 });
  expect(result.suspicious?.available).toBe(false);
  expect(result.suspicious?.reason).toContain('unavailable');
});

test('identical log rows without IDs remain separate observed requests', async () => {
  const result = await collectTelemetry({
    environment: { XCSH_API_URL: 'https://tenant.example.com', XCSH_API_TOKEN: 'token', XCSH_NAMESPACE: 'ns' },
    host: 'example.com',
    window,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          logs: [
            { domain: 'example.com', rsp_code: 403 },
            { domain: 'example.com', rsp_code: 403 },
          ],
          total_hits: '2',
        }),
      ),
  });
  expect(result.scanned).toBe(2);
  expect(result.codes).toEqual({ '403': 2 });
});

test('a saturated XC log window splits until all access and security rows are collected', async () => {
  const calls: string[] = [];
  const result = await collectTelemetry({
    environment: { XCSH_API_URL: 'https://tenant.example.com', XCSH_API_TOKEN: 'token', XCSH_NAMESPACE: 'ns' },
    host: 'example.com',
    window,
    events: true,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(String(init?.body)) as { start_time: string; end_time: string };
      const full = Date.parse(body.end_time) - Date.parse(body.start_time) > 300_000;
      calls.push(url);
      const count = full ? 500 : 300;
      const field = url.endsWith('/events') ? 'events' : 'logs';
      const rows = Array.from({ length: count }, (_, id) => ({
        id: `${body.start_time}-${id}`,
        domain: 'example.com',
        rsp_code: 403,
        sec_event_type: 'waf_sec_event',
      }));
      return new Response(JSON.stringify({ [field]: rows, total_hits: String(full ? 600 : 300) }));
    },
  });
  expect(calls.filter((url) => url.endsWith('/access_logs'))).toHaveLength(3);
  expect(calls.filter((url) => url.endsWith('/events'))).toHaveLength(3);
  expect(result.scanned).toBe(600);
  expect(result.events?.scanned).toBe(600);
  expect(result.incomplete).toBeUndefined();
});
