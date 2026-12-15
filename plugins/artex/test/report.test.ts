import { expect, test } from 'bun:test';
import { PAYLOADS, type PayloadSpec } from '../src/catalog/v3';
import { renderReport, verdictCounts } from '../src/report';
import type { PayloadRun, RunResult } from '../src/run';

function payload(id: string): PayloadSpec {
  const found = PAYLOADS.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing payload ${id}`);
  return found;
}

function row(id: string, verdict: PayloadRun['verdict'], matched: boolean, exchangeId?: string): PayloadRun {
  const spec = payload(id);
  return {
    payload: spec,
    url: `https://example.com${spec.path}`,
    verdict,
    expected: spec.expected,
    matched,
    samples: [{ status: 403, body: 'Request Rejected', bytes: 16, failed: false }],
    statuses: [403],
    bytes: 16,
    exchangeIds: exchangeId ? [exchangeId] : [],
    ...(exchangeId ? { exchangeId } : {}),
    ...(spec.note ? { note: spec.note } : {}),
  };
}

function result(overrides: Partial<RunResult> = {}): RunResult {
  return {
    runId: '01KCG6XQ4R7Z3W8T2M4N6P8Q0S',
    catalogVersion: '2',
    target: 'https://example.com',
    host: 'example.com',
    suites: ['waf'],
    startedAt: '2026-12-11T00:00:00.000Z',
    finishedAt: '2026-12-11T00:00:05.000Z',
    durationMs: 5000,
    baseline: { status: 200, bytes: 500, body: 'origin' },
    rows: [row('waf-sqli-tautology', 'blocked', true, 'ex-1'), row('waf-ssti', 'passed', false)],
    requestCount: 2,
    suiteVerdicts: [
      {
        suite: 'waf',
        verdict: 'partial',
        matched: 1,
        total: 2,
        actingLayer: 'waf',
        basis: '1 of 2 payloads were blocked',
      },
    ],
    traffic: { available: true, bound: 1, recorded: 2 },
    artexUrl: 'http://127.0.0.1:18787',
    ...overrides,
  };
}

test('the report names the payloads, verdicts, and expectation coverage', () => {
  const markdown = renderReport(result());
  expect(markdown).toContain('# ARTEX verification — example.com');
  expect(markdown).toContain('Run `01KCG6XQ4R7Z3W8T2M4N6P8Q0S` · catalog v2 · suites waf · 2 payloads, 2 requests');
  expect(markdown).toContain('Baseline: HTTP 200, 500 bytes.');
  expect(markdown).toContain('blocked 1 · passed 1');
  expect(markdown).toContain('Expectations met: 1/2.');
  expect(markdown).toContain(
    '| `waf-sqli-tautology` | SQL injection (tautology) | 403 | blocked | blocked | yes | 16 · exchange ex-1 |',
  );
  expect(markdown).toContain('| `waf-ssti` | Server-side template injection | 403 | passed | blocked | no | 16 |');
  expect(markdown).toContain('## Suite verdicts');
  expect(markdown).toContain('| waf | partial | 1/2 | waf | 1 of 2 payloads were blocked |');
  expect(markdown).toContain('Traffic binding: 1 of 2 requests matched');
  expect(markdown).toContain('XC telemetry: not requested.');
  expect(markdown).toContain('ARTEX: http://127.0.0.1:18787');
});

test('unavailable telemetry is stated as ARTEX-only evidence', () => {
  const markdown = renderReport(
    result({
      rows: [row('waf-sqli-tautology', 'blocked', true)],
      telemetry: {
        available: false,
        reason: 'XCSH_API_URL is not configured',
        window: { start: '2026-12-11T00:00:00.000Z', end: '2026-12-11T00:00:05.000Z' },
        scanned: 0,
        sampled: 0,
        codes: {},
        reasons: {},
        undecoded: 0,
      },
    }),
  );
  expect(markdown).toContain('## XC telemetry (access logs, domain `example.com`)');
  expect(markdown).toContain('XC telemetry unavailable: XCSH_API_URL is not configured.');
  expect(markdown).toContain('does not show XC-side handling');
});

test('available telemetry renders the response-code histogram', () => {
  const markdown = renderReport(
    result({
      rows: [row('waf-sqli-tautology', 'blocked', true)],
      telemetry: {
        available: true,
        namespace: 'webapp-api-protection',
        window: { start: '2026-12-11T00:00:00.000Z', end: '2026-12-11T00:00:05.000Z' },
        totalHits: '3',
        scanned: 3,
        sampled: 3,
        codes: { '403': 2, '200': 1 },
        reasons: { blocked_by_waf: 2 },
        undecoded: 1,
        suspicious: { available: true, sampled: 1 },
      },
    }),
  );
  expect(markdown).toContain('Namespace `webapp-api-protection`');
  expect(markdown).toContain('matched 3 of 3 scanned records (window total 3)');
  expect(markdown).toContain('| blocked_by_waf | 2 |');
  expect(markdown).toContain('| 200 | 1 |');
  expect(markdown).toContain('| 403 | 2 |');
  expect(markdown).toContain('1 sampled records carried no readable response code.');
  expect(markdown).toContain('Suspicious-user logs: 1 record(s).');
});

test('a block attributed to another layer is reported as that layer, not a pass', () => {
  const markdown = renderReport(
    result({
      rows: [row('malware-eicar', 'blocked', true)],
      suites: ['malware'],
      suiteVerdicts: [
        {
          suite: 'malware',
          verdict: 'masked',
          matched: 1,
          total: 1,
          actingLayer: 'waf',
          basis: 'telemetry attributes the block to waf, not malware',
        },
      ],
    }),
  );
  expect(markdown).toContain('| malware | masked | 1/1 | waf | telemetry attributes the block to waf, not malware |');
});

test('a stored run from an older catalog still renders', () => {
  const markdown = renderReport({
    ...result(),
    runId: undefined as unknown as string,
    suiteVerdicts: undefined as unknown as RunResult['suiteVerdicts'],
  });
  expect(markdown).toContain('Run `unrecorded`');
  expect(markdown).not.toContain('## Suite verdicts');
});

test('counts cover every verdict exactly once', () => {
  const counts = verdictCounts([row('waf-sqli-tautology', 'blocked', true), row('waf-ssti', 'altered', true)]);
  expect(counts.blocked).toBe(1);
  expect(counts.altered).toBe(1);
  expect(counts.passed).toBe(0);
});

test('the report shows request-specific API proof separately from mixed suite coverage', () => {
  const markdown = renderReport(
    result({
      catalogVersion: '3',
      suites: ['api'],
      rows: [row('api-integer-path-type', 'blocked', true, 'exchange-1')],
      requestCount: 1,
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
    }),
  );
  expect(markdown).toContain('catalog v3');
  expect(markdown).toContain('## API enforcement proof');
  expect(markdown).toContain('oas_error');
  expect(markdown).toContain('OpenAPIViolation');
  expect(markdown).toContain('xc-request-1');
});
