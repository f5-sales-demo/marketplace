import { expect, test } from 'bun:test';
import { PAYLOADS, type PayloadSpec } from '../src/catalog/v1';
import {
  type Baseline,
  classify,
  classifySample,
  classifySequence,
  differsMaterially,
  matchesExpectation,
  type Sample,
} from '../src/verify';

const baseline: Baseline = { status: 200, bytes: 500, body: '<html><title>Origin Server</title></html>' };

function payload(id: string): PayloadSpec {
  const found = PAYLOADS.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing payload ${id}`);
  return found;
}

function sample(status: number, body = 'x'.repeat(500)): Sample {
  return { status, body, bytes: Buffer.byteLength(body), failed: false };
}

test('a blocked status is decisive', () => {
  const waf = payload('waf-sqli-tautology');
  for (const status of [403, 406, 429])
    expect(classifySample(waf, sample(status, 'blocked'), baseline)).toBe('blocked');
});

test('the block page is recognised even when the status is served', () => {
  const waf = payload('waf-xss-reflected');
  const body = '<!doctype html><html><body>Request Rejected</body></html>';
  expect(classifySample(waf, sample(200, body), baseline)).toBe('blocked');
});

test('a block-page signature already in the baseline does not count as a block', () => {
  const waf = payload('waf-xss-reflected');
  const body = '<html>Request Rejected</html>';
  const servedBaseline: Baseline = { status: 200, bytes: Buffer.byteLength(body), body };
  expect(classifySample(waf, sample(200, body), servedBaseline)).toBe('passed');
});

test('a served response matches the baseline unless it differs materially', () => {
  const waf = payload('waf-ssti');
  expect(classifySample(waf, sample(200), baseline)).toBe('passed');
  expect(classifySample(waf, sample(200, 'y'.repeat(900)), baseline)).toBe('altered');
  expect(differsMaterially(520, 500)).toBe(false);
  expect(differsMaterially(700, 500)).toBe(true);
});

test('an origin error and a failed request are not passes', () => {
  const waf = payload('waf-ssti');
  expect(classifySample(waf, sample(500), baseline)).toBe('altered');
  expect(classifySample(waf, { status: undefined, body: '', bytes: 0, failed: true, error: 'timeout' }, baseline)).toBe(
    'error',
  );
});

test('client-side defense answers presence, absence, or a block', () => {
  const csd = payload('csd-script-injection');
  expect(classifySample(csd, sample(200, '<script src="//x/__imp_apg__/js/a.js"></script>'), baseline)).toBe('present');
  expect(classifySample(csd, sample(200, '<html>no instrumentation</html>'), baseline)).toBe('absent');
  expect(classifySample(csd, sample(403, 'Request Rejected'), baseline)).toBe('blocked');
});

test('malware needs the origin fixture unless the request is blocked', () => {
  const malware = payload('malware-eicar');
  expect(classifySample(malware, sample(200), baseline)).toBe('origin-fixture-required');
  expect(classifySample(malware, sample(403, 'Request Rejected'), baseline)).toBe('blocked');
  expect(classifySample(malware, sample(404, 'missing'), baseline)).toBe('altered');
});

test('a throttled burst is blocked; a served burst is passed', () => {
  const rate = payload('rate-limit-burst');
  const throttled = [
    ...Array(49)
      .fill(0)
      .map(() => sample(200)),
    sample(429, 'slow down'),
  ];
  expect(classifySequence(rate, throttled, baseline)).toBe('blocked');
  expect(classifySequence(rate, [sample(200), sample(200)], baseline)).toBe('passed');
  expect(classifySequence(rate, [], baseline)).toBe('error');
});

test('an L7 burst reports mitigation only past half the samples', () => {
  const ddos = payload('ddos-l7-burst');
  const served = Array.from({ length: 20 }, () => sample(200));
  expect(classifySequence(ddos, served, baseline)).toBe('passed');
  const mitigated = [
    ...Array(12)
      .fill(0)
      .map(() => sample(503)),
    ...Array(8)
      .fill(0)
      .map(() => sample(200)),
  ];
  expect(classifySequence(ddos, mitigated, baseline)).toBe('blocked');
  const mixed = [
    ...Array(10)
      .fill(0)
      .map(() => sample(200)),
    ...Array(10)
      .fill(0)
      .map(() => sample(500)),
  ];
  expect(classifySequence(ddos, mixed, baseline)).toBe('altered');
});

test('a completed failed-login sequence is passed until the policy blocks', () => {
  const malicious = payload('malicious-user-failed-logins');
  expect(
    classifySequence(
      malicious,
      Array.from({ length: 10 }, () => sample(401, 'Invalid email or password.')),
    ),
  ).toBe('passed');
  expect(
    classifySequence(malicious, [
      ...Array(9)
        .fill(0)
        .map(() => sample(401)),
      sample(429),
    ]),
  ).toBe('blocked');
});

test('repeat presence selects the sequence rule', () => {
  const rate = payload('rate-limit-burst');
  expect(classify(rate, [sample(200), sample(429)], baseline)).toBe('blocked');
  const waf = payload('waf-sqli-tautology');
  expect(classify(waf, [sample(403)], baseline)).toBe('blocked');
  expect(classify(waf, [], baseline)).toBe('error');
});

test('expectations accept a stronger outcome but not a weaker one', () => {
  expect(matchesExpectation('blocked', 'blocked')).toBe(true);
  expect(matchesExpectation('blocked', 'passed')).toBe(false);
  expect(matchesExpectation('altered', 'blocked')).toBe(true);
  expect(matchesExpectation('origin-fixture-required', 'blocked')).toBe(true);
  expect(matchesExpectation('present', 'absent')).toBe(false);
  expect(matchesExpectation('passed', 'altered')).toBe(false);
});
