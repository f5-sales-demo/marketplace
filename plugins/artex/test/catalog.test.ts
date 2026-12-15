import { expect, test } from 'bun:test';
import {
  ALL_SUITES,
  API_INTEGER_PATH_PROBE_ID,
  CATALOG_VERSION,
  PAYLOADS,
  type PayloadSpec,
  requestCount,
  SUITE_KEYS,
  selectedSuites,
  suitePayloads,
} from '../src/catalog/v3';
import { at } from './helpers';

const EXPECTED_VERDICTS = ['blocked', 'passed', 'altered', 'present', 'blocked-prerequisite'];

test('the catalog declares a version and all eight protection layers', () => {
  expect(CATALOG_VERSION).toMatch(/^\d+$/);
  expect(SUITE_KEYS).toHaveLength(8);
  for (const suite of SUITE_KEYS) expect(suitePayloads(suite).length).toBeGreaterThan(0);
});

test('every payload is complete and uniquely identified', () => {
  const ids = new Set<string>();
  for (const payload of PAYLOADS) {
    expect(payload.id).toMatch(/^[a-z0-9-]+$/);
    expect(ids.has(payload.id)).toBe(false);
    ids.add(payload.id);
    expect(SUITE_KEYS).toContain(payload.suite);
    expect(payload.attackClass.length).toBeGreaterThan(3);
    expect(['GET', 'POST', 'PUT']).toContain(payload.method);
    expect(payload.path.startsWith('/')).toBe(true);
    expect(EXPECTED_VERDICTS).toContain(payload.expected);
    expect(payload.xcMechanism.length).toBeGreaterThan(3);
    if (payload.repeat) {
      expect(payload.repeat.count).toBeGreaterThan(1);
      expect(payload.repeat.intervalMs).toBeGreaterThanOrEqual(0);
    }
  }
  expect(ids.size).toBe(PAYLOADS.length);
});

test('the API catalog includes one safe integer-path enforcement probe', () => {
  const probe = PAYLOADS.find((item) => item.id === API_INTEGER_PATH_PROBE_ID);
  expect(probe).toMatchObject({
    suite: 'api',
    method: 'GET',
    path: '/httpbin/bytes/not-an-int',
    expected: 'blocked',
  });
  expect(probe?.body).toBeUndefined();
});

test('burst suites stay demo-scale', () => {
  const total = requestCount(PAYLOADS);
  expect(total).toBeLessThanOrEqual(300);
  for (const payload of PAYLOADS) {
    if (!payload.repeat) continue;
    expect(payload.repeat.count).toBeLessThanOrEqual(200);
    expect(payload.repeat.count * payload.repeat.intervalMs).toBeLessThanOrEqual(20_000);
  }
});

test('the CSD payload carries its insertion markers', () => {
  const csd = suitePayloads('csd');
  expect(csd).toHaveLength(1);
  const payload: PayloadSpec = at(csd, 0);
  expect(payload.csdMarkers).toEqual(expect.arrayContaining(['__imp_apg__']));
  expect(payload.expected).toBe('present');
});

test('suite selection resolves one layer, every layer, and rejects unknown keys', () => {
  expect(selectedSuites('waf')).toEqual(['waf']);
  expect(selectedSuites(ALL_SUITES)).toEqual([...SUITE_KEYS]);
  expect(() => selectedSuites('nope')).toThrow(/unknown suite/);
});
