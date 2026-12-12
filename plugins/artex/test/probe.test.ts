import { expect, test } from 'bun:test';
import { PAYLOADS, SUITE_KEYS, type SuiteKey } from '../src/catalog/v2';
import type { ArtexClient, ToolObservation } from '../src/client';
import { PROBE_PAYLOAD_IDS, probePayload, probeSuite, probeSuites, targetVerdict } from '../src/probe';

const origin = 'https://artex.example.com';

function fake(respond: (url: string) => ToolObservation): { client: ArtexClient; urls: string[] } {
  const urls: string[] = [];
  const client = {
    async testHttp(exec: { url: string }) {
      urls.push(exec.url);
      return exec.url === `${origin}/`
        ? { status: 200, body: 'o'.repeat(500), failed: false, raw: '{}' }
        : respond(exec.url);
    },
  } as unknown as ArtexClient;
  return { client, urls };
}

test('every probe payload exists in the catalog and belongs to its suite', () => {
  for (const suite of Object.keys(PROBE_PAYLOAD_IDS) as SuiteKey[]) {
    const payload = PAYLOADS.find((entry) => entry.id === PROBE_PAYLOAD_IDS[suite]);
    expect(payload).toBeDefined();
    expect(payload?.suite).toBe(suite);
  }
  expect(Object.keys(PROBE_PAYLOAD_IDS).length).toBeGreaterThanOrEqual(7);
});

test('the suites whose signal needs the full burst are not probed', () => {
  expect(probeSuites([...SUITE_KEYS])).toEqual(['waf', 'api', 'bot', 'rate_limit', 'csd', 'malicious_user', 'malware']);
  expect(probeSuites(['ddos_l7'])).toEqual([]);
  expect(probePayload('ddos_l7')).toBeUndefined();
});

test('a template is aimed at a block, except client-side defense insertion', () => {
  expect(targetVerdict('waf')).toBe('blocked');
  expect(targetVerdict('rate_limit')).toBe('blocked');
  expect(targetVerdict('csd')).toBe('present');
});

test('a blocked probe means the template is observable', async () => {
  const { client, urls } = fake(() => ({ status: 403, body: 'Request Rejected', failed: false, raw: '{}' }));
  const result = await probeSuite({ client, origin, suite: 'waf' });
  expect(result).toMatchObject({ suite: 'waf', payload: 'waf-sqli-tautology', verdict: 'blocked', reached: true });
  expect(urls).toHaveLength(2);
  expect(urls[0]).toBe(`${origin}/`);
});

test('a served probe means the change has not reached the data plane', async () => {
  const { client } = fake(() => ({ status: 200, body: 'o'.repeat(500), failed: false, raw: '{}' }));
  const result = await probeSuite({ client, origin, suite: 'waf' });
  expect(result?.verdict).toBe('passed');
  expect(result?.reached).toBe(false);
});

test('the client-side defense probe looks for insertion, not a block', async () => {
  const served = '<html><script src="//x/__imp_apg__/js/a.js"></script></html>';
  const { client } = fake(() => ({ status: 200, body: served, failed: false, raw: '{}' }));
  const result = await probeSuite({ client, origin, suite: 'csd' });
  expect(result?.verdict).toBe('present');
  expect(result?.reached).toBe(true);
});
