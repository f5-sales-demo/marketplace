// Verify, remediate, re-verify: one call closes the loop for the suites the
// caller names. The receipt is written before the first mutation, so a run that
// is interrupted can still be rolled back.

import { PAYLOADS, type PayloadSpec, type SuiteKey } from './catalog/v2';
import type { ArtexClient, FetchLike } from './client';
import type { Environment, SettingsLike } from './env';
import { type Receipt, ReceiptStore, type SuiteOutcome, type TouchedObject } from './receipts';
import { confirms, names, RULE_GROUPS, RULES, type RuleApplication } from './rules';
import { parseTarget, type RunResult, runVerification } from './run';
import { RunStore, type StoredRun } from './runs';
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
  /** Wait for XC to enforce the change before re-verifying; defaults to 75 s. */
  settleMs?: number;
}

/**
 * XC accepts a configuration change before the data plane enforces it. The
 * campaign measured about a minute from PUT to enforced behaviour, so a
 * re-verification that runs immediately would report the old configuration.
 */
export const DEFAULT_SETTLE_MS = 75_000;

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
  /** Milliseconds the re-verification waited for XC to enforce the change. */
  settleMs: number;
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
      settleMs: 0,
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

  // The data plane enforces a change after the API accepts it.
  const settleMs = failing.length > 0 ? (options.settleMs ?? DEFAULT_SETTLE_MS) : 0;
  if (settleMs > 0) await (options.sleep ?? ((ms: number) => Bun.sleep(ms)))(settleMs);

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

  return {
    runId: first.runId,
    afterRunId: second.runId,
    namespace,
    target: options.target,
    host,
    loadBalancer,
    suites,
    before,
    after: outcomesFrom(second, evidence),
    applied,
    objects,
    receiptPath,
    evidence,
    settleMs,
  };
}
