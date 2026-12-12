// XC accepts a configuration change before the data plane enforces it, and the
// access log that attributes a block arrives after the request. Both are waits,
// not sleeps: poll the observable signal, stop as soon as it is there, and give
// up on a budget so a report can say the change never converged.

import type { Attribution } from './layers';

/** 240 s: two minutes of enforcement plus a minute of log delivery, plus slack. */
export const DEFAULT_CONVERGENCE_BUDGET_MS = 240_000;
/** Attribution is only log delivery, so it settles faster than enforcement. */
export const DEFAULT_ATTRIBUTION_BUDGET_MS = 150_000;

export interface ConvergencePolicy {
  /** Total time the caller is willing to wait. */
  budgetMs: number;
  /** Delay before the first probe. */
  firstDelayMs: number;
  /** Cap for the growing delay between probes. */
  maxDelayMs: number;
  /** Multiplier applied to the delay after each unsuccessful probe. */
  growth: number;
}

export const DEFAULT_POLICY: ConvergencePolicy = {
  budgetMs: DEFAULT_CONVERGENCE_BUDGET_MS,
  firstDelayMs: 10_000,
  maxDelayMs: 45_000,
  growth: 1.6,
};

export interface ConvergenceStep {
  attempt: number;
  /** Milliseconds slept before this probe. */
  delayMs: number;
  /** Milliseconds spent in the loop when the probe returned. */
  elapsedMs: number;
  converged: boolean;
}

export interface ConvergenceResult {
  converged: boolean;
  attempts: number;
  /** Total milliseconds slept, not counting the probe's own duration. */
  waitedMs: number;
  steps: ConvergenceStep[];
}

const defaultSleep = (ms: number): Promise<void> => (ms > 0 ? Bun.sleep(ms) : Promise.resolve());
const defaultNow = (): number => Date.now();

/**
 * Poll `probe` after growing delays until it reports the change has been
 * enforced, or the budget runs out. A probe that throws is treated as "not yet",
 * because a transient API or traffic error is not evidence of convergence.
 */
export async function converge(input: {
  probe: () => Promise<boolean>;
  policy?: Partial<ConvergencePolicy>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<ConvergenceResult> {
  const policy: ConvergencePolicy = { ...DEFAULT_POLICY, ...input.policy };
  const sleep = input.sleep ?? defaultSleep;
  const now = input.now ?? defaultNow;
  const steps: ConvergenceStep[] = [];
  const started = now();
  let delay = 0;
  let waited = 0;

  for (let attempt = 0; attempt < 64; attempt += 1) {
    // The first probe is immediate: a change that is already enforced costs no wait.
    if (attempt > 0 && waited + delay > policy.budgetMs) break;
    if (delay > 0) await sleep(delay);
    waited += delay;
    let converged = false;
    try {
      converged = await input.probe();
    } catch {
      converged = false;
    }
    steps.push({ attempt, delayMs: delay, elapsedMs: now() - started, converged });
    if (converged) return { converged: true, attempts: steps.length, waitedMs: waited, steps };
    if (waited >= policy.budgetMs) break;
    // The immediate probe is followed by the first delay, then growth.
    delay = Math.min(policy.maxDelayMs, delay === 0 ? policy.firstDelayMs : Math.round(delay * policy.growth));
  }

  return { converged: false, attempts: steps.length, waitedMs: waited, steps };
}

export interface AttributionWait {
  attribution: Attribution;
  waitedMs: number;
  attempts: number;
  /** True when the budget expired before any layer was named. */
  timedOut: boolean;
}

/**
 * Poll telemetry until a layer is named. Attribution is a log-delivery wait, so
 * it is polled more often and for less time than enforcement. When the budget
 * expires the last read is returned, which is what lets a report say
 * "unattributed after N s" instead of guessing.
 */
export async function waitForAttribution(input: {
  read: () => Promise<Attribution>;
  policy?: Partial<ConvergencePolicy>;
  sleep?: (ms: number) => Promise<void>;
}): Promise<AttributionWait> {
  const policy: ConvergencePolicy = {
    ...DEFAULT_POLICY,
    budgetMs: DEFAULT_ATTRIBUTION_BUDGET_MS,
    firstDelayMs: 15_000,
    maxDelayMs: 30_000,
    ...input.policy,
  };
  const sleep = input.sleep ?? defaultSleep;
  let delay = Math.max(0, policy.firstDelayMs);
  let waited = 0;
  let attempts = 0;
  let attribution = await input.read();
  attempts += 1;
  if (attribution.layer) return { attribution, waitedMs: 0, attempts, timedOut: false };

  for (let attempt = 0; attempt < 64; attempt += 1) {
    if (waited + delay > policy.budgetMs) break;
    if (delay > 0) await sleep(delay);
    waited += delay;
    attribution = await input.read();
    attempts += 1;
    if (attribution.layer) return { attribution, waitedMs: waited, attempts, timedOut: false };
    if (waited >= policy.budgetMs) break;
    delay = Math.min(policy.maxDelayMs, Math.round(delay * policy.growth) || policy.maxDelayMs);
  }

  return { attribution, waitedMs: waited, attempts, timedOut: !attribution.layer };
}
