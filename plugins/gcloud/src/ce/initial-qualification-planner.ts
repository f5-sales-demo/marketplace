import { withTerraformSession } from '../../../terraform/src/session-lifetime';
import type { GcpDeploymentSources } from './deployment-review';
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
    const sources = await sourcesFor(structuredClone(intent), signal);
    signal?.throwIfAborted();
    const runtime = await runtimeFor(structuredClone(intent), signal);
    return withTerraformSession(runtime.session, async () => {
      signal?.throwIfAborted();
      const reviewed = await planInitialGcpQualification(runtime, intent, sources, signal);
      await runtime.store.write(`gcp-initial-review-source-${reviewed.review.planHash.slice(7)}.json`, reviewed.record);
      return reviewed;
    });
  };
}
