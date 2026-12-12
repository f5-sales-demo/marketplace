// Verify, remediate, re-verify: one call closes the loop for the suites the
// caller names. The receipt is written before the first mutation, so a run that
// is interrupted can still be rolled back.

import { PAYLOADS, type PayloadSpec, type SuiteKey } from './catalog/v2';
import type { ArtexClient, FetchLike } from './client';
import { type ConvergencePolicy, type ConvergenceResult, converge } from './converge';
import type { Environment, SettingsLike } from './env';
import { MASKABLE } from './layers';
import { probeSuite, probeSuites, targetVerdict } from './probe';
import { type Receipt, ReceiptStore, type SuiteOutcome, type TouchedObject } from './receipts';
import { confirms, names, RULE_GROUPS, RULES, type RuleApplication } from './rules';
import { parseTarget as parseOrigin, parseTarget, type RunResult, runVerification } from './run';
import { RunStore, type StoredRun } from './runs';
import { settleAttribution } from './settle';
import { SATISFIED, type SuiteVerdict } from './verify';
import { resolveLoadBalancer, XcClient, type XcObject, xcContext } from './xc';

export interface RemediateOptions {
  /** ARTEX client, for traffic. */
  client: ArtexClient;
  environment: Environment;
  target: string;
  suites: readonly SuiteKey[];
  namespace?: string;
  /** Extended evidence: an autonomous ARTEX task whose findings name suites. */
  taskId?: string;
  /** Caller-supplied OpenAPI URL for the api suite. */
  specUrl?: string;
  /** false plans the change without writing anything. */
  apply: boolean;
  settings?: SettingsLike;
  fetchImpl?: FetchLike;
  /** Injected XC client, for tests. */
  xc?: XcClient;
  now?: () => Date;
  runStore?: RunStore;
  receiptStore?: ReceiptStore;
  /** Pacing between repeated requests; injected by tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Budget for XC to enforce each applied template; defaults to 240 s. */
  convergenceBudgetMs?: number;
  /** Budget for the access log to name the acting layer; defaults to 150 s. */
  attributionBudgetMs?: number;
}

/**
 * XC accepts a configuration change before the data plane enforces it: the
 * campaign measured about a minute from PUT to enforced behaviour. Rather than
 * sleep a fixed time, the loop probes the suite's own payload until the change
 * is observable, and reports whether it converged inside the budget.
 */
export const DEFAULT_CONVERGENCE_BUDGET_MS = 240_000;

export interface AppliedSuite {
  suite: SuiteKey;
  status: RuleApplication['status'];
  group: string;
  note?: string;
}

export interface RemediateResult {
  runId: string;
  afterRunId: string;
  namespace: string;
  target: string;
  host: string;
  loadBalancer: { name: string; uid?: string };
  suites: SuiteKey[];
  before: SuiteOutcome[];
  after: SuiteOutcome[];
  applied: AppliedSuite[];
  objects: TouchedObject[];
  receiptPath: string;
  evidence: 'traffic' | 'autonomous';
  /** Per-suite convergence: whether the template became observable, and how long it took. */
  convergence: SuiteConvergence[];
  /** The layer named for the after-run, and how long log delivery took. */
  attribution?: { layer?: string; waitedMs: number; timedOut: boolean };
}

export interface SuiteConvergence {
  suite: SuiteKey;
  /** False when the suite has no cheap probe, so convergence is read from the re-verification. */
  probed: boolean;
  converged: boolean;
  attempts: number;
  waitedMs: number;
  /** Verdict the probe saw last. */
  observed?: string;
}

function outcomesFrom(run: RunResult, evidence: SuiteOutcome['evidence']): SuiteOutcome[] {
  return run.suiteVerdicts.map((verdict) => ({ ...verdict, evidence }));
}

function payloadsFor(suites: readonly SuiteKey[]): PayloadSpec[] {
  return PAYLOADS.filter((payload) => suites.includes(payload.suite));
}

/** Suites whose verdict is not a satisfied outcome. */
export function failingSuites(outcomes: readonly SuiteVerdict[]): SuiteKey[] {
  return outcomes.filter((outcome) => !SATISFIED.has(outcome.verdict)).map((outcome) => outcome.suite);
}

const SUITE_KEYWORDS: ReadonlyArray<readonly [RegExp, SuiteKey]> = [
  [/malicious[ _-]?user|\bmud\b|failed[ _-]?login|suspicious[ _-]?user/, 'malicious_user'],
  [/malware|eicar|upload/, 'malware'],
  [/client[ _-]?side|\bcsd\b|javascript[ _-]?insertion/, 'csd'],
  [/bot/, 'bot'],
  [/rate[ _-]?limit|throttl/, 'rate_limit'],
  [/ddos|burst/, 'ddos_l7'],
  [/\bwaf\b|injection|\bxss\b|traversal|firewall/, 'waf'],
  [/\bapi\b|schema|swagger|openapi/, 'api'],
];

