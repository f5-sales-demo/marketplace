// After the traffic has run, the remaining wait is log delivery: the block is
// real, but nothing has named the layer yet. Poll the window instead of
// reporting `inconclusive` and leaving the reader to re-read later.

import type { FetchLike } from './client';
import { type AttributionWait, waitForAttribution } from './converge';
import type { Environment } from './env';
import { type Attribution, attributeLayer } from './layers';
import type { RunResult } from './run';
import { collectTelemetry } from './telemetry';
import { type SuiteVerdict, suiteVerdict } from './verify';

export interface SettledRun {
  attribution?: Attribution;
  suiteVerdicts: SuiteVerdict[];
  /** Present only when the run waited for a layer to be named. */
  wait?: AttributionWait;
}

export async function settleAttribution(input: {
  run: RunResult;
  environment: Environment;
  /** True when any suite in the run can be masked by another layer. */
  maskable: boolean;
  fetchImpl?: FetchLike;
  budgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}): Promise<SettledRun> {
  const { run } = input;
  const judge = (attribution: Attribution | undefined): SuiteVerdict[] =>
    run.suites.map((suite) =>
      suiteVerdict(
        suite,
        run.rows
          .filter((row) => row.payload.suite === suite)
          .map((row) => ({ payload: row.payload, verdict: row.verdict, expected: row.expected, matched: row.matched })),
        attribution,
      ),
    );

  // Only a block needs attributing. A restored or served run has no layer to
  // name, so waiting for one would burn the whole budget for nothing.
  const hasBlock = run.rows.some((row) => row.verdict === 'blocked');
  if (!run.telemetry?.available || run.attribution?.layer || !input.maskable || !hasBlock) {
    return {
      ...(run.attribution ? { attribution: run.attribution } : {}),
      suiteVerdicts: judge(run.attribution),
    };
  }

  const read = async (): Promise<Attribution> => {
    const telemetry = await collectTelemetry({
      environment: input.environment,
      host: run.host,
      window: run.telemetry?.window ?? { start: run.startedAt, end: run.finishedAt },
      ...(run.namespace ? { namespace: run.namespace } : {}),
      ...(run.vhName ? { vhName: run.vhName } : {}),
      events: true,
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    });
    return attributeLayer({ reasons: telemetry.reasons, events: telemetry.events?.types ?? {} });
  };

  const wait = await waitForAttribution({
    read,
    ...(input.budgetMs === undefined ? {} : { policy: { budgetMs: input.budgetMs } }),
    ...(input.sleep ? { sleep: input.sleep } : {}),
  });

  return {
    attribution: wait.attribution,
    suiteVerdicts: judge(wait.attribution),
    wait,
  };
}
