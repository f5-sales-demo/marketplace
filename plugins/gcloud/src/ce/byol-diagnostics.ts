import type { CeDeploymentStore, CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { GcloudExecError } from '../gcloud/exec';
import { fingerprint } from './discovery';
import { retainInitialGcpPlanFailure } from './initial-plan-diagnostics';
import type { GcpCeIntent } from './types';

export const GCP_BYOL_AUTHORIZATION_STAGES = ['funding', 'terms-authorization'] as const;
export class GcpByolAuthorizationFailure extends Error {
  constructor(
    readonly stage: (typeof GCP_BYOL_AUTHORIZATION_STAGES)[number],
    original: unknown,
    readonly failureEvidence: CeImmutableRecord,
  ) {
    super('Original BYOL authorization failed', { cause: original });
  }
}
/** Retain the original server-selected failure privately; never retry or grant. */
export async function gcpByolAuthorizationStage<T>(
  store: Pick<CeDeploymentStore, 'owner' | 'writeImmutableBytes'>,
  intent: GcpCeIntent,
  stage: (typeof GCP_BYOL_AUTHORIZATION_STAGES)[number],
  run: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof GcloudExecError || error instanceof GcpByolAuthorizationFailure) throw error;
    let record: CeImmutableRecord;
    try {
      record = await retainInitialGcpPlanFailure(store, error, fingerprint(intent), {
        phase: 'byol-authorization',
        stage,
      });
    } catch (persistence) {
      throw new AggregateError([error, persistence], 'Original BYOL failure and private evidence persistence failed');
    }
    throw new GcpByolAuthorizationFailure(stage, error, record);
  }
}
