// Undo a remediation from its receipt: restore the load balancer spec, restore
// the objects that were replaced, delete the objects that were created, then
// re-verify and say whether the pre-change verdicts came back.

import { PAYLOADS } from './catalog/v2';
import type { ArtexClient, FetchLike } from './client';
import { type ConvergenceResult, converge } from './converge';
import type { Environment, SettingsLike } from './env';
import { MASKABLE } from './layers';
import { probeSuite, probeSuites } from './probe';
import { ReceiptStore, type SuiteOutcome, type TouchedObject } from './receipts';
import { confirms } from './rules';
import { parseTarget, runVerification } from './run';
import type { RunStore } from './runs';
import { settleAttribution } from './settle';
import { XcClient, xcContext } from './xc';

export interface RollbackOptions {
  runId: string;
  client: ArtexClient;
  environment: Environment;
  receiptStore?: ReceiptStore;
  runStore?: RunStore;
  xc?: XcClient;
  settings?: SettingsLike;
  fetchImpl?: FetchLike;
  /** Pacing between repeated requests; injected by tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Budget for XC to enforce the restore; defaults to 240 s. */
  convergenceBudgetMs?: number;
  /** Budget for the access log to name the acting layer; defaults to 150 s. */
  attributionBudgetMs?: number;
}

export interface RollbackResult {
  runId: string;
  afterRunId: string;
  namespace: string;
  target: string;
  host: string;
  loadBalancer: { name: string };
  /** True when every suite came back to the verdict recorded before the change. */
  restored: boolean;
  before: SuiteOutcome[];
  after: SuiteOutcome[];
  restoredObjects: string[];
  deletedObjects: string[];
  notes: string[];
  /** Per-suite convergence of the restore, mirrored from remediation. */
  convergence: {
    suite: string;
    probed: boolean;
    converged: boolean;
    attempts: number;
    waitedMs: number;
    observed?: string;
  }[];
  /** The layer named for the after-run, and how long log delivery took. */
  attribution?: { layer?: string; waitedMs: number; timedOut: boolean };
}

function label(object: TouchedObject): string {
  return `${object.resource}/${object.name}`;
}

export async function rollback(options: RollbackOptions): Promise<RollbackResult> {
  const receiptStore = options.receiptStore ?? new ReceiptStore();
  const receipt = receiptStore.load(options.runId);
  const xc =
    options.xc ??
    new XcClient(
      xcContext({ settings: options.settings, environment: options.environment }, options.settings),
      options.fetchImpl ? { fetchImpl: options.fetchImpl } : {},
    );

  const notes: string[] = [];
  const restoredObjects: string[] = [];
  const deletedObjects: string[] = [];

  await xc.replace(receipt.namespace, 'http_loadbalancers', receipt.loadBalancer.name, {
    metadata: {
      ...receipt.loadBalancer.priorMetadata,
      name: receipt.loadBalancer.name,
      namespace: receipt.namespace,
    },
    spec: receipt.loadBalancer.priorSpec,
  });
  const served = await xc.object(receipt.namespace, 'http_loadbalancers', receipt.loadBalancer.name);
  if (!confirms(receipt.loadBalancer.priorSpec, served.spec)) {
    notes.push(`load balancer ${receipt.loadBalancer.name} did not return to the recorded spec exactly`);
  }

  for (const object of receipt.objects) {
    if (object.resource === 'swagger_objects') continue;
    if (object.existedBefore && object.priorSpec) {
      await xc.replace(object.namespace, object.resource, object.name, {
        metadata: { ...(object.priorMetadata ?? {}), name: object.name, namespace: object.namespace },
        spec: object.priorSpec,
      });
      restoredObjects.push(label(object));
    } else if (!object.existedBefore) {
      await xc.delete(object.namespace, object.resource, object.name);
      deletedObjects.push(label(object));
    } else {
      notes.push(`${label(object)} existed before but the receipt holds no prior spec; left unchanged`);
    }
  }

  // Stored objects are versioned, so they are removed after the definitions
  // that reference them are gone.
  for (const object of receipt.objects) {
    if (object.resource !== 'swagger_objects') continue;
    await xc.remove(`${object.path}?force_delete=true`);
    deletedObjects.push(label(object));
  }

  // XC accepts the restore before the data plane enforces it. Probe the suite
  // payload until the remediation's target verdict is gone.
  const { origin } = parseTarget(receipt.target);
  const sleep = options.sleep ?? ((ms: number) => (ms > 0 ? Bun.sleep(ms) : Promise.resolve()));
  const convergence: RollbackResult['convergence'] = [];
  for (const suite of probeSuites(receipt.suites)) {
    let observed: string | undefined;
    const result: ConvergenceResult = await converge({
      policy: { budgetMs: options.convergenceBudgetMs ?? 240_000 },
      sleep,
      probe: async () => {
        const probe = await probeSuite({ client: options.client, origin, suite, sleep });
        observed = probe?.verdict;
        return probe ? !probe.reached : false;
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
  for (const suite of receipt.suites) {
    if (convergence.some((entry) => entry.suite === suite)) continue;
    convergence.push({ suite, probed: false, converged: false, attempts: 0, waitedMs: 0 });
  }

  const suites = receipt.suites;
  const afterRun = await runVerification({
    client: options.client,
    environment: options.environment,
    target: receipt.target,
    payloads: PAYLOADS.filter((payload) => suites.includes(payload.suite)),
    suites,
    namespace: receipt.namespace,
    xcTelemetry: true,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
  if (options.runStore) {
    options.runStore.save({
      ...afterRun,
      savedAt: new Date().toISOString(),
      suiteVerdicts: afterRun.suiteVerdicts,
      namespace: receipt.namespace,
    });
  }

  const settled = await settleAttribution({
    run: afterRun,
    environment: options.environment,
    maskable: receipt.suites.some((suite) => MASKABLE.has(suite)),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.attributionBudgetMs === undefined ? {} : { budgetMs: options.attributionBudgetMs }),
    sleep,
  });
  const after: SuiteOutcome[] = settled.suiteVerdicts.map((verdict) => ({ ...verdict, evidence: 'traffic' }));
  const restored =
    receipt.before.length === after.length &&
    receipt.before.every((recorded, index) => {
      const observed = after[index];
      return observed !== undefined && observed.suite === recorded.suite && observed.verdict === recorded.verdict;
    });
  if (!restored) notes.push('at least one suite did not return to its recorded pre-change verdict');

  return {
    runId: receipt.runId,
    afterRunId: afterRun.runId,
    namespace: receipt.namespace,
    target: receipt.target,
    host: receipt.host,
    loadBalancer: { name: receipt.loadBalancer.name },
    restored,
    before: receipt.before,
    after,
    restoredObjects,
    deletedObjects,
    notes,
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
