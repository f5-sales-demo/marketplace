import { join } from 'node:path';
import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { type GcpCaptureCleanupResumeInput, resumeGcpCaptureCleanupOrigin } from './capture-cleanup-durable';
import { fingerprint } from './discovery';
import { INITIAL_GCP_AUTHORIZATION, readInitialGcpQualificationReview } from './initial-qualification-apply';
import { type InitialGcpQualificationRuntime, readInitialGcpQualificationBinding } from './initial-qualification-plan';
import { publicTerraformContextHash } from './terraform-context';
import { inspectPublicTerraformOwnership } from './terraform-public-ownership';
import { verifyPublicTerraformLiveOwnership } from './terraform-public-teardown';
import type { GcpCeIntent } from './types';

export interface InitialGcpCleanupOrigin {
  readonly schemaVersion: 1;
  readonly kind: 'initial-gcp-cleanup-origin';
  readonly executionAuthorized: false;
  close(): void;
}
type Ownership = Awaited<ReturnType<typeof inspectPublicTerraformOwnership>>;
type InitialReview = Awaited<ReturnType<typeof readInitialGcpQualificationReview>>;
interface Proof {
  storageDirectory: string;
  original: {
    schemaVersion: 1;
    kind: 'initial-gcp-qualification-cleanup';
    intentFingerprint: string;
    planHash: string;
    receiptFingerprint: string;
    reviewSourceSha256: string;
    authorizationSourceSha256: string;
  };
  owned: Ownership;
  contextHash: string;
  review: InitialReview;
}
interface InitialAuthorityInput {
  runtime: InitialGcpQualificationRuntime;
  intent: GcpCeIntent;
  review: CeImmutableRecord;
  approvedPlanHash: string;
}
const issued = new WeakMap<InitialGcpCleanupOrigin, { proof: Proof; assertOriginal(): Promise<void> }>();
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
async function authority(input: InitialAuthorityInput) {
  const { runtime, intent } = input;
  const record = structuredClone(input.review);
  const review = await readInitialGcpQualificationReview(runtime, intent, record, input.approvedPlanHash);
  const authorizationRecord = (await runtime.store.read('gcp-initial-authorization-source.json')) as CeImmutableRecord;
  if (authorizationRecord.name !== INITIAL_GCP_AUTHORIZATION)
    throw new Error('Original initial authorization source required');
  const authorization = JSON.parse((await runtime.store.readImmutableBytes(authorizationRecord)).toString()) as {
    schemaVersion?: number;
    kind?: string;
    planHash?: string;
    intentFingerprint?: string;
    receiptFingerprint?: string;
    bindingFingerprint?: string;
    reviewSourceSha256?: string;
    createdAt?: string;
  };
  const age = Date.parse(authorization.createdAt ?? '') - Date.parse(review.createdAt);
  if (
    authorization.schemaVersion !== 1 ||
    authorization.kind !== 'original-initial-gcp-terraform-ha-authorization' ||
    authorization.planHash !== review.planHash ||
    authorization.intentFingerprint !== fingerprint(intent) ||
    authorization.receiptFingerprint !== fingerprint(review.savedPlan) ||
    authorization.bindingFingerprint !== fingerprint(review.binding) ||
    authorization.reviewSourceSha256 !== record.binding.sha256 ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 300000
  )
    throw new Error('Original initial cleanup consumed authorization differs');
  return { record, review, authorizationRecord };
}
function lifetime(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  source: Awaited<ReturnType<typeof authority>>,
  assertClosure: () => Promise<void>,
  closeSource: () => void = () => {},
  signal?: AbortSignal,
) {
  const { record, review, authorizationRecord } = source;
  const store = runtime.store,
    environment = runtime.environment,
    session = runtime.session;
  const api = runtime.api,
    observePlatform = runtime.observePlatform;
  const readCleanupConfiguration = runtime.readCleanupConfigurationSha256;
  let closed = false,
    refusal: unknown;
  const close = () => {
    closed = true;
    closeSource();
  };
  const same = () => {
    if (
      closed ||
      runtime.store !== store ||
      runtime.environment !== environment ||
      runtime.session !== session ||
      runtime.api !== api ||
      runtime.observePlatform !== observePlatform ||
      runtime.readCleanupConfigurationSha256 !== readCleanupConfiguration
    )
      throw new Error('Original initial cleanup runtime or lifetime changed');
  };
  const binding = async () => {
    const { platformCredentialSha256: _current, ...current } = await readInitialGcpQualificationBinding(
      runtime,
      intent,
      readCleanupConfiguration,
    );
    const { platformCredentialSha256: _original, ...original } = review.binding;
    if (
      fingerprint(current) !== fingerprint(original) ||
      publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash
    )
      throw new Error('Original initial cleanup input or context changed');
  };
  const guard = async () => {
    same();
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      await assertClosure();
      await binding();
      await assertClosure();
      await binding();
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      same();
      if (publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash)
        throw new Error('Original initial cleanup context changed during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  return { guard, close };
}
function issue(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  source: Awaited<ReturnType<typeof authority>>,
  owned: Ownership,
  life: ReturnType<typeof lifetime>,
) {
  const proof = freeze({
    storageDirectory: runtime.store.directory,
    original: {
      schemaVersion: 1 as const,
      kind: 'initial-gcp-qualification-cleanup' as const,
      intentFingerprint: fingerprint(intent),
      planHash: source.review.planHash,
      receiptFingerprint: fingerprint(source.review.savedPlan),
      reviewSourceSha256: source.record.binding.sha256,
      authorizationSourceSha256: source.authorizationRecord.binding.sha256,
    },
    owned: structuredClone(owned),
    contextHash: source.review.binding.platformContextHash,
    review: structuredClone(source.review),
  });
  const origin: InitialGcpCleanupOrigin = Object.freeze({
    schemaVersion: 1,
    kind: 'initial-gcp-cleanup-origin',
    executionAuthorized: false,
    close: life.close,
  });
  issued.set(origin, { proof, assertOriginal: life.guard });
  return origin;
}

/** Join submitted initial authority to independently observed original state
 * after original execution and reader closure. Health/public receipts are not substituted. */
export async function openInitialGcpCleanupOrigin(
  input: InitialAuthorityInput & { assertIndependentClosure(): Promise<void> },
  signal?: AbortSignal,
): Promise<InitialGcpCleanupOrigin> {
  const intent = structuredClone(input.intent),
    runtime = input.runtime;
  const readCheckpoint = runtime.session.readApplyCheckpoint?.bind(runtime.session);
  const readState = runtime.session.readStateIdentity?.bind(runtime.session);
  if (
    !readCheckpoint ||
    !readState ||
    !runtime.session.readApplyAttemptResourceFields ||
    typeof input.assertIndependentClosure !== 'function'
  )
    throw new Error('Original initial cleanup checkpoint, state, observations and closure required');
  const source = await authority({ ...input, intent });
  const life = lifetime(runtime, intent, source, input.assertIndependentClosure.bind(input), undefined, signal);
  try {
    await life.guard();
    const checkpoint = await readCheckpoint(source.review.savedPlan);
    if (
      checkpoint.schemaVersion !== 1 ||
      checkpoint.planSha256 !== source.review.savedPlan.planSha256 ||
      !['applying', 'applied'].includes(checkpoint.state)
    )
      throw new Error('Original submitted initial apply checkpoint required');
    const before = await readState();
    const owned = await inspectPublicTerraformOwnership(runtime, intent, source.review.savedPlan, signal);
    const after = await readState();
    if (fingerprint(before) !== fingerprint(after) || fingerprint(owned.state) !== fingerprint(after))
      throw new Error('Original initial cleanup owning state changed');
    await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
    if (fingerprint(await readState()) !== fingerprint(after))
      throw new Error('Original initial cleanup state changed during independent observation');
    await life.guard();
    return issue(runtime, intent, source, owned, life);
  } catch (error) {
    life.close();
    throw error;
  }
}

/** Reissue initial provenance through its immutable captured origin. Current
 * destroy checkpoints cannot stand in for the archived original create receipt. */
export async function resumeInitialGcpCleanupOrigin(
  input: InitialAuthorityInput & { source: GcpCaptureCleanupResumeInput },
  signal?: AbortSignal,
) {
  const intent = structuredClone(input.intent),
    runtime = input.runtime;
  if (
    fingerprint(input.source.intent) !== fingerprint(intent) ||
    input.source.executionDirectory !== join(runtime.store.directory, intent.deploymentName)
  )
    throw new Error('Original initial durable cleanup source scope differs');
  const source = await authority({ ...input, intent });
  const resumed = await resumeGcpCaptureCleanupOrigin(
    {
      ...input.source,
      intent,
      environment: runtime.environment,
      api: runtime.api,
      observePlatform: runtime.observePlatform,
    },
    signal,
  );
  const life = lifetime(runtime, intent, source, resumed.recovery.assertIndependentClosure, resumed.close, signal);
  try {
    if (
      fingerprint(resumed.createReceipt) !== fingerprint(source.review.savedPlan) ||
      resumed.ownership.intentFingerprint !== fingerprint(intent) ||
      resumed.ownership.receiptFingerprint !== fingerprint(source.review.savedPlan)
    )
      throw new Error('Original initial authority and durable captured receipt differ');
    await life.guard();
    const origin = issue(runtime, intent, source, resumed.ownership, life);
    return Object.freeze({
      origin,
      recovery: resumed.recovery,
      mode: resumed.mode,
      requiresNewReviewedPlan: resumed.requiresNewReviewedPlan,
      absent: resumed.absent,
      close: origin.close,
    });
  } catch (error) {
    life.close();
    throw error;
  }
}

export async function readInitialGcpCleanupOrigin(origin: InitialGcpCleanupOrigin, intent: GcpCeIntent) {
  const source = issued.get(origin);
  if (!source || source.proof.original.intentFingerprint !== fingerprint(intent))
    throw new Error('Source-issued original initial cleanup capability required');
  await source.assertOriginal();
  return source.proof;
}
