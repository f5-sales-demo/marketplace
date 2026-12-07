import { join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import type { PlanReceipt } from '../../../terraform/src/runner';
import { assertGcpTeardownPolicyFresh } from './deployment-teardown';
import { fingerprint } from './discovery';
import { type InitialGcpCleanupOrigin, readInitialGcpCleanupOrigin } from './initial-qualification-cleanup-origin';
import type { InitialGcpQualificationRuntime } from './initial-qualification-plan';
import type { GcpPolicyReceipt } from './policy';
import { publicTerraformContextHash } from './terraform-context';
import {
  assertGcpFinalDestroy,
  projectGcpTerraformDestroy,
  readStableGcpTerraformState,
  verifyPublicTerraformLiveOwnership,
} from './terraform-public-teardown';
import type { GcpCeIntent } from './types';

async function source(runtime: InitialGcpQualificationRuntime, intent: GcpCeIntent, origin: InitialGcpCleanupOrigin) {
  const proof = await readInitialGcpCleanupOrigin(origin, intent);
  await runtime.store.verify();
  if (
    runtime.store.directory !== proof.storageDirectory ||
    publicTerraformContextHash(intent, runtime.environment.XCSH_API_URL) !== proof.contextHash ||
    !runtime.environment.XCSH_API_TOKEN
  )
    throw new Error('Original initial cleanup storage or selected context differs');
  return proof;
}
async function optional<T>(runtime: InitialGcpQualificationRuntime, name: string): Promise<T | undefined> {
  try {
    return (await runtime.store.read(name)) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
function bindReceipt(original: PlanReceipt, current: PlanReceipt) {
  if (
    current.schemaVersion !== 1 ||
    current.engine !== 'terraform' ||
    current.operation !== 'destroy' ||
    current.deploymentId !== original.deploymentId ||
    current.configurationSha256 !== original.configurationSha256 ||
    current.providerLockSha256 !== original.providerLockSha256 ||
    current.backendIdentity !== original.backendIdentity
  )
    throw new Error('Initial cleanup original saved-plan binding differs');
}

/** Initial qualification cleanup has a distinct reviewed delete-only scope.
 * It never issues a public lifecycle receipt or requires registration/health. */
export async function planInitialGcpQualificationCleanup(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  origin: InitialGcpCleanupOrigin,
  policy: GcpPolicyReceipt,
  signal?: AbortSignal,
) {
  intent = structuredClone(intent);
  assertGcpTeardownPolicyFresh(policy);
  const release = await acquireProcessLock(join(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const proof = await source(runtime, intent, origin);
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
    const before = await readStableGcpTerraformState(runtime);
    if (before.lineage !== proof.owned.state.lineage || before.serial < proof.owned.state.serial)
      throw new Error('Initial cleanup owning state is foreign or rolled back');
    const savedPlan = await runtime.session.planDestroy(runtime.environment, signal);
    bindReceipt(proof.review.savedPlan, savedPlan);
    const projection = await projectGcpTerraformDestroy(runtime, intent, savedPlan, proof.owned, absent, signal);
    const state = await readStableGcpTerraformState(runtime);
    if (fingerprint(before) !== fingerprint(state)) throw new Error('Initial cleanup state changed during review');
    await source(runtime, intent, origin);
    const body = {
      schemaVersion: 1 as const,
      kind: 'initial-gcp-qualification-cleanup-review' as const,
      engine: 'terraform' as const,
      operation: 'teardown' as const,
      intentFingerprint: fingerprint(intent),
      original: proof.original,
      ownershipHash: fingerprint(proof.owned),
      state,
      savedPlan,
      ...projection,
      policyReceipt: policy,
      createdAt: new Date().toISOString(),
      executionAuthorized: false as const,
      publicationQualified: false as const,
    };
    const review = { ...body, planHash: fingerprint(body) };
    const record = await runtime.store.writeImmutableBytes(
      `immutable-gcp-initial-cleanup-review-${review.planHash.slice(7)}.json`,
      Buffer.from(JSON.stringify(review)),
    );
    const captureReviewReference = await runtime.initialCleanupPersistence?.persistReview(record, review.planHash);
    return { review, record, ...(captureReviewReference ? { captureReviewReference } : {}) };
  } finally {
    await release();
  }
}
export type InitialGcpQualificationCleanupReview = Awaited<
  ReturnType<typeof planInitialGcpQualificationCleanup>
>['review'];
type Review = InitialGcpQualificationCleanupReview;
interface Journal {
  planHash: string;
  phase: 'submitting' | 'applied' | 'absent';
  finalPlan?: PlanReceipt;
  finalState?: Awaited<ReturnType<typeof readStableGcpTerraformState>>;
}

/** Consume before the original destroy call. A resumed consumed authorization
 * never invokes apply again, including an interruption before submission. */
export async function applyInitialGcpQualificationCleanup(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  origin: InitialGcpCleanupOrigin,
  policy: GcpPolicyReceipt,
  record: CeImmutableRecord,
  approvedPlanHash: string,
  signal?: AbortSignal,
) {
  intent = structuredClone(intent);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  const release = await acquireProcessLock(join(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    const proof = await source(runtime, intent, origin);
    const review = JSON.parse((await runtime.store.readImmutableBytes(record)).toString()) as Review;
    const { planHash, ...body } = review;
    if (
      !/^sha256:[a-f0-9]{64}$/.test(approvedPlanHash) ||
      planHash !== approvedPlanHash ||
      fingerprint(body) !== planHash ||
      review.schemaVersion !== 1 ||
      review.kind !== 'initial-gcp-qualification-cleanup-review' ||
      review.engine !== 'terraform' ||
      review.operation !== 'teardown' ||
      review.executionAuthorized !== false ||
      review.publicationQualified !== false ||
      review.intentFingerprint !== fingerprint(intent) ||
      fingerprint(review.original) !== fingerprint(proof.original) ||
      review.ownershipHash !== fingerprint(proof.owned) ||
      review.policyReceipt.normalizedSha256 !== policy.normalizedSha256
    )
      throw new Error('Original initial cleanup approved review differs');
    bindReceipt(proof.review.savedPlan, review.savedPlan);
    const suffix = approvedPlanHash.slice(7);
    const authorizationName = `immutable-gcp-initial-cleanup-authorization-${suffix}.json`;
    const referenceName = `gcp-initial-cleanup-source-${suffix}.json`;
    const journalName = `gcp-initial-cleanup-checkpoint-${suffix}.json`;
    const authorizationRecord = await optional<CeImmutableRecord>(runtime, referenceName);
    let journal = await optional<Journal>(runtime, journalName),
      submitted = false;
    let absent: string[];
    const count = proof.review.scope.inventory.all.length;
    if (authorizationRecord) {
      absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
      if (authorizationRecord.name !== authorizationName)
        throw new Error('Original cleanup authorization source differs');
      const consumed = JSON.parse((await runtime.store.readImmutableBytes(authorizationRecord)).toString());
      if (
        consumed.schemaVersion !== 1 ||
        consumed.kind !== 'original-initial-gcp-cleanup-authorization' ||
        consumed.planHash !== approvedPlanHash ||
        consumed.reviewSourceSha256 !== record.binding.sha256 ||
        consumed.originalFingerprint !== fingerprint(proof.original)
      )
        throw new Error('Consumed original cleanup authority differs');
      if (!journal) {
        journal = { planHash: approvedPlanHash, phase: review.remaining.length ? 'submitting' : 'applied' };
        await runtime.store.write(journalName, journal);
      }
    } else {
      if (journal) throw new Error('Initial cleanup journal has no original authorization');
      const age = Date.now() - Date.parse(review.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Initial cleanup review is stale');
      const ready = runtime.session.assertApplyReady?.bind(runtime.session);
      if (!ready || !runtime.session.readApplyCheckpoint)
        throw new Error('Original installed cleanup readiness and checkpoint required');
      const check = async () => {
        await source(runtime, intent, origin);
        if (fingerprint(await readStableGcpTerraformState(runtime)) !== fingerprint(review.state))
          throw new Error('Reviewed initial cleanup state changed');
        absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
        const projection = await projectGcpTerraformDestroy(
          runtime,
          intent,
          review.savedPlan,
          proof.owned,
          absent,
          signal,
        );
        if (
          projection.projectionHash !== review.projectionHash ||
          fingerprint(projection.remaining) !== fingerprint(review.remaining)
        )
          throw new Error('Reviewed initial cleanup ownership projection changed');
        await runtime.store.readImmutableBytes(record);
        if (Date.now() - Date.parse(review.createdAt) > 300000) throw new Error('Initial cleanup review became stale');
        signal?.throwIfAborted();
      };
      await check();
      await ready();
      const checkpoint = await runtime.session.readApplyCheckpoint(review.savedPlan);
      if (
        checkpoint.schemaVersion !== 1 ||
        checkpoint.planSha256 !== review.savedPlan.planSha256 ||
        checkpoint.state !== 'planned'
      )
        throw new Error('Original unconsumed cleanup runner checkpoint required');
      await check();
      const consumed = await runtime.store.writeImmutableBytes(
        authorizationName,
        Buffer.from(
          JSON.stringify({
            schemaVersion: 1,
            kind: 'original-initial-gcp-cleanup-authorization',
            planHash: approvedPlanHash,
            reviewSourceSha256: record.binding.sha256,
            originalFingerprint: fingerprint(proof.original),
            createdAt: new Date().toISOString(),
          }),
        ),
      );
      await runtime.store.write(referenceName, consumed);
      journal = { planHash: approvedPlanHash, phase: review.remaining.length ? 'submitting' : 'applied' };
      await runtime.store.write(journalName, journal);
      if (review.remaining.length) {
        submitted = true;
        try {
          await runtime.session.apply(review.savedPlan, runtime.environment, signal);
        } catch {
          signal?.throwIfAborted();
        }
      }
      absent = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
    }
    if (journal.planHash !== approvedPlanHash || !['submitting', 'applied', 'absent'].includes(journal.phase))
      throw new Error('Original initial cleanup checkpoint differs');
    await source(runtime, intent, origin);
    if (journal.phase === 'submitting') {
      if (absent.length !== count)
        return {
          state: 'reconciliation-required' as const,
          executionSubmitted: submitted,
          absentObjects: absent.length,
          planHash: approvedPlanHash,
          reconciliation: 'new-delete-only-review-required' as const,
          publicationQualified: false as const,
        };
      const checkpoint = await runtime.session.readApplyCheckpoint?.(review.savedPlan);
      if (checkpoint?.schemaVersion !== 1 || checkpoint.planSha256 !== review.savedPlan.planSha256)
        throw new Error('Original initial cleanup checkpoint unavailable');
      if (checkpoint.state === 'applying')
        await runtime.session.reconcileApplyFromEvidence(review.savedPlan, fingerprint({ planHash, absent }).slice(7));
      else if (checkpoint.state !== 'applied') throw new Error('Unsubmitted initial cleanup cannot be attested');
      journal.phase = 'applied';
      await runtime.store.write(journalName, journal);
    }
    if (absent.length !== count) throw new Error('Resources reappeared after initial cleanup');
    if (journal.phase !== 'absent') {
      const before = await readStableGcpTerraformState(runtime);
      const finalPlan = await runtime.session.planDestroy(runtime.environment, signal);
      bindReceipt(review.savedPlan, finalPlan);
      assertGcpFinalDestroy(intent, review.savedPlan, finalPlan);
      const finalState = await readStableGcpTerraformState(runtime);
      if (fingerprint(before) !== fingerprint(finalState))
        throw new Error('Initial final destroy state changed during verification');
      const after = await verifyPublicTerraformLiveOwnership(runtime, intent, proof.owned, signal);
      if (after.length !== count) throw new Error('Initial independent absences changed');
      await source(runtime, intent, origin);
      journal = { ...journal, phase: 'absent', finalPlan, finalState };
      await runtime.store.write(journalName, journal);
    }
    if (!journal.finalPlan || !journal.finalState) throw new Error('Initial final destroy proof unavailable');
    bindReceipt(review.savedPlan, journal.finalPlan);
    assertGcpFinalDestroy(intent, review.savedPlan, journal.finalPlan);
    if (fingerprint(await readStableGcpTerraformState(runtime)) !== fingerprint(journal.finalState))
      throw new Error('Initial final destroy state changed');
    await source(runtime, intent, origin);
    return {
      state: 'done' as const,
      executionSubmitted: submitted,
      absentObjects: absent.length,
      planHash: approvedPlanHash,
      finalPlanSha256: journal.finalPlan.planSha256,
      publicationQualified: false as const,
    };
  } finally {
    await release();
  }
}
