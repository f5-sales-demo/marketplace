import { expect, test } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import { PAYLOADS } from '../src/catalog/v3';
import { presentTool } from '../src/presentation';

const options = { expanded: false, isPartial: false };

function tool() {
  return presentTool({ name: 'artex_verify', label: 'Verify XC Protection' }, presentation);
}

test('every tool renders a request scope and a result view', () => {
  const registered = tool();
  expect(registered.presentation.call({ target: 'example.com', suite: 'waf' }, options)).toBeDefined();
  const view = registered.presentation.result(
    { content: [{ type: 'text', text: 'report' }], details: { tool: 'artex_verify', rows: [] } },
    options,
    {},
  );
  expect(JSON.stringify(view)).toContain('report');
});

test('a verification result shows verdict counts, the payload table, and telemetry', () => {
  const payload = PAYLOADS[0];
  const second = PAYLOADS[1];
  if (!payload || !second) throw new Error('missing catalog payloads');
  const view = tool().presentation.result(
    {
      content: [{ type: 'text', text: 'ARTEX verification report' }],
      details: {
        tool: 'artex_verify',
        host: 'example.com',
        suites: ['waf'],
        requestCount: 2,
        baseline: { status: 200, bytes: 500, body: '' },
        rows: [
          {
            payload,
            verdict: 'blocked',
            expected: 'blocked',
            matched: true,
            statuses: [403],
            bytes: 57,
          },
          {
            payload: second,
            verdict: 'passed',
            expected: 'blocked',
            matched: false,
            statuses: [200],
            bytes: 500,
          },
        ],
        telemetry: {
          available: true,
          namespace: 'webapp-api-protection',
          scanned: 2,
          sampled: 2,
          codes: { '200': 1, '403': 1 },
          reasons: { blocked_by_waf: 1 },
        },
      },
    },
    options,
    {},
  );
  const rendered = JSON.stringify(view);
  for (const expected of ['blocked', 'passed', '1/2 met', 'blocked_by_waf', 'Response codes', 'ARTEX verification'])
    expect(rendered).toContain(expected);
  expect(view.expandedEvidence).toBe('provided');
});

test('unavailable telemetry keeps its stated reason in the view', () => {
  const view = tool().presentation.result(
    {
      content: [{ type: 'text', text: 'report' }],
      details: {
        tool: 'artex_verify',
        rows: [],
        telemetry: { available: false, reason: 'XCSH_API_URL is not configured', scanned: 0, sampled: 0 },
      },
    },
    options,
    {},
  );
  expect(JSON.stringify(view)).toContain('XCSH_API_URL is not configured');
});

test('an error result exposes the corrective guidance text', () => {
  const view = tool().presentation.result(
    {
      content: [{ type: 'text', text: 'artex_verify failed: no route' }],
      details: { tool: 'artex_verify' },
      isError: true,
    },
    options,
    {},
  );
  const rendered = JSON.stringify(view);
  expect(rendered).toContain('no route');
  expect(rendered).toContain('Complete corrective guidance');
});

test('the default result view exposes decisive API proof', () => {
  const view = tool().presentation.result(
    {
      content: [{ type: 'text', text: 'report' }],
      details: {
        tool: 'artex_verify',
        rows: [],
        apiEnforcementEvidence: {
          path: '/httpbin/bytes/not-an-int',
          method: 'GET' as const,
          exchangeAt: '2026-12-14T20:08:02Z',
          xcRequestId: 'xc-request-1',
          xcObservedAt: '2026-12-14T20:08:03.847Z',
          responseCode: '403' as const,
          responseDetail: 'oas_error' as const,
          requestStatus: 'OpenAPIViolation' as const,
        },
      },
    },
    options,
    {},
  );
  const rendered = JSON.stringify(view);
  for (const expected of ['API enforcement proof', '/httpbin/bytes/not-an-int', 'oas_error', 'xc-request-1'])
    expect(rendered).toContain(expected);
});
