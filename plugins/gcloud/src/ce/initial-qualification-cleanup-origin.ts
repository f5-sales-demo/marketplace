import type { CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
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
const issued = new WeakMap<InitialGcpCleanupOrigin, { proof: Proof; assertOriginal(): Promise<void> }>();
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** A submitted initial attempt grants no cleanup authority by itself. This
 * source capability joins its immutable authorization to independently observed
 * original identities after every original executor and reader has closed.
 * Registration/health and public qualification receipts are never substituted. */
export async function openInitialGcpCleanupOrigin(
  input: {
    runtime: InitialGcpQualificationRuntime;
    intent: GcpCeIntent;
    review: CeImmutableRecord;
    approvedPlanHash: string;
    assertIndependentClosure(): Promise<void>;
  },
  signal?: AbortSignal,
): Promise<InitialGcpCleanupOrigin> {
  const intent = structuredClone(input.intent),
    record = structuredClone(input.review);
  const runtime = input.runtime,
    environment = runtime.environment,
    store = runtime.store;
  const session = runtime.session,
    api = runtime.api,
    observePlatform = runtime.observePlatform;
  const assertClosure = input.assertIndependentClosure.bind(input);
  const readCheckpoint = runtime.session.readApplyCheckpoint?.bind(runtime.session);
  const readState = runtime.session.readStateIdentity?.bind(runtime.session);
  if (
    !readCheckpoint ||
    !readState ||
    !runtime.session.readApplyAttemptResourceFields ||
    typeof input.assertIndependentClosure !== 'function'
  )
    throw new Error('Original initial cleanup checkpoint, state, observations and closure required');
  const review = await readInitialGcpQualificationReview(runtime, intent, record, input.approvedPlanHash);
  const authorizationRecord = (await store.read('gcp-initial-authorization-source.json')) as CeImmutableRecord;
  if (authorizationRecord.name !== INITIAL_GCP_AUTHORIZATION)
    throw new Error('Original initial authorization source required');
  const authorization = JSON.parse((await store.readImmutableBytes(authorizationRecord)).toString()) as {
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
  let closed = false,
    refusal: unknown;
  const close = () => {
    closed = true;
  };
  const guard = async () => {
    if (closed) throw new Error('Original initial cleanup origin is retired');
    if (refusal) throw refusal;
    try {
      signal?.throwIfAborted();
      if (
        runtime.store !== store ||
        runtime.environment !== environment ||
        runtime.session !== session ||
        runtime.api !== api ||
        runtime.observePlatform !== observePlatform
      )
        throw new Error('Original initial cleanup runtime changed');
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      await assertClosure();
      const binding = await readInitialGcpQualificationBinding(runtime, intent);
      const { platformCredentialSha256: _current, ...current } = binding;
      const { platformCredentialSha256: _original, ...original } = review.binding;
      if (
        fingerprint(current) !== fingerprint(original) ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash
      )
        throw new Error('Original initial cleanup input or context changed');
      await assertClosure();
      const { platformCredentialSha256: _finalCredential, ...finalBinding } = await readInitialGcpQualificationBinding(
        runtime,
        intent,
      );
      if (fingerprint(finalBinding) !== fingerprint(original))
        throw new Error('Original initial cleanup inputs changed during final closure');
      await store.readImmutableBytes(record);
      await store.readImmutableBytes(authorizationRecord);
      if (
        closed ||
        runtime.store !== store ||
        runtime.environment !== environment ||
        runtime.session !== session ||
        runtime.api !== api ||
        runtime.observePlatform !== observePlatform ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== review.binding.platformContextHash
      )
        throw new Error('Original initial cleanup lifetime changed during inspection');
      signal?.throwIfAborted();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await guard();
    const checkpoint = await readCheckpoint(review.savedPlan);
    if (
      checkpoint.schemaVersion !== 1 ||
      checkpoint.planSha256 !== review.savedPlan.planSha256 ||
      !['applying', 'applied'].includes(checkpoint.state)
    )
      throw new Error('Original submitted initial apply checkpoint required');
    const before = await readState();
    const owned = await inspectPublicTerraformOwnership(runtime, intent, review.savedPlan, signal);
    const after = await readState();
    if (fingerprint(before) !== fingerprint(after) || fingerprint(owned.state) !== fingerprint(after))
      throw new Error('Original initial cleanup owning state changed');
    await verifyPublicTerraformLiveOwnership(runtime, intent, owned, signal);
    if (fingerprint(await readState()) !== fingerprint(after))
      throw new Error('Original initial cleanup state changed during independent observation');
    await guard();
    const proof = freeze({
      storageDirectory: store.directory,
      original: {
        schemaVersion: 1 as const,
        kind: 'initial-gcp-qualification-cleanup' as const,
        intentFingerprint: fingerprint(intent),
        planHash: review.planHash,
        receiptFingerprint: fingerprint(review.savedPlan),
        reviewSourceSha256: record.binding.sha256,
        authorizationSourceSha256: authorizationRecord.binding.sha256,
      },
      owned: structuredClone(owned),
      contextHash: review.binding.platformContextHash,
      review: structuredClone(review),
    });
    const origin: InitialGcpCleanupOrigin = Object.freeze({
      schemaVersion: 1,
      kind: 'initial-gcp-cleanup-origin',
      executionAuthorized: false,
      close,
    });
    issued.set(origin, { proof, assertOriginal: guard });
    return origin;
  } catch (error) {
    close();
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
