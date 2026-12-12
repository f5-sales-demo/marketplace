// Re-read a stored run. The traffic is not sent again: the rows and the
// window were recorded, so the same window can be re-queried once XC has
// caught up on log delivery.

import type { FetchLike } from './client';
import type { Environment } from './env';
import { attributeLayer, type Attribution } from './layers';
import { collectTelemetry, type TelemetryResult, telemetryWindow } from './telemetry';
import { RunStore, type StoredRun } from './runs';
import { suiteVerdict, type SuiteVerdict } from './verify';

export interface RunResultsOptions {
  runId: string;
  environment: Environment;
  runStore?: RunStore;
  fetchImpl?: FetchLike;
  namespace?: string;
  /** Re-query telemetry over the stored window; defaults to true. */
  telemetry?: boolean;
  timeoutMs?: number;
}

export interface RunResults {
  run: StoredRun;
  telemetry?: TelemetryResult;
  attribution?: Attribution;
  /** Suites re-judged with the telemetry read now. */
  suiteVerdicts: SuiteVerdict[];
  /** True when the store already held no readable telemetry for the window. */
  reread: boolean;
}

export async function readRunResults(options: RunResultsOptions): Promise<RunResults> {
  const store = options.runStore ?? new RunStore();
  const run = store.load(options.runId);
  const window =
    run.telemetry?.window ??
    telemetryWindow(new Date(run.startedAt), new Date(run.finishedAt));

  let telemetry = run.telemetry;
  const reread = options.telemetry !== false;
  if (reread) {
    telemetry = await collectTelemetry({
      environment: options.environment,
      host: run.host,
      window,
      ...((options.namespace ?? run.namespace) ? { namespace: options.namespace ?? run.namespace } : {}),
      ...(run.vhName ? { vhName: run.vhName } : {}),
      suspicious: run.suites.includes('malicious_user'),
      events: true,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
  }

  const attribution = telemetry ? attributeLayer({ reasons: telemetry.reasons, events: telemetry.events?.types ?? {} }) : undefined;
  const suiteVerdicts = run.suites.map((suite) =>
    suiteVerdict(
      suite,
      run.rows
        .filter((row) => row.payload.suite === suite)
        .map((row) => ({ payload: row.payload, verdict: row.verdict, expected: row.expected, matched: row.matched })),
      attribution,
    ),
  );

  return { run, ...(telemetry ? { telemetry } : {}), ...(attribution ? { attribution } : {}), suiteVerdicts, reread };
}