/** Map autonomous findings onto suites by keyword, so a task can seed remediation. */
export function suitesFromFindings(findings: readonly unknown[], requested: readonly SuiteKey[]): SuiteKey[] {
  const selected = new Set<SuiteKey>(requested);
  for (const finding of findings) {
    const text = (typeof finding === 'string' ? finding : JSON.stringify(finding ?? '')).toLowerCase();
    for (const [pattern, suite] of SUITE_KEYWORDS) if (pattern.test(text)) selected.add(suite);
  }
  return [...selected].sort((left, right) => left.localeCompare(right));
}

async function verifyOnce(input: {
  client: ArtexClient;
  environment: Environment;
  target: string;
  suites: readonly SuiteKey[];
  namespace: string;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}): Promise<RunResult> {
  return runVerification({
    client: input.client,
    environment: input.environment,
    target: input.target,
    payloads: payloadsFor(input.suites),
    suites: input.suites,
    namespace: input.namespace,
    xcTelemetry: true,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    ...(input.sleep ? { sleep: input.sleep } : {}),
  });
}

function storeRun(store: RunStore, run: RunResult): StoredRun {
  const stored: StoredRun = {
    ...run,
    savedAt: new Date().toISOString(),
    suiteVerdicts: run.suiteVerdicts,
    ...(run.namespace ? { namespace: run.namespace } : {}),
    ...(run.vhName ? { vhName: run.vhName } : {}),
  };
  store.save(stored);
  return stored;
}

/** Replace the load balancer spec and prove the applied fields came back. */
async function writeLoadBalancer(input: {
  xc: XcClient;
  namespace: string;
  name: string;
  metadata: Record<string, unknown>;
  spec: Record<string, unknown>;
  patch: Record<string, unknown>;
}): Promise<XcObject> {
  await input.xc.replace(input.namespace, 'http_loadbalancers', input.name, {
    metadata: { ...input.metadata, name: input.name, namespace: input.namespace },
    spec: input.spec,
  });
  const served = await input.xc.object(input.namespace, 'http_loadbalancers', input.name);
  if (!confirms(input.patch, served.spec)) {
    throw new Error(`load balancer ${input.name} did not store the applied spec`);
  }
  return served;
}

/** The fields a rule set, as a patch, for the post-write confirmation. */
function patchOf(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(after))
    if (JSON.stringify(before[key]) !== JSON.stringify(value)) patch[key] = value;
  return patch;
}

