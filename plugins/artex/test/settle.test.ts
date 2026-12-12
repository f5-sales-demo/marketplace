import { expect, test } from 'bun:test';
import type { FetchLike } from '../src/client';
import type { RunResult } from '../src/run';
import { settleAttribution } from '../src/settle';

function run(verdict: RunResult['rows'][number]['verdict']): RunResult {
  return {
    runId: '01KCG6XQ4R7Z3W8T2M4N6P8Q0S',
    catalogVersion: '2',
    target: 'https://artex.example.com',
    host: 'artex.example.com',
    suites: ['malware'],
    startedAt: '2026-12-12T00:00:00.000Z',
    finishedAt: '2026-12-12T00:00:01.000Z',
    durationMs: 1000,
    baseline: { status: 200, bytes: 12, body: 'origin' },
    rows: [
      {
        payload: {
          id: 'malware-eicar',
          suite: 'malware',
          attackClass: 'EICAR',
          method: 'POST',
          path: '/',
          expected: 'blocked-prerequisite',
          xcMechanism: 'Malware protection',
        },
        url: 'https://artex.example.com/',
        verdict,
        expected: 'blocked-prerequisite',
        matched: true,
        samples: [],
        statuses: [verdict === 'blocked' ? 403 : 200],
        bytes: 12,
        exchangeIds: [],
      },
    ],
    requestCount: 1,
    suiteVerdicts: [],
    traffic: { available: true, bound: 0, recorded: 0 },
    artexUri: undefined,
    artexUrl: 'http://127.0.0.1:18787',
    telemetry: {
      available: true,
      namespace: 'ns',
      window: { start: '2026-12-12T00:00:00.000Z', end: '2026-12-12T00:02:00.000Z' },
      scanned: 0,
      sampled: 0,
      codes: {},
      reasons: {},
      undecoded: 0,
    },
  } as unknown as RunResult;
}

const fetchWith =
  (detail: string): FetchLike =>
  async (input) => {
    const body = String(input).includes('app_security/events')
      ? { events: [], total_hits: '0' }
      : { logs: [{ domain: 'artex.example.com', rsp_code: 403, rsp_code_details: detail }], total_hits: '1' };
    return new Response(JSON.stringify(body), { status: 200 });
  };

const environment = { XCSH_API_URL: 'https://tenant.example.com', XCSH_API_TOKEN: 't', XCSH_NAMESPACE: 'ns' };

test('a served run does not wait for a layer that cannot exist', async () => {
  const sleeps: number[] = [];
  const settled = await settleAttribution({
    run: run('blocked-prerequisite'),
    environment,
    maskable: true,
    fetchImpl: fetchWith('via_upstream'),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(sleeps).toEqual([]);
  expect(settled.wait).toBeUndefined();
  expect(settled.attribution).toBeUndefined();
  expect(settled.suiteVerdicts[0]?.verdict).toBe('blocked-prerequisite');
});

test('a blocked run waits for the layer and judges with it', async () => {
  const sleeps: number[] = [];
  const settled = await settleAttribution({
    run: run('blocked'),
    environment,
    maskable: true,
    fetchImpl: fetchWith('malware_scanner_block'),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(sleeps).toEqual([]);
  expect(settled.attribution?.layer).toBe('malware');
  expect(settled.wait?.timedOut).toBe(false);
  expect(settled.suiteVerdicts[0]?.verdict).toBe('blocked');
  expect(settled.suiteVerdicts[0]?.actingLayer).toBe('malware');
});
