import { withTerraformSession } from '../../../terraform/src/session-lifetime';
import type { GcpDeploymentSources } from './deployment-review';
import { fingerprint } from './discovery';
import {
  InitialGcpPlanUnavailable,
  initialGcpPlanSources,
  initialGcpPlanStage,
  retainInitialGcpPlanFailure,
} from './initial-plan-diagnostics';
import { assertInitialGcpQualificationScope } from './initial-qualification';
import { type InitialGcpQualificationRuntime, planInitialGcpQualification } from './initial-qualification-plan';
import type { GcpCeEngine, GcpCeIntent } from './types';

interface InitialPlanRequest {
  project: string;
  region: string;
  deploymentName: string;
  platformContext: string;
  engine?: GcpCeEngine;
  intent: GcpCeIntent;
}
interface InitialPlanServices {
  /** Compiled server selection; conversational arguments cannot supply services. */
  sources(intent: GcpCeIntent, signal?: AbortSignal): Promise<GcpDeploymentSources>;
  runtime(intent: GcpCeIntent, signal?: AbortSignal): Promise<InitialGcpQualificationRuntime>;
}

/** Source consumer for the distinct initial review. Actual installed event
 * services and execution/cleanup admission remain separate acceptance gates. */
export function createInitialGcpQualificationPlanner(services: InitialPlanServices) {
  const sourcesFor = services.sources.bind(services);
  const runtimeFor = services.runtime.bind(services);
  return async (input: InitialPlanRequest, signal?: AbortSignal) => {
    const request = structuredClone(input),
      intent = request.intent;
    signal?.throwIfAborted();
    if (request.engine !== 'terraform' || intent?.engine !== 'terraform')
      throw new Error('Initial qualification requires explicitly selecting the owning Terraform engine');
    assertInitialGcpQualificationScope(intent);
    if (
      request.project !== intent.project ||
      request.region !== intent.region ||
      request.deploymentName !== intent.deploymentName ||
      request.platformContext !== intent.platformContext
    )
      throw new Error('Initial qualification request and original owning scope differ');
    const sources = await initialGcpPlanStage(
      'platform-sources',
      () => sourcesFor(structuredClone(intent), signal),
      signal,
    );
    signal?.throwIfAborted();
    const runtime = await initialGcpPlanStage(
      'terraform-runtime',
      () => runtimeFor(structuredClone(intent), signal),
      signal,
    );
    try {
      return await initialGcpPlanStage(
        'session-final-check',
        () =>
          withTerraformSession(runtime.session, async () => {
            signal?.throwIfAborted();
            const reviewed = await initialGcpPlanStage(
              'initial-review',
              () => planInitialGcpQualification(runtime, intent, initialGcpPlanSources(sources), signal),
              signal,
            );
            await initialGcpPlanStage(
              'review-reference',
              () =>
                runtime.store.write(
                  `gcp-initial-review-source-${reviewed.review.planHash.slice(7)}.json`,
                  reviewed.record,
                ),
              signal,
            );
            return reviewed;
          }),
        signal,
      );
    } catch (error) {
      let record: Awaited<ReturnType<typeof retainInitialGcpPlanFailure>>;
      try {
        record = await retainInitialGcpPlanFailure(runtime.store, error, fingerprint(intent));
      } catch (persistence) {
        throw new AggregateError(
          [error, persistence],
          'Original initial plan failure and private evidence persistence failed',
        );
      }
      if (error instanceof InitialGcpPlanUnavailable) error.failureEvidence = record;
      throw error;
    }
  };
}
