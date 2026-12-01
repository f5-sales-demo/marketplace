import { GcloudExecError } from '../gcloud/exec';
import type { GcpDeploymentSources } from './deployment-review';
import { GcpTerraformSetupRequired } from './runtime-prerequisites';
import { GcpSiteAccessMappingUnavailable } from './site-access';

export const INITIAL_GCP_PLAN_GUIDANCE = {
  'platform-sources': ['installed and enabled Platform CE service v2'],
  'terraform-runtime': [
    'verified owning Terraform runtime, original campaign access and selected Google ADC environment',
  ],
  prerequisites: ['current GCP policy, image, IAM/quotas, corporate funding policy and exact BYOL authorization'],
  policy: ['current verified GCP automation policy'],
  discovery: ['fresh scoped Google project, image, billing, API and quota discovery'],
  preflight: ['current exact image/license, per-zone IAM/quota/organization and NIC prerequisites'],
  funding: [
    'original approved owner-only corporate funding policy and unchanged identity/organization/billing binding',
  ],
  byol: ['current exact image/license/document BYOL review and owning-intent access/use authorization'],
  'original-inputs': ['unchanged original intent, configuration, provider lock and Platform credential binding'],
  'initial-absences': ['independent absence evidence for every original resource in the21-resource scope'],
  'saved-plan': ['successful original Terraform initialization and saved create-plan inspection'],
  'immutable-review': ['owned private storage and durable original review publication'],
  'review-reference': ['durable original immutable review reference in the owning deployment storage'],
  'initial-review': ['original initial review scope and exclusive lock; preserve existing authorization and failures'],
  'session-final-check': [
    'independent closure of the original Terraform session; preserve all operation and closure failures',
  ],
} as const;
export type InitialGcpPlanStage = keyof typeof INITIAL_GCP_PLAN_GUIDANCE;
export class InitialGcpPlanUnavailable extends Error {
  readonly code = 'initial_plan_prerequisite_unavailable';
  constructor(
    readonly stage: InitialGcpPlanStage,
    original: unknown,
  ) {
    super(`initial_plan_prerequisite_unavailable:${stage}`, { cause: original });
  }
}
/** Keep the original cause private and preserve existing typed prerequisites.
 * This reports a failed stage without retrying, replacing authority or changing engines. */
export async function initialGcpPlanStage<T>(
  stage: InitialGcpPlanStage,
  run: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    signal?.throwIfAborted();
    if (
      error instanceof InitialGcpPlanUnavailable ||
      error instanceof GcpTerraformSetupRequired ||
      error instanceof GcpSiteAccessMappingUnavailable ||
      error instanceof GcloudExecError
    )
      throw error;
    throw new InitialGcpPlanUnavailable(stage, error);
  }
}

/** Bind original server functions once; diagnostics do not substitute facts. */
export function initialGcpPlanSources(sources: GcpDeploymentSources): GcpDeploymentSources {
  const contract = sources.contract.bind(sources),
    policy = sources.policy.bind(sources),
    discovery = sources.discovery.bind(sources),
    preflight = sources.preflight.bind(sources),
    funding = sources.funding.bind(sources),
    byol = sources.byol.bind(sources);
  return {
    contract,
    policy: () => initialGcpPlanStage('policy', policy),
    discovery: (intent, signal) => initialGcpPlanStage('discovery', () => discovery(intent, signal), signal),
    preflight: (intent, signal) => initialGcpPlanStage('preflight', () => preflight(intent, signal), signal),
    funding: (intent, signal) => initialGcpPlanStage('funding', () => funding(intent, signal), signal),
    byol: (intent, receipt, signal) => initialGcpPlanStage('byol', () => byol(intent, receipt, signal), signal),
  };
}
