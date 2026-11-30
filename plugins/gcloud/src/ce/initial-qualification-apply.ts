import { join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import { fundingBinding, type GcpDeploymentSources } from './deployment-review';
import { fingerprint } from './discovery';
import {
  assertInitialGcpQualificationScope,
  collectInitialGcpQualificationPrerequisites,
} from './initial-qualification';
import {
  type InitialGcpQualificationRuntime,
  type planInitialGcpQualification,
  readInitialGcpQualificationBinding,
} from './initial-qualification-plan';
import type { PublicTerraformOwnership } from './terraform-public-ownership';
import { verifyPublicTerraformLiveOwnership } from './terraform-public-teardown';
import { assertGcpTerraformOwnedTransition } from './terraform-teardown';
import type { GcpCeIntent } from './types';

type Review = Awaited<ReturnType<typeof planInitialGcpQualification>>['review'];
export const INITIAL_GCP_AUTHORIZATION = 'immutable-gcp-initial-authorization.json';

/** Read the original immutable review; metadata never substitutes for current runner checks. */
export async function readInitialGcpQualificationReview(
  runtime: Pick<InitialGcpQualificationRuntime, 'store'>,
  intent: GcpCeIntent,
  record: CeImmutableRecord,
  approvedPlanHash: string,
): Promise<Review> {
  const review = JSON.parse((await runtime.store.readImmutableBytes(record)).toString()) as Review;
  const { planHash, ...body } = review;
  if (
    !/^sha256:[a-f0-9]{64}$/.test(approvedPlanHash) ||
    planHash !== approvedPlanHash ||
    planHash !== fingerprint(body) ||
    review.schemaVersion !== 1 ||
    review.kind !== 'initial-gcp-terraform-ha-review' ||
    review.operation !== 'deploy' ||
    review.engine !== 'terraform' ||
    review.approval !== 'required' ||
    review.executionAuthorized !== false ||
    review.publicationQualified !== false ||
    review.intentFingerprint !== fingerprint(intent) ||
    fingerprint(review.scope) !== fingerprint(assertInitialGcpQualificationScope(intent))
  )
    throw new Error('Original reviewed initial qualification approval differs');
  if (review.savedPlan.schemaVersion !== 1) throw new Error('Current original saved-plan schema required');
  assertGcpTerraformOwnedTransition(intent, review.savedPlan, 'deploy', review.scope.inventory.all);
  return review;
}

/** Consume once before submission. Original interruptions/resumes are inspected without replay. */
export async function applyInitialGcpQualification(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  record: CeImmutableRecord,
  approvedPlanHash: string,
  sources: GcpDeploymentSources,
  signal?: AbortSignal,
) {
  intent = structuredClone(intent);
  assertInitialGcpQualificationScope(intent);
  signal?.throwIfAborted();
  const release = await acquireProcessLock(join(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const review = await readInitialGcpQualificationReview(runtime, intent, record, approvedPlanHash);
    let original: unknown;
    try {
      original = await runtime.store.read(INITIAL_GCP_AUTHORIZATION);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (original) {
      const source = (await runtime.store.read('gcp-initial-authorization-source.json')) as CeImmutableRecord;
      if (
        source.name !== INITIAL_GCP_AUTHORIZATION ||
        fingerprint(JSON.parse((await runtime.store.readImmutableBytes(source)).toString())) !== fingerprint(original)
      )
        throw new Error('Original initial authorization source changed');
      const authorization = original as {
        schemaVersion?: number;
        kind?: string;
        planHash?: string;
        intentFingerprint?: string;
        receiptFingerprint?: string;
        bindingFingerprint?: string;
        reviewSourceSha256?: string;
      };
      if (
        authorization.schemaVersion !== 1 ||
        authorization.kind !== 'original-initial-gcp-terraform-ha-authorization' ||
        authorization.planHash !== review.planHash ||
        authorization.intentFingerprint !== fingerprint(intent) ||
        authorization.receiptFingerprint !== fingerprint(review.savedPlan) ||
        authorization.bindingFingerprint !== fingerprint(review.binding) ||
        authorization.reviewSourceSha256 !== record.binding.sha256
      )
        throw new Error('Consumed original initial qualification authorization differs');
      if (!runtime.session.readApplyCheckpoint) throw new Error('Original apply checkpoint inspection required');
      const checkpoint = await runtime.session.readApplyCheckpoint(review.savedPlan);
      if (checkpoint.schemaVersion !== 1 || checkpoint.planSha256 !== review.savedPlan.planSha256)
        throw new Error('Original initial apply checkpoint differs');
      return {
        state: 'original-submission-inspected' as const,
        checkpoint,
        executionSubmitted: false as const,
        resumeRequired: true as const,
        publicationQualified: false as const,
      };
    }
    const age = Date.now() - Date.parse(review.createdAt);
    if (!Number.isFinite(age) || age < 0 || age > 300000)
      throw new Error('Original initial qualification review is stale');
    const current = await collectInitialGcpQualificationPrerequisites(intent, sources, signal);
    const prerequisites = current.prerequisites;
    if (
      fingerprint(prerequisites.boundary.release) !== fingerprint(review.apiRelease) ||
      prerequisites.boundary.fingerprint !== review.contractFingerprint ||
      prerequisites.policy.normalizedSha256 !== review.policyReceipt.normalizedSha256 ||
      fingerprint(fundingBinding(prerequisites.funding)) !== fingerprint(review.funding) ||
      prerequisites.byol.authorizationHash !== review.byolAuthorizationHash
    )
      throw new Error('Current initial qualification prerequisite binding changed');
    if (fingerprint(await readInitialGcpQualificationBinding(runtime, intent)) !== fingerprint(review.binding))
      throw new Error('Current initial qualification input binding changed');
    const empty: PublicTerraformOwnership = {
      schemaVersion: 3,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: '',
      state: { sha256: '', lineage: '', serial: 0 },
      projectionHash: '',
      addresses: [],
      resources: [],
      platform: {},
      complete: false,
    };
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, empty, signal);
    if (fingerprint(absent.sort()) !== fingerprint(review.scope.inventory.all))
      throw new Error('Current complete initial absence inventory differs');
    if (!runtime.session.assertApplyReady || !runtime.session.assertApplied || !runtime.session.readApplyCheckpoint)
      throw new Error('Original installed apply readiness and inspection required');
    await runtime.session.assertApplyReady();
    if (fingerprint(await readInitialGcpQualificationBinding(runtime, intent)) !== fingerprint(review.binding))
      throw new Error('Initial qualification binding changed inside readiness');
    if (Date.now() - Date.parse(review.createdAt) > 300000)
      throw new Error('Initial qualification review became stale during readiness');
    signal?.throwIfAborted();
    const authorization = {
      schemaVersion: 1,
      kind: 'original-initial-gcp-terraform-ha-authorization',
      planHash: review.planHash,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: fingerprint(review.savedPlan),
      bindingFingerprint: fingerprint(review.binding),
      reviewSourceSha256: record.binding.sha256,
      createdAt: new Date().toISOString(),
    };
    const authorizationRecord = await runtime.store.writeImmutableBytes(
      INITIAL_GCP_AUTHORIZATION,
      Buffer.from(JSON.stringify(authorization)),
    );
    await runtime.store.write('gcp-initial-authorization-source.json', authorizationRecord);
    await runtime.session.apply(review.savedPlan, runtime.environment, signal);
    await runtime.session.assertApplied(review.savedPlan);
    return {
      state: 'applied-qualification-pending' as const,
      executionSubmitted: true as const,
      resumeRequired: false as const,
      publicationQualified: false as const,
    };
  } finally {
    await release();
  }
}