export async function remediate(options: RemediateOptions): Promise<RemediateResult> {
  const xc =
    options.xc ??
    new XcClient(
      xcContext({ settings: options.settings, environment: options.environment }, options.settings),
      options.fetchImpl ? { fetchImpl: options.fetchImpl } : {},
    );
  const namespace = (options.namespace ?? xc.namespace ?? '').trim();
  if (!namespace) throw new Error('namespace is required: pass namespace or apply a context with XCSH_NAMESPACE');

  const { host } = parseTarget(options.target);
  const lb = await resolveLoadBalancer({ client: xc, namespace, host });
  const loadBalancer = {
    name: lb.name,
    ...(typeof lb.object.system_metadata?.uid === 'string' ? { uid: lb.object.system_metadata.uid } : {}),
  };

  const runStore = options.runStore ?? new RunStore();
  const receiptStore = options.receiptStore ?? new ReceiptStore();

  const suites = [...options.suites];
  const evidence: RemediateResult['evidence'] = options.taskId ? 'autonomous' : 'traffic';
  const first = await verifyOnce({
    client: options.client,
    environment: options.environment,
    target: options.target,
    suites,
    namespace,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
  storeRun(runStore, first);
  const before = outcomesFrom(first, evidence);
  const failing = failingSuites(first.suiteVerdicts);
  const suiteNames = names(host);
  const priorSpec = (lb.object.spec ?? {}) as Record<string, unknown>;

  if (!options.apply) {
    const applied: AppliedSuite[] = failing.map((suite) => ({
      suite,
      status: 'applied',
      group: RULE_GROUPS[suite],
      note: 'planned only; apply=true writes it',
    }));
    return {
      runId: first.runId,
      afterRunId: first.runId,
      namespace,
      target: options.target,
      host,
      loadBalancer,
      suites,
      before,
      after: before,
      applied,
      objects: [],
      receiptPath: '',
      evidence,
      convergence: [],
    };
  }

  const receipt: Receipt = {
    version: 1,
    runId: first.runId,
    createdAt: new Date().toISOString(),
    namespace,
    target: options.target,
    host,
    loadBalancer: {
      name: lb.name,
      ...(loadBalancer.uid ? { uid: loadBalancer.uid } : {}),
      path: xc.configPath(namespace, 'http_loadbalancers', lb.name),
      priorSpec,
      priorMetadata: (lb.object.metadata ?? {}) as Record<string, unknown>,
    },
    objects: [],
    suites,
    before,
  };
  const receiptPath = receiptStore.save(receipt);

  const applied: AppliedSuite[] = [];
  const objects: TouchedObject[] = [];
  for (const suite of failing) {
    // Re-read first: replacement is whole-object, and another step may have
    // changed the object since the previous template was applied.
    const current = await xc.object(namespace, 'http_loadbalancers', lb.name);
    const currentSpec = (current.spec ?? {}) as Record<string, unknown>;
    const working = JSON.parse(JSON.stringify(currentSpec)) as Record<string, unknown>;
    const outcome = await RULES[suite]({
      suite,
      namespace,
      host,
      spec: working,
      xc,
      names: suiteNames,
      payloads: payloadsFor([suite]),
      ...(options.specUrl ? { specUrl: options.specUrl } : {}),
    });
    objects.push(...outcome.objects);
    if (outcome.status === 'blocked-prerequisite') {
      applied.push({
        suite,
        status: outcome.status,
        group: RULE_GROUPS[suite],
        ...(outcome.note ? { note: outcome.note } : {}),
      });
      continue;
    }
    if (JSON.stringify(outcome.spec) !== JSON.stringify(currentSpec)) {
      const patch = patchOf(currentSpec, outcome.spec);
      await writeLoadBalancer({
        xc,
        namespace,
        name: lb.name,
        metadata: (current.metadata ?? {}) as Record<string, unknown>,
        spec: outcome.spec,
        patch,
      });
    }
    applied.push({
      suite,
      status: outcome.status,
      group: RULE_GROUPS[suite],
      ...(outcome.note ? { note: outcome.note } : {}),
    });
    receipt.objects = objects;
    receiptStore.save(receipt);
  }

  // The data plane enforces a change after the API accepts it. Probe each
  // applied suite's own payload until the template is observable, instead of
  // sleeping a fixed time and hoping.
  const { origin } = parseOrigin(options.target);
  const sleep = options.sleep ?? ((ms: number) => (ms > 0 ? Bun.sleep(ms) : Promise.resolve()));
  const convergence: SuiteConvergence[] = [];
  const probeable = probeSuites(applied.map((entry) => entry.suite).filter((suite) => suite !== undefined));
  for (const suite of probeable) {
    let observed: string | undefined;
    const policy: Partial<ConvergencePolicy> = {
      budgetMs: options.convergenceBudgetMs ?? DEFAULT_CONVERGENCE_BUDGET_MS,
    };
    const result: ConvergenceResult = await converge({
      policy,
      sleep,
      probe: async () => {
        const probe = await probeSuite({ client: options.client, origin, suite, sleep });
        observed = probe?.verdict;
        return probe?.reached ?? false;
      },
    });
    convergence.push({
      suite,
      probed: true,
      converged: result.converged,
      attempts: result.attempts,
      waitedMs: result.waitedMs,
      ...(observed ? { observed } : {}),
    });
  }
  for (const entry of applied) {
    if (probeable.includes(entry.suite)) continue;
    convergence.push({ suite: entry.suite, probed: false, converged: false, attempts: 0, waitedMs: 0 });
  }

  const second = await verifyOnce({
    client: options.client,
    environment: options.environment,
    target: options.target,
    suites,
    namespace,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
  storeRun(runStore, second);

  // Log delivery names the layer after the block. Wait for it when a suite can
  // be masked, so the loop reports `masked` or `blocked` with a layer instead of
  // `inconclusive` and a note to re-read later.
  const settled = await settleAttribution({
    run: second,
    environment: options.environment,
    maskable: suites.some((suite) => MASKABLE.has(suite)),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.attributionBudgetMs === undefined ? {} : { budgetMs: options.attributionBudgetMs }),
    sleep,
  });
  const after: SuiteOutcome[] = settled.suiteVerdicts.map((verdict) => ({ ...verdict, evidence }));

  return {
    runId: first.runId,
    afterRunId: second.runId,
    namespace,
    target: options.target,
    host,
    loadBalancer,
    suites,
    before,
    after,
    applied,
    objects,
    receiptPath,
    evidence,
    convergence,
    ...(settled.attribution
      ? {
          attribution: {
            ...(settled.attribution.layer ? { layer: settled.attribution.layer } : {}),
            waitedMs: settled.wait?.waitedMs ?? 0,
            timedOut: settled.wait?.timedOut ?? false,
          },
        }
      : {}),
  };
}
