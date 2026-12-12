import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeRunId, RUN_ID_PATTERN, RunStore, type StoredRun } from '../src/runs';

function run(runId: string): StoredRun {
  return {
    runId,
    savedAt: '2026-12-12T00:00:00.000Z',
    catalogVersion: '2',
    target: 'https://artex.example.com',
    host: 'artex.example.com',
    suites: ['waf'],
    startedAt: '2026-12-12T00:00:00.000Z',
    finishedAt: '2026-12-12T00:00:01.000Z',
    durationMs: 1000,
    baseline: { status: 200, bytes: 12, body: 'origin' },
    rows: [],
    requestCount: 0,
    suiteVerdicts: [{ suite: 'waf', verdict: 'passed', matched: 0, total: 0, basis: 'nothing measured' }],
    traffic: { available: true, bound: 0, recorded: 0 },
    namespace: 'r-mordasiewicz',
    artexUrl: 'http://127.0.0.1:18787',
  };
}

test('a run id is 26 Crockford base32 characters and sorts by time', () => {
  const early = makeRunId(1_700_000_000_000, new Uint8Array(10));
  const late = makeRunId(1_800_000_000_000, new Uint8Array(10));
  expect(early).toMatch(RUN_ID_PATTERN);
  expect(late).toMatch(RUN_ID_PATTERN);
  expect(early < late).toBe(true);
  expect(early).not.toBe(makeRunId(1_700_000_000_000, new Uint8Array(10).fill(255)));
});

test('a run round-trips through the store', () => {
  const root = mkdtempSync(join(tmpdir(), 'artex-runs-'));
  const store = new RunStore(root);
  const id = makeRunId(1_700_000_000_000, new Uint8Array(10).fill(7));
  const file = store.save(run(id));
  expect(file).toBe(join(root, `${id}.json`));
  const loaded = store.load(id);
  expect(loaded.host).toBe('artex.example.com');
  expect(loaded.suiteVerdicts[0]?.verdict).toBe('passed');
  expect(store.list()).toEqual([id]);
  expect(readdirSync(root)).toEqual([`${id}.json`]);
});

test('an unknown run id is refused by name, not silently empty', () => {
  const root = mkdtempSync(join(tmpdir(), 'artex-runs-'));
  const store = new RunStore(root);
  const missing = makeRunId(1_700_000_000_001, new Uint8Array(10).fill(1));
  expect(() => store.load(missing)).toThrow(new RegExp(`no stored run ${missing}`));
  expect(() => store.load('not-a-run')).toThrow(/is not a run id/);
});
