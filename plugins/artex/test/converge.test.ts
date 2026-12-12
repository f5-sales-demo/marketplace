import { expect, test } from 'bun:test';
import { converge, DEFAULT_ATTRIBUTION_BUDGET_MS, waitForAttribution } from '../src/converge';
import type { Attribution } from '../src/layers';

test('the first probe is immediate, so an already-enforced change costs no wait', async () => {
  const sleeps: number[] = [];
  let probes = 0;
  const result = await converge({
    probe: async () => {
      probes += 1;
      return true;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(probes).toBe(1);
  expect(sleeps).toEqual([]);
  expect(result).toMatchObject({ converged: true, attempts: 1, waitedMs: 0 });
});

test('the delay grows until the change is observable, then stops', async () => {
  const sleeps: number[] = [];
  let attempts = 0;
  const result = await converge({
    probe: async () => {
      attempts += 1;
      return attempts === 3;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(sleeps).toEqual([10_000, 16_000]);
  expect(result.converged).toBe(true);
  expect(result.attempts).toBe(3);
  expect(result.waitedMs).toBe(26_000);
  expect(result.steps.map((step) => step.converged)).toEqual([false, false, true]);
});

test('the budget stops the loop and reports that it did not converge', async () => {
  const sleeps: number[] = [];
  const result = await converge({
    probe: async () => false,
    policy: { budgetMs: 40_000, firstDelayMs: 10_000, growth: 1.6, maxDelayMs: 45_000 },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(result.converged).toBe(false);
  expect(sleeps).toEqual([10_000, 16_000]);
  expect(result.waitedMs).toBe(26_000);
});

test('a probe that throws is "not yet", not a failure of the loop', async () => {
  let attempts = 0;
  const result = await converge({
    probe: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('traffic error');
      return true;
    },
    sleep: async () => {},
  });
  expect(result.converged).toBe(true);
  expect(result.attempts).toBe(2);
});

test('attribution returns at once when the log already names the layer', async () => {
  const attribution: Attribution = { layer: 'waf', source: 'access-log', evidence: 'blocked_by_waf', seen: { waf: 1 } };
  const result = await waitForAttribution({ read: async () => attribution, sleep: async () => {} });
  expect(result).toMatchObject({ waitedMs: 0, attempts: 1, timedOut: false });
  expect(result.attribution.layer).toBe('waf');
});

test('attribution polls the window until a layer appears, then stops', async () => {
  let reads = 0;
  const sleeps: number[] = [];
  const result = await waitForAttribution({
    read: async (): Promise<Attribution> => {
      reads += 1;
      return reads >= 2
        ? { layer: 'malware', source: 'access-log', evidence: 'malware_scanner_block', seen: { malware: 1 } }
        : { source: 'none', seen: {} };
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(reads).toBe(2);
  expect(sleeps).toEqual([15_000]);
  expect(result.attribution.layer).toBe('malware');
  expect(result.timedOut).toBe(false);
});

test('attribution gives up on its own budget and says so', async () => {
  const result = await waitForAttribution({
    read: async (): Promise<Attribution> => ({ source: 'none', seen: {} }),
    policy: { budgetMs: 20_000, firstDelayMs: 15_000, maxDelayMs: 30_000 },
    sleep: async () => {},
  });
  expect(result.attribution.layer).toBeUndefined();
  expect(result.timedOut).toBe(true);
  expect(result.waitedMs).toBeLessThanOrEqual(20_000);
  expect(DEFAULT_ATTRIBUTION_BUDGET_MS).toBeGreaterThan(20_000);
});
