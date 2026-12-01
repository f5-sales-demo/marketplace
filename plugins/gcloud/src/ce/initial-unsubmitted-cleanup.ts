import { join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import type { CePlatformService } from '../../../platform/src/ce/service';
import type { InstalledGcpCleanupExecution } from '../../../terraform/src/installed-cleanup-service';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { assertSameOriginalInput } from '../../../terraform/src/original-input-monitor';
import type { PlanReceipt } from '../../../terraform/src/runner';
import { withTerraformSession } from '../../../terraform/src/session-lifetime';
import type { GcloudExecApi } from '../gcloud/exec';
import { assertGcpTeardownPolicyFresh } from './deployment-teardown';
import { fingerprint } from './discovery';
import { assertInitialGcpQualificationScope } from './initial-qualification';
import { readInitialGcpCleanupAuthority } from './initial-qualification-cleanup-origin';
import { type InitialGcpQualificationRuntime, readInitialGcpQualificationBinding } from './initial-qualification-plan';
import type { GcpPolicyReceipt } from './policy';
import { publicTerraformContextHash } from './terraform-context';
import type { PublicTerraformOwnership } from './terraform-public-ownership';
import { verifyPublicTerraformLiveOwnership } from './terraform-public-teardown';
import type { GcpCeIntent } from './types';

interface Input {
  readonly phase: 'cleanup-plan' | 'cleanup-apply';
  readonly intent: GcpCeIntent;
  readonly platform: CePlatformService;
  readonly api: GcloudExecApi;
  readonly execution: InstalledGcpCleanupExecution;
  readonly review: CeImmutableRecord;
  readonly approvedCreateHash: string;
  readonly approvedCleanupHash?: string;
  readonly policy: GcpPolicyReceipt;
}
interface EmptyReview {
  schemaVersion: 1;
  kind: 'initial-gcp-unsubmitted-cleanup-review' | 'initial-gcp-unreleased-cleanup-review';
  engine: 'terraform';
  operation: 'teardown';
  intentFingerprint: string;
  originalPlanHash: string;
  originalSourceSha256: string;
  reviewSourceSha256: string;
  authorizationSourceSha256: string;
  state: { presence: 'absent'; directoryIdentitySha256: string };
  savedPlan: PlanReceipt;
  absent: string[];
  remaining: string[];
  policyReceipt: GcpPolicyReceipt;
  createdAt: string;
  executionAuthorized: false;
  publicationQualified: false;
  planHash: string;
}
function emptyPlan(original: PlanReceipt, current: PlanReceipt) {
  if (
    current.schemaVersion !== 1 ||
    current.engine !== 'terraform' ||
    current.operation !== 'destroy' ||
    current.deploymentId !== original.deploymentId ||
    current.backendIdentity !== original.backendIdentity ||
    current.configurationSha256 !== original.configurationSha256 ||
    current.providerLockSha256 !== original.providerLockSha256 ||
    current.noChanges !== true ||
    current.changes.length ||
    current.actionInvocations?.length
  )
    throw new Error('Original no-submission cleanup requires exact empty destroy planning');
}
function stable(value: { presence: 'absent'; directoryIdentitySha256: string; observedAt: string }) {
  if (value.presence !== 'absent' || !/^sha256:[a-f0-9]{64}$/.test(value.directoryIdentitySha256))
    throw new Error('Original stable absent state evidence required');
  const age = Date.now() - Date.parse(value.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('Original absent state observation is stale');
  return { presence: 'absent' as const, directoryIdentitySha256: value.directoryIdentitySha256 };
}
/** A source-proven unreleased create has no state to destroy. Review real empty destroy
 * planning and independent absences; completion never invokes apply. */
export async function runInitialGcpUnsubmittedCleanup(
  input: Input,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const intent = structuredClone(input.intent),
    policy = structuredClone(input.policy);
  const scope = assertInitialGcpQualificationScope(intent);
  assertGcpTeardownPolicyFresh(policy);
  const execution = input.execution,
    reference = execution.unsubmittedReference ?? execution.unreleasedReference;
  const unreleased = !!execution.unreleasedReference;
  if (execution.unreleasedReference && execution.unsubmittedReference)
    throw new Error('Ambiguous absent create source');
  const namespace = unreleased ? 'unreleased' : 'unsubmitted';
  const reviewKind = unreleased
    ? ('initial-gcp-unreleased-cleanup-review' as const)
    : ('initial-gcp-unsubmitted-cleanup-review' as const);
  const readAbsent = execution.readAbsentState?.bind(execution);
  if (!reference || !readAbsent)
    throw new Error('Original installed no-submission and absent-state capabilities required');
  const owner = {
    provider: 'gcp' as const,
    engine: 'terraform' as const,
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  };
  const store = await input.platform.storage(owner);
  const authority = await readInitialGcpCleanupAuthority({
    runtime: { store },
    intent,
    review: input.review,
    approvedPlanHash: input.approvedCreateHash,
  });
  const observations = await input.platform.gcpObservations?.(owner, intent.platformContext, signal);
  if (!observations?.terraformEnvironment || !observations.teardown)
    throw new Error('Normal Platform no-submission cleanup observations required');
  const environment = { ...(await observations.terraformEnvironment()), ...(await execution.googleAdcEnvironment()) };
  const session = await execution.openSession();
  const runtime: InitialGcpQualificationRuntime = {
    store,
    environment,
    session,
    api: input.api,
    observePlatform: observations.teardown.bind(observations),
  };
  const guard = async () => {
    signal?.throwIfAborted();
    const current = await input.platform.storage(owner);
    if (current.directory !== store.directory || fingerprint(current.owner) !== fingerprint(owner))
      throw new Error('Original no-submission cleanup storage differs');
    await store.verify();
    await execution.assertIndependentClosure();
    const source = JSON.parse((await store.readImmutableBytes(reference)).toString());
    if (
      source.kind !==
        (unreleased ? 'original-installed-gcp-unreleased-create' : 'original-installed-gcp-unsubmitted-create') ||
      source.nativeExecutorInvoked !== unreleased ||
      (unreleased && (source.nativeGateReleased !== false || source.captureAcceptanceComplete !== false)) ||
      source.executionDirectory !== join(store.directory, intent.deploymentName) ||
      fingerprint(source.owner) !== fingerprint(owner) ||
      fingerprint(source.createReceipt) !== fingerprint(authority.review.savedPlan)
    )
      throw new Error('Original no-submission source scope or receipt differs');
    const { platformCredentialSha256: _current, ...binding } = await readInitialGcpQualificationBinding(
      runtime,
      intent,
    );
    const { platformCredentialSha256: _original, ...original } = authority.review.binding;
    if (
      fingerprint(binding) !== fingerprint(original) ||
      publicTerraformContextHash(intent, environment.XCSH_API_URL) !== authority.review.binding.platformContextHash
    )
      throw new Error('Original no-submission cleanup intent or context differs');
    await store.readImmutableBytes(authority.record);
    await store.readImmutableBytes(authority.authorizationRecord);
    await execution.assertIndependentClosure();
  };
  const ownership: PublicTerraformOwnership = {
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
  const absences = async () => {
    await guard();
    const absent = await verifyPublicTerraformLiveOwnership(runtime, intent, ownership, signal);
    if (fingerprint(absent.sort()) !== fingerprint(scope.inventory.all))
      throw new Error('Complete independent21-resource no-submission absence inventory required');
    await guard();
    return absent;
  };
  return withTerraformSession(session, async () => {
    const release = await acquireProcessLock(join(store.directory, '.gcp-initial-qualification-lock'));
    try {
      await guard();
      if (input.phase === 'cleanup-plan') {
        const absent = await absences(),
          state = stable(await readAbsent());
        const savedPlan = await session.planDestroy(environment, signal);
        emptyPlan(authority.review.savedPlan, savedPlan);
        if (fingerprint(stable(await readAbsent())) !== fingerprint(state))
          throw new Error('Original absent state changed during cleanup review');
        await absences();
        const body = {
          schemaVersion: 1 as const,
          kind: reviewKind,
          engine: 'terraform' as const,
          operation: 'teardown' as const,
          intentFingerprint: fingerprint(intent),
          originalPlanHash: authority.review.planHash,
          originalSourceSha256: reference.binding.sha256,
          reviewSourceSha256: authority.record.binding.sha256,
          authorizationSourceSha256: authority.authorizationRecord.binding.sha256,
          state,
          savedPlan,
          absent,
          remaining: [],
          policyReceipt: policy,
          createdAt: new Date().toISOString(),
          executionAuthorized: false as const,
          publicationQualified: false as const,
        };
        const review = { ...body, planHash: fingerprint(body) };
        const record = await store.writeImmutableBytes(
          `immutable-gcp-${namespace}-review-${review.planHash.slice(7)}.json`,
          Buffer.from(JSON.stringify(review)),
        );
        await store.write(`gcp-initial-cleanup-review-source-${review.planHash.slice(7)}.json`, { record });
        await guard();
        return {
          state: 'initial-cleanup-review-required',
          plan: review,
          executionSubmitted: false,
          publicationQualified: false,
        };
      }
      const hash = input.approvedCleanupHash;
      if (!/^sha256:[a-f0-9]{64}$/.test(hash ?? ''))
        throw new Error('Exact reviewed no-submission cleanup approval required');
      const suffix = (hash as string).slice(7);
      const pointer = (await store.read(`gcp-initial-cleanup-review-source-${suffix}.json`)) as {
        record: CeImmutableRecord;
      };
      const review = JSON.parse((await store.readImmutableBytes(pointer.record)).toString()) as EmptyReview;
      const { planHash, ...body } = review;
      if (
        planHash !== hash ||
        fingerprint(body) !== hash ||
        review.schemaVersion !== 1 ||
        review.kind !== reviewKind ||
        review.engine !== 'terraform' ||
        review.operation !== 'teardown' ||
        review.executionAuthorized !== false ||
        review.publicationQualified !== false ||
        review.intentFingerprint !== fingerprint(intent) ||
        review.originalPlanHash !== authority.review.planHash ||
        review.originalSourceSha256 !== reference.binding.sha256 ||
        review.reviewSourceSha256 !== authority.record.binding.sha256 ||
        review.authorizationSourceSha256 !== authority.authorizationRecord.binding.sha256 ||
        review.policyReceipt.normalizedSha256 !== policy.normalizedSha256 ||
        review.remaining.length ||
        fingerprint([...review.absent].sort()) !== fingerprint(scope.inventory.all)
      )
        throw new Error('Exact original no-submission cleanup review differs');
      emptyPlan(authority.review.savedPlan, review.savedPlan);
      const journalName = `gcp-initial-${namespace}-cleanup-${suffix}.json`;
      let journal: { planHash: string; finalPlan: PlanReceipt; state: EmptyReview['state'] } | undefined;
      try {
        journal = (await store.read(journalName)) as typeof journal;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const approvalName = `immutable-gcp-${namespace}-approval-${suffix}.json`;
      const approvalBody = {
        schemaVersion: 1,
        kind: unreleased ? 'initial-gcp-unreleased-cleanup-approval' : 'initial-gcp-unsubmitted-cleanup-approval',
        planHash: hash,
        reviewSourceSha256: pointer.record.binding.sha256,
        originalSourceSha256: reference.binding.sha256,
        executorSubmissions: 0,
      };
      let approval: Awaited<ReturnType<typeof readOwnedInstalledInput>> | undefined;
      try {
        approval = await readOwnedInstalledInput(join(store.directory, approvalName), 65536);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (
        approval &&
        ((Number(approval.binding.expectedIdentity.mode) & 0o777) !== 0o400 ||
          fingerprint(JSON.parse(approval.bytes.toString())) !== fingerprint(approvalBody))
      )
        throw new Error('Original no-submission cleanup approval differs');
      if (journal && !approval) throw new Error('Original completed no-state cleanup approval is missing');
      if (!journal && !approval) {
        const age = Date.now() - Date.parse(review.createdAt);
        if (!Number.isFinite(age) || age < 0 || age > 300000) throw new Error('No-submission cleanup review is stale');
      } else if (journal && journal.planHash !== hash)
        throw new Error('Original completed no-submission journal differs');
      if (!session.readCurrentResourcePlanReceipt)
        throw new Error('Installed current empty destroy receipt inspection required');
      const currentPlan = await session.readCurrentResourcePlanReceipt(environment, signal);
      const expected = journal?.finalPlan ?? review.savedPlan;
      if (fingerprint(currentPlan.receipt) !== fingerprint(expected) && (journal || !approval))
        throw new Error('Original empty destroy checkpoint differs');
      // A consumed zero-action approval may have been interrupted after final
      // planning. Inspect the current empty outcome; never apply or rewrite the
      // original reviewed plan/approval as a submitted create or destroy.
      emptyPlan(authority.review.savedPlan, currentPlan.receipt);
      const state = stable(await readAbsent());
      if (fingerprint(state) !== fingerprint(journal?.state ?? review.state))
        throw new Error('Original absent state changed');
      const absent = await absences();
      if (!journal) {
        if (!approval) await store.writeImmutableBytes(approvalName, Buffer.from(JSON.stringify(approvalBody)));
        approval ??= await readOwnedInstalledInput(join(store.directory, approvalName), 65536);
        const finalPlan = await session.planDestroy(environment, signal);
        emptyPlan(authority.review.savedPlan, finalPlan);
        if (fingerprint(stable(await readAbsent())) !== fingerprint(state))
          throw new Error('Absent state changed during final planning');
        await absences();
        await store.write(journalName, { planHash: hash, finalPlan, state });
      }
      if (!approval) throw new Error('Original no-state cleanup approval missing');
      const currentApproval = await readOwnedInstalledInput(join(store.directory, approvalName), 65536);
      assertSameOriginalInput(approval.binding, currentApproval.binding);
      await store.readImmutableBytes(pointer.record);
      await guard();
      return {
        state: 'done',
        absentObjects: absent.length,
        executionSubmitted: false,
        stateEvidence: state,
        publicationQualified: false,
      };
    } finally {
      await release();
    }
  });
}
