import { afterEach, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeRunId, RUN_ID_PATTERN, RunStore, type StoredRun } from '../src/runs';

const taskRoots: string[] = [];
function taskRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'artex-runs-'));
  taskRoots.push(root);
  return root;
}
afterEach(() => {
  for (const root of taskRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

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
  const root = taskRoot();
  const store = new RunStore(root);
  const id = makeRunId(1_700_000_000_000, new Uint8Array(10).fill(7));
  const file = store.save(run(id));
  expect(file).toBe(join(root, `${id}.json`));
  const loaded = store.load(id);
  expect(loaded.host).toBe('artex.example.com');
  expect(loaded.suiteVerdicts[0]?.verdict).toBe('passed');
  expect(store.list()).toEqual([id]);
  expect(readdirSync(root)).toEqual([`${id}.json`]);
  expect(statSync(root).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

test('an unknown run id is refused by name, not silently empty', () => {
  const root = taskRoot();
  const store = new RunStore(root);
  const missing = makeRunId(1_700_000_000_001, new Uint8Array(10).fill(1));
  expect(() => store.load(missing)).toThrow(new RegExp(`no stored run ${missing}`));
  expect(() => store.load('not-a-run')).toThrow(/is not a run id/);
});

test('a permissive existing run is replaced atomically with private evidence', () => {
  const root = taskRoot();
  const store = new RunStore(root);
  const id = makeRunId(1_700_000_000_000, new Uint8Array(10).fill(3));
  const file = store.file(id);
  writeFileSync(file, JSON.stringify(run(id)), { mode: 0o664 });
  chmodSync(file, 0o664);
  chmodSync(root, 0o775);
  const updated = { ...run(id), baseline: { status: 200, bytes: 7, body: 'private' } };
  store.save(updated);
  expect(statSync(root).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(JSON.parse(readFileSync(file, 'utf8')).baseline.body).toBe('private');
  expect(readdirSync(root)).toEqual([`${id}.json`]);
});

test('loading an older run restricts its existing directory', () => {
  const root = taskRoot();
  const store = new RunStore(root);
  const id = makeRunId(1_700_000_000_000, new Uint8Array(10).fill(4));
  writeFileSync(store.file(id), JSON.stringify(run(id)), { mode: 0o664 });
  chmodSync(root, 0o775);
  expect(store.load(id).runId).toBe(id);
  expect(statSync(root).mode & 0o777).toBe(0o700);
});
