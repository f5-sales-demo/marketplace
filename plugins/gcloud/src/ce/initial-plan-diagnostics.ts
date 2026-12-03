import { randomUUID } from 'node:crypto';
import type { CeDeploymentStore, CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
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
  failureEvidence?: CeImmutableRecord;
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

/** Minimal private failure evidence; no source snapshot or execution grant. */
export async function retainInitialGcpPlanFailure(
  store: Pick<CeDeploymentStore, 'owner' | 'writeImmutableBytes'>,
  error: unknown,
  intentFingerprint: string,
  cleanup?: { phase: 'apply' | 'byol-authorization' | 'cleanup-plan' | 'cleanup-apply'; stage?: string },
) {
  const seen = new Set<unknown>();
  let remaining = 12;
  let truncated = false;
  const describe = (value: unknown, depth = 0): unknown => {
    if (depth > 5 || remaining-- <= 0) {
      truncated = true;
      return { omitted: true };
    }
    if (seen.has(value)) return { repeated: true };
    if (value && typeof value === 'object') seen.add(value);
    if (!(value instanceof Error)) {
      if ((typeof value === 'string' && value.length > 4096) || (value !== null && typeof value === 'object'))
        truncated = true;
      return { type: typeof value, ...(typeof value === 'string' ? { message: value.slice(0, 4096) } : {}) };
    }
    if (
      value.message.length > 4096 ||
      value.name.length > 256 ||
      (value instanceof AggregateError && value.errors.length > 8)
    )
      truncated = true;
    const detail = value as Error & { code?: unknown; status?: unknown };
    return {
      name: value.name.slice(0, 256),
      message: value.message.slice(0, 4096),
      ...(typeof detail.code === 'string' && /^[A-Za-z0-9_:-]{1,128}$/.test(detail.code) ? { code: detail.code } : {}),
      ...(Number.isInteger(detail.status) && Number(detail.status) >= 100 && Number(detail.status) <= 599
        ? { status: detail.status }
        : {}),
      ...(value.cause !== undefined ? { cause: describe(value.cause, depth + 1) } : {}),
      ...(value instanceof AggregateError
        ? { errors: value.errors.slice(0, 8).map((item) => describe(item, depth + 1)) }
        : {}),
    };
  };
  const cause = describe(error);
  const evidence = {
    schemaVersion: 1,
    kind:
      cleanup?.phase === 'byol-authorization'
        ? 'original-byol-authorization-failure'
        : cleanup?.phase === 'apply'
          ? 'original-initial-apply-failure'
          : cleanup
            ? 'original-initial-cleanup-failure'
            : 'original-initial-plan-failure',
    ...(cleanup ? { phase: cleanup.phase, ...(cleanup.stage ? { stage: cleanup.stage } : {}) } : {}),
    owner: structuredClone(store.owner),
    intentFingerprint,
    observedAt: new Date().toISOString(),
    cause,
    truncated,
    executionAuthorized: false,
    releaseCondition:
      'Retain minimum original failure until diagnosis/repair and related source/live/release acceptance; release when those receipts supersede it',
  };
  const bytes = Buffer.from(JSON.stringify(evidence));
  if (bytes.length > 65536) throw new Error('Initial private failure exceeds its evidence bound');
  return store.writeImmutableBytes(
    `immutable-initial-${cleanup?.phase === 'byol-authorization' ? 'byol-authorization' : cleanup?.phase === 'apply' ? 'apply' : cleanup ? 'cleanup' : 'plan'}-failure-${randomUUID()}.json`,
    bytes,
  );
}
