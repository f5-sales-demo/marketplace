import { lstat } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { CeDeploymentStore, type CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { acquireProcessLock, assertExecutorProcessGroupAbsent } from '../../../platform/src/ce/process-lock';
import { decodeEvidenceObject } from '../../../terraform/src/evidence-json';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from '../../../terraform/src/original-input-monitor';
import type { PlanReceipt } from '../../../terraform/src/runner';
import {
  type GcpAppliedSourceTeardownOrigin,
  readGcpAppliedSourceTeardownOrigin,
} from './applied-source-teardown-origin';
import { boundedGcpCleanupObservers, gcpCleanupSignal } from './capture-cleanup-admission';
import { readGcpCaptureCleanupStateCandidate } from './capture-cleanup-state';
import { fingerprint } from './discovery';
import type { InitialGcpQualificationCleanupReview } from './initial-qualification-cleanup';
import {
  type InitialGcpCleanupOrigin,
  readInitialGcpCleanupAuthority,
  readInitialGcpCleanupOrigin,
} from './initial-qualification-cleanup-origin';
import {
  assertSuccessfulGcpSourceTerminal,
  type GcpSourceCampaignInputs,
  openGcpSourceCampaignEvidence,
} from './source-campaign-evidence';
import { publicTerraformContextHash } from './terraform-context';
import { type GcpTerraformOwnershipObserverRuntime, publicTerraformAddresses } from './terraform-public-ownership';
import { type PublicTerraformCleanupReview, verifyPublicTerraformLiveOwnership } from './terraform-public-teardown';
import type { GcpCeIntent } from './types';

type Candidate = ReturnType<typeof readGcpCaptureCleanupStateCandidate>;
type Proof =
  | Awaited<ReturnType<typeof readGcpAppliedSourceTeardownOrigin>>
  | Awaited<ReturnType<typeof readInitialGcpCleanupOrigin>>;
interface InitialSource {
  kind: 'initial-gcp-applied-authority' | 'initial-gcp-closed-authority';
  review: CeImmutableRecord;
  approvedPlanHash: string;
}
type Source = GcpSourceCampaignInputs | InitialSource;
type CleanupReview = PublicTerraformCleanupReview | InitialGcpQualificationCleanupReview;
function initialSource(source: Source): source is InitialSource {
  return 'kind' in source;
}
function closedSource(source: Source): boolean {
  return initialSource(source) && source.kind === 'initial-gcp-closed-authority';
}
/** Both successful authorities share immutable state/review recovery. Each
 * validates its own schema and originals; no substitute evidence is produced. */
async function openAuthority(
  intent: GcpCeIntent,
  directory: string,
  source: Source,
  receipt: PlanReceipt,
  proof: Proof,
) {
  if (initialSource(source)) {
    if (
      !['initial-gcp-applied-authority', 'initial-gcp-closed-authority'].includes(source.kind) ||
      proof.original.kind !== 'initial-gcp-qualification-cleanup'
    )
      throw new Error('Original initial successful authority required');
    const store = await CeDeploymentStore.open(join(directory, '..', '..'), {
      provider: 'gcp',
      engine: 'terraform',
      account: intent.project,
      region: intent.region,
      deploymentId: intent.deploymentName,
    });
    const read = () =>
      readInitialGcpCleanupAuthority({
        runtime: { store },
        intent,
        review: source.review,
        approvedPlanHash: source.approvedPlanHash,
      });
    const authority = await read();
    const expected = {
      schemaVersion: 1,
      kind: 'initial-gcp-qualification-cleanup',
      intentFingerprint: fingerprint(intent),
      planHash: authority.review.planHash,
      receiptFingerprint: fingerprint(receipt),
      reviewSourceSha256: authority.record.binding.sha256,
      authorizationSourceSha256: authority.authorizationRecord.binding.sha256,
    };
    if (
      !('storageDirectory' in proof) ||
      proof.storageDirectory !== store.directory ||
      fingerprint(proof.original) !== fingerprint(expected) ||
      fingerprint(proof.review) !== fingerprint(authority.review) ||
      fingerprint(authority.review.savedPlan) !== fingerprint(receipt) ||
      proof.contextHash !== authority.review.binding.platformContextHash
    )
      throw new Error('Original initial successful authority differs');
    const inputs = { review: authority.record.binding, authorization: authority.authorizationRecord.binding };
    let closed = false;
    return {
      inputs,
      close: () => {
        closed = true;
      },
      assertOriginal: async () => {
        if (closed) throw new Error('Original initial successful authority retired');
        const current = await read();
        if (fingerprint(current) !== fingerprint(authority))
          throw new Error('Original initial successful authority changed');
      },
    };
  }
  if (proof.original.kind !== 'applied-source-qualification')
    throw new Error('Original successful worker authority required');
  const evidence = await openGcpSourceCampaignEvidence({ intent, source });
  try {
    assertSuccessfulGcpSourceTerminal(evidence.terminal);
    await evidence.assertReceipt(receipt);
    const expected = {
      schemaVersion: 1,
      kind: 'applied-source-qualification',
      planHash: `sha256:${evidence.authorizationSha256}`,
      receiptFingerprint: fingerprint(receipt),
      intentFingerprint: fingerprint(intent),
      originSha256: evidence.sourceHash.slice(7),
      authorizationSha256: evidence.authorizationSha256,
      reviewSha256: evidence.reviewSha256,
    };
    if (fingerprint(proof.original) !== fingerprint(expected))
      throw new Error('Original durable applied authorization differs');
    return { inputs: source, assertOriginal: evidence.assertOriginal, close: evidence.close };
  } catch (error) {
    evidence.close();
    throw error;
  }
}
const scopeNames = ['deployment.json', 'main.tf.json', '.terraform.lock.hcl', 'deployment.tfrc'] as const;
interface Origin {
  schemaVersion: 1;
  kind:
    | 'gcp-applied-source-cleanup-origin'
    | 'initial-gcp-applied-cleanup-origin'
    | 'initial-gcp-closed-cleanup-origin';
  intent: GcpCeIntent;
  directory: string;
  contextHash: string;
  receipt: PlanReceipt;
  source: Source;
  proof: Proof;
  candidate: Candidate;
  scopeInputs: Record<string, OriginalInputBinding>;
  readerInputs: Record<string, OriginalInputBinding>;
  stateSnapshot: CeImmutableRecord;
  planSnapshot: CeImmutableRecord;
  checkpointSnapshot: CeImmutableRecord;
}
interface Review {
  schemaVersion: 1;
  kind: 'gcp-applied-source-cleanup-review';
  origin: CeImmutableRecord;
  review: CleanupReview;
  candidate: Candidate;
  stateSnapshot: CeImmutableRecord;
  planSnapshot: CeImmutableRecord;
  checkpointSnapshot: CeImmutableRecord;
}
export interface GcpAppliedSourceCleanupResumeInput {
  readonly intent: GcpCeIntent;
  readonly executionDirectory: string;
  readonly reference: CeImmutableRecord;
  readonly reviewReference?: CeImmutableRecord;
  readonly environment: Record<string, string | undefined>;
  readonly api: GcpTerraformOwnershipObserverRuntime['api'];
  readonly observePlatform: GcpTerraformOwnershipObserverRuntime['observePlatform'];
  assertIndependentClosure(readerInputs: Readonly<Record<string, OriginalInputBinding>>): Promise<void>;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function mergeInputs(...sets: Readonly<Record<string, OriginalInputBinding>>[]) {
  const paths = new Map<string, OriginalInputBinding>();
  for (const set of sets)
    for (const row of Object.values(set)) {
      const prior = paths.get(row.path);
      if (prior && fingerprint(prior) !== fingerprint(row)) throw new Error('Original applied cleanup aliases differ');
      paths.set(row.path, row);
    }
  return Object.fromEntries([...paths.values()].map((row, index) => [`original-${index}`, row]));
}
/** Successful runner closure can retire its lock; physical original-reader
 * closure is still independently required by every caller after this check. */
async function assertRetainedExecutorAbsent(directory: string, successfulInitial = false) {
  if (successfulInitial) {
    let failed = false;
    try {
      await lstat(join(directory, '.terraform-executor-lock', 'capture-unresolved.json'));
      failed = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (failed) throw new Error('Failed capture cannot enter successful initial cleanup');
  }
  const lock = join(directory, '.terraform-executor-lock');
  try {
    await lstat(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  await assertExecutorProcessGroupAbsent(lock);
}
async function storeFor(intent: GcpCeIntent, directory: string) {
  if (
    intent.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    !isAbsolute(directory) ||
    resolve(directory) !== directory ||
    basename(directory) !== intent.deploymentName
  )
    throw new Error('Original applied GCP cleanup directory required');
  return CeDeploymentStore.open(join(directory, 'applied-source-cleanup-verification', 'admissions'), {
    provider: 'gcp',
    engine: 'terraform',
    account: intent.project,
    region: intent.region,
    deploymentId: intent.deploymentName,
  });
}
function assertCandidate(origin: Origin, current: Candidate) {
  const ids = new Map(origin.candidate.resources.map((row) => [row.address, row.id]));
  if (
    current.state.lineage !== origin.candidate.state.lineage ||
    current.state.serial < origin.candidate.state.serial ||
    (current.state.serial === origin.candidate.state.serial &&
      current.state.sha256 !== origin.candidate.state.sha256) ||
    current.resources.some((row) => ids.get(row.address) !== row.id)
  )
    throw new Error('Original applied cleanup state replaced or rolled back');
}
function assertDelete(origin: Origin, receipt: PlanReceipt, addresses: string[]) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== 'destroy' ||
    receipt.deploymentId !== origin.intent.deploymentName ||
    receipt.backendIdentity !== origin.receipt.backendIdentity ||
    receipt.configurationSha256 !== origin.receipt.configurationSha256 ||
    receipt.providerLockSha256 !== origin.receipt.providerLockSha256 ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256) ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    receipt.noChanges !== (addresses.length === 0) ||
    !Array.isArray(receipt.changes) ||
    fingerprint(receipt.changes.map((row) => row.address).sort()) !== fingerprint(addresses.slice().sort()) ||
    receipt.changes.some((row) => row.actions.join(',') !== 'delete' || row.type !== row.address.split('.')[0])
  )
    throw new Error('Exact original applied cleanup delete-only plan required');
}
async function currentSnapshot(origin: Pick<Origin, 'intent' | 'receipt' | 'directory'>) {
  const state = await readOwnedInstalledInput(join(origin.directory, 'terraform.tfstate'));
  const checkpoint = await readOwnedInstalledInput(join(origin.directory, 'plan-receipt.json'));
  const plan = await readOwnedInstalledInput(join(origin.directory, 'saved.tfplan'));
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent: origin.intent,
    createReceipt: origin.receipt,
    bytes: state.bytes,
    expectedStateSha256: state.binding.sha256,
  });
  const journal = decodeEvidenceObject(checkpoint.bytes);
  const monitor = await monitorOriginalInputs({
    state: state.binding,
    checkpoint: checkpoint.binding,
    plan: plan.binding,
  });
  return { state, checkpoint, plan, candidate, journal, monitor };
}
async function verifyCurrent(
  input: GcpAppliedSourceCleanupResumeInput,
  origin: Origin,
  candidate: Candidate,
  signal?: AbortSignal,
) {
  const clients = boundedGcpCleanupObservers(input.api, input.observePlatform);
  const absent = await verifyPublicTerraformLiveOwnership(
    clients,
    input.intent,
    origin.proof.owned,
    gcpCleanupSignal(300000, signal),
    true,
  );
  const remaining = origin.proof.owned.addresses.filter((address) => !absent.includes(address));
  if (fingerprint(remaining.slice().sort()) !== fingerprint(candidate.resources.map((row) => row.address).sort()))
    throw new Error('Original applied live cleanup subset requires state reconciliation');
  return { absent, remaining };
}
async function loadOrigin(input: GcpAppliedSourceCleanupResumeInput, signal?: AbortSignal) {
  const intent = structuredClone(input.intent),
    environment = input.environment;
  const contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  const store = await storeFor(intent, input.executionDirectory);
  const origin = decodeEvidenceObject(await store.readImmutableBytes(input.reference)) as unknown as Origin;
  if (
    origin.schemaVersion !== 1 ||
    origin.kind !==
      (initialSource(origin.source)
        ? closedSource(origin.source)
          ? 'initial-gcp-closed-cleanup-origin'
          : 'initial-gcp-applied-cleanup-origin'
        : 'gcp-applied-source-cleanup-origin') ||
    origin.directory !== input.executionDirectory ||
    fingerprint(origin.intent) !== fingerprint(intent) ||
    origin.contextHash !== contextHash ||
    fingerprint(Object.keys(origin.scopeInputs).sort()) !== fingerprint(scopeNames.slice().sort())
  )
    throw new Error('Original durable applied cleanup context differs');
  for (const name of scopeNames)
    if (origin.scopeInputs[name].path !== join(origin.directory, name))
      throw new Error('Original applied cleanup source path differs');
  if (
    origin.scopeInputs['main.tf.json'].sha256 !== origin.receipt.configurationSha256 ||
    origin.scopeInputs['.terraform.lock.hcl'].sha256 !== origin.receipt.providerLockSha256
  )
    throw new Error('Original applied cleanup configuration differs');
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent,
    createReceipt: origin.receipt,
    bytes: await store.readImmutableBytes(origin.stateSnapshot),
    expectedStateSha256: origin.candidate.state.sha256,
  });
  const checkpoint = decodeEvidenceObject(await store.readImmutableBytes(origin.checkpointSnapshot));
  await store.readImmutableBytes(origin.planSnapshot);
  if (
    fingerprint(candidate) !== fingerprint(origin.candidate) ||
    (!closedSource(origin.source) && candidate.resources.length !== publicTerraformAddresses(intent).length) ||
    origin.planSnapshot.binding.sha256 !== origin.receipt.planSha256 ||
    (closedSource(origin.source)
      ? !['applying', 'applied'].includes(String(checkpoint.state))
      : checkpoint.state !== 'applied') ||
    fingerprint(checkpoint.receipt) !== fingerprint(origin.receipt) ||
    (!closedSource(origin.source) && !origin.proof.owned.complete) ||
    fingerprint(origin.proof.owned.state) !== fingerprint(candidate.state) ||
    origin.proof.owned.intentFingerprint !== fingerprint(intent) ||
    origin.proof.owned.receiptFingerprint !== fingerprint(origin.receipt) ||
    fingerprint(origin.proof.owned.addresses.slice().sort()) !==
      fingerprint(candidate.resources.map((row) => row.address).sort())
  )
    throw new Error('Original durable applied cleanup snapshots differ');
  const evidence = await openAuthority(intent, origin.directory, origin.source, origin.receipt, origin.proof);
  let monitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
  let closed = false,
    refusal: unknown;
  const close = () => {
    closed = true;
    evidence.close();
    monitor?.close();
  };
  try {
    if (origin.proof.contextHash !== contextHash) throw new Error('Original durable applied authorization differs');
    monitor = await monitorOriginalInputs(
      mergeInputs(origin.scopeInputs, origin.readerInputs, evidence.inputs, {
        origin: input.reference.binding,
        state: origin.stateSnapshot.binding,
        plan: origin.planSnapshot.binding,
        checkpoint: origin.checkpointSnapshot.binding,
      }),
    );
    const assertOriginal = async () => {
      if (closed) throw new Error('Original durable applied cleanup retired');
      if (refusal) throw refusal;
      try {
        signal?.throwIfAborted();
        await monitor?.assertOriginal();
        await evidence.assertOriginal();
        if (
          input.environment !== environment ||
          publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original durable applied context changed');
        await assertRetainedExecutorAbsent(origin.directory, initialSource(origin.source));
        await assertIndependentClosure(freeze(structuredClone(origin.readerInputs)));
        await monitor?.assertOriginal();
        await evidence.assertOriginal();
        if (
          input.environment !== environment ||
          publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
        )
          throw new Error('Original durable applied context changed during closure');
        signal?.throwIfAborted();
        if (closed) throw new Error('Original durable applied cleanup retired during inspection');
      } catch (error) {
        refusal = error;
        throw error;
      }
    };
    await assertOriginal();
    return { store, origin: freeze(origin), assertOriginal, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Preserve the issued successful apply proof before a destroy plan replaces
 * its checkpoint. Credential bytes, failed flags and public journals are not created. */
async function persistSuccessfulGcpCleanupOrigin(
  input: Omit<GcpAppliedSourceCleanupResumeInput, 'reference' | 'reviewReference'> & {
    readonly source: Source;
    readonly origin: GcpAppliedSourceTeardownOrigin | InitialGcpCleanupOrigin;
    readonly receipt: PlanReceipt;
    readonly readerInputs: Readonly<Record<string, OriginalInputBinding>>;
  },
  signal?: AbortSignal,
) {
  const intent = structuredClone(input.intent),
    receipt = structuredClone(input.receipt);
  const source = structuredClone(input.source),
    readerInputs = structuredClone(input.readerInputs);
  const environment = input.environment,
    contextHash = publicTerraformContextHash(intent, environment.XCSH_API_URL);
  const assertIndependentClosure = input.assertIndependentClosure.bind(input);
  const store = await storeFor(intent, input.executionDirectory);
  const readProof = () =>
    initialSource(source)
      ? readInitialGcpCleanupOrigin(input.origin as InitialGcpCleanupOrigin, intent)
      : readGcpAppliedSourceTeardownOrigin(input.origin as GcpAppliedSourceTeardownOrigin, intent);
  const proof = await readProof();
  if (proof.contextHash !== contextHash || proof.original.receiptFingerprint !== fingerprint(receipt))
    throw new Error('Original applied cleanup publisher context or receipt differs');
  const evidence = await openAuthority(intent, input.executionDirectory, source, receipt, proof);
  let current: Awaited<ReturnType<typeof currentSnapshot>> | undefined;
  let monitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
  try {
    const scopeInputs = Object.fromEntries(
      await Promise.all(
        scopeNames.map(async (name) => [
          name,
          (await readOwnedInstalledInput(join(input.executionDirectory, name))).binding,
        ]),
      ),
    );
    if (
      scopeInputs['main.tf.json'].sha256 !== receipt.configurationSha256 ||
      scopeInputs['.terraform.lock.hcl'].sha256 !== receipt.providerLockSha256
    )
      throw new Error('Original applied configuration hash differs');
    current = await currentSnapshot({ intent, receipt, directory: input.executionDirectory });
    if (
      (closedSource(source)
        ? !['applying', 'applied'].includes(String(current.journal.state))
        : current.journal.state !== 'applied') ||
      fingerprint(current.journal.receipt) !== fingerprint(receipt) ||
      current.plan.binding.sha256 !== receipt.planSha256 ||
      fingerprint(current.candidate.state) !== fingerprint(proof.owned.state) ||
      (!closedSource(source) && current.candidate.resources.length !== publicTerraformAddresses(intent).length)
    )
      throw new Error('Original successful applied checkpoint and complete state required');
    monitor = await monitorOriginalInputs(mergeInputs(evidence.inputs, scopeInputs, readerInputs));
    const guard = async () => {
      signal?.throwIfAborted();
      await monitor?.assertOriginal();
      await current?.monitor.assertOriginal();
      await readProof();
      await assertRetainedExecutorAbsent(input.executionDirectory, initialSource(source));
      await assertIndependentClosure(freeze(structuredClone(readerInputs)));
      await monitor?.assertOriginal();
      await current?.monitor.assertOriginal();
      if (
        input.environment !== environment ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== contextHash
      )
        throw new Error('Original applied cleanup publication context changed');
      signal?.throwIfAborted();
    };
    await guard();
    const id = fingerprint({
      intent,
      receipt,
      source,
      scopeInputs,
      readerInputs,
      state: current.candidate.state,
    }).slice(7);
    const stateSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-state.json`, current.state.bytes);
    const planSnapshot = await store.writeImmutableBytes(`immutable-origin-${id}-plan.bin`, current.plan.bytes);
    const checkpointSnapshot = await store.writeImmutableBytes(
      `immutable-origin-${id}-checkpoint.json`,
      current.checkpoint.bytes,
    );
    const origin: Origin = {
      schemaVersion: 1,
      kind: initialSource(source)
        ? closedSource(source)
          ? 'initial-gcp-closed-cleanup-origin'
          : 'initial-gcp-applied-cleanup-origin'
        : 'gcp-applied-source-cleanup-origin',
      intent,
      directory: input.executionDirectory,
      contextHash,
      receipt,
      source,
      proof,
      candidate: current.candidate,
      scopeInputs,
      readerInputs,
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    await guard();
    const reference = await store.writeImmutableBytes(
      `immutable-origin-${id}.json`,
      Buffer.from(JSON.stringify(origin)),
    );
    await guard();
    return freeze({ reference, ownership: proof.owned, original: proof.original, executionAuthorized: false as const });
  } finally {
    current?.monitor.close();
    monitor?.close();
    evidence.close();
  }
}
function assertReview(origin: Origin, review: CleanupReview, before: Candidate) {
  const { planHash, ...body } = review;
  assertDelete(
    origin,
    review.savedPlan,
    before.resources.map((row) => row.address),
  );
  if (
    (initialSource(origin.source)
      ? review.schemaVersion !== 1 ||
        !('kind' in review) ||
        review.kind !== 'initial-gcp-qualification-cleanup-review' ||
        review.executionAuthorized !== false ||
        review.publicationQualified !== false
      : review.schemaVersion !== 3) ||
    review.operation !== 'teardown' ||
    review.engine !== 'terraform' ||
    review.intentFingerprint !== fingerprint(origin.intent) ||
    review.ownershipHash !== fingerprint(origin.proof.owned) ||
    fingerprint('original' in review ? review.original : review.originalAuthorization) !==
      fingerprint(origin.proof.original) ||
    fingerprint(review.state) !== fingerprint(before.state) ||
    fingerprint(body) !== planHash ||
    fingerprint(review.remaining.slice().sort()) !== fingerprint(before.resources.map((row) => row.address).sort())
  )
    throw new Error('Original durable applied cleanup review differs');
  assertCandidate(origin, before);
}
export async function persistGcpAppliedSourceCleanupReview(
  input: GcpAppliedSourceCleanupResumeInput & { readonly review: CleanupReview },
  signal?: AbortSignal,
) {
  const source = await loadOrigin(input, signal);
  let current: Awaited<ReturnType<typeof currentSnapshot>> | undefined;
  try {
    current = await currentSnapshot(source.origin);
    assertReview(source.origin, input.review, current.candidate);
    const age = Date.now() - Date.parse(input.review.createdAt);
    if (
      !Number.isFinite(age) ||
      age >= 300000 ||
      age < -5000 ||
      current.journal.state !== 'planned' ||
      fingerprint(current.journal.receipt) !== fingerprint(input.review.savedPlan) ||
      current.plan.binding.sha256 !== input.review.savedPlan.planSha256
    )
      throw new Error('Current original applied cleanup review is stale or differs');
    await verifyCurrent(input, source.origin, current.candidate, signal);
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    const id = input.review.planHash.slice(7);
    const stateSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-state.json`,
      current.state.bytes,
    );
    const planSnapshot = await source.store.writeImmutableBytes(`immutable-review-${id}-plan.bin`, current.plan.bytes);
    const checkpointSnapshot = await source.store.writeImmutableBytes(
      `immutable-review-${id}-checkpoint.json`,
      current.checkpoint.bytes,
    );
    const review: Review = {
      schemaVersion: 1,
      kind: 'gcp-applied-source-cleanup-review',
      origin: input.reference,
      review: structuredClone(input.review),
      candidate: current.candidate,
      stateSnapshot,
      planSnapshot,
      checkpointSnapshot,
    };
    const reference = await source.store.writeImmutableBytes(
      `immutable-review-${id}.json`,
      Buffer.from(JSON.stringify(review)),
    );
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    return Object.freeze({ reference, executionAuthorized: false as const });
  } finally {
    current?.monitor.close();
    source.close();
  }
}

/** Validate a fresh original subset without running Terraform, rewriting its
 * checkpoint or granting action authority. The caller issues the opaque origin. */
async function inspectSuccessfulGcpCleanupResume(input: GcpAppliedSourceCleanupResumeInput, signal?: AbortSignal) {
  const source = await loadOrigin(input, signal);
  let current: Awaited<ReturnType<typeof currentSnapshot>> | undefined;
  let reviewMonitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
  let release: (() => Promise<void>) | undefined;
  let returned = false;
  try {
    release = await acquireProcessLock(join(source.store.directory, '.gcp-cleanup-resume-lock'));
    current = await currentSnapshot(source.origin);
    assertCandidate(source.origin, current.candidate);
    const receipt = current.journal.receipt as PlanReceipt;
    if (current.plan.binding.sha256 !== receipt.planSha256) throw new Error('Current applied cleanup binary differs');
    const { absent, remaining } = await verifyCurrent(input, source.origin, current.candidate, signal);
    let review: Review | undefined;
    if (input.reviewReference) {
      review = decodeEvidenceObject(await source.store.readImmutableBytes(input.reviewReference)) as unknown as Review;
      if (
        review.schemaVersion !== 1 ||
        review.kind !== 'gcp-applied-source-cleanup-review' ||
        fingerprint(review.origin) !== fingerprint(input.reference)
      )
        throw new Error('Original applied immutable review differs');
      const before = readGcpCaptureCleanupStateCandidate({
        intent: input.intent,
        createReceipt: source.origin.receipt,
        bytes: await source.store.readImmutableBytes(review.stateSnapshot),
        expectedStateSha256: review.candidate.state.sha256,
      });
      const checkpoint = decodeEvidenceObject(await source.store.readImmutableBytes(review.checkpointSnapshot));
      await source.store.readImmutableBytes(review.planSnapshot);
      assertReview(source.origin, review.review, before);
      if (
        fingerprint(before) !== fingerprint(review.candidate) ||
        checkpoint.state !== 'planned' ||
        fingerprint(checkpoint.receipt) !== fingerprint(review.review.savedPlan) ||
        review.planSnapshot.binding.sha256 !== review.review.savedPlan.planSha256 ||
        current.candidate.state.serial < before.state.serial
      )
        throw new Error('Original applied immutable review snapshots differ');
      reviewMonitor = await monitorOriginalInputs({
        review: input.reviewReference.binding,
        state: review.stateSnapshot.binding,
        plan: review.planSnapshot.binding,
        checkpoint: review.checkpointSnapshot.binding,
      });
    }
    let mode: 'original' | 'planned-destroy' | 'partial-replan-required' | 'completed-readonly';
    if (!remaining.length && closedSource(source.origin.source) && source.origin.candidate.resources.length === 0) {
      if (receipt.operation === undefined) {
        if (
          !['applying', 'applied'].includes(String(current.journal.state)) ||
          fingerprint(receipt) !== fingerprint(source.origin.receipt) ||
          fingerprint(current.candidate.state) !== fingerprint(source.origin.candidate.state)
        )
          throw new Error('Original empty closed create checkpoint differs');
        mode = 'original';
      } else {
        if (
          review?.candidate.resources.length !== 0 ||
          !receipt.noChanges ||
          receipt.operation !== 'destroy' ||
          current.journal.state !== 'planned' ||
          fingerprint(receipt) !== fingerprint(review.review.savedPlan) ||
          fingerprint(current.candidate.state) !== fingerprint(review.candidate.state)
        )
          throw new Error('Original reviewed empty closed cleanup state differs');
        mode = 'planned-destroy';
      }
    } else if (!remaining.length) {
      if (
        !review?.candidate.resources.length ||
        current.candidate.state.serial <= review.candidate.state.serial ||
        receipt.operation !== 'destroy'
      )
        throw new Error('Original reviewed applied destroy required for completed cleanup');
      if (receipt.noChanges) {
        assertDelete(source.origin, receipt, []);
        if (current.journal.state !== 'planned') throw new Error('Final empty destroy checkpoint differs');
      } else if (
        !['applying', 'applied'].includes(String(current.journal.state)) ||
        fingerprint(receipt) !== fingerprint(review.review.savedPlan)
      )
        throw new Error('Completed original applied destroy checkpoint differs');
      mode = 'completed-readonly';
    } else if (receipt.operation === 'destroy') {
      if (
        !review ||
        fingerprint(receipt) !== fingerprint(review.review.savedPlan) ||
        !['planned', 'applying', 'applied'].includes(String(current.journal.state))
      )
        throw new Error('Original current reviewed applied destroy required');
      mode =
        current.journal.state === 'planned' &&
        fingerprint(current.candidate.state) === fingerprint(review.candidate.state)
          ? 'planned-destroy'
          : 'partial-replan-required';
    } else {
      if (
        (closedSource(source.origin.source)
          ? !['applying', 'applied'].includes(String(current.journal.state))
          : current.journal.state !== 'applied') ||
        fingerprint(receipt) !== fingerprint(source.origin.receipt) ||
        fingerprint(current.candidate.state) !== fingerprint(source.origin.candidate.state)
      )
        throw new Error('Original successful create checkpoint differs');
      mode = 'original';
    }
    await source.assertOriginal();
    await current.monitor.assertOriginal();
    await reviewMonitor?.assertOriginal();
    const close = () => {
      source.close();
      current?.monitor.close();
      reviewMonitor?.close();
    };
    const assertOriginal = async () => {
      await source.assertOriginal();
      await reviewMonitor?.assertOriginal();
    };
    await release();
    release = undefined;
    const result = Object.freeze({
      proof: source.origin.proof,
      createReceipt: source.origin.receipt,
      state: current.candidate.state,
      mode,
      absent: freeze(absent),
      remaining: freeze(remaining),
      executionAuthorized: false as const,
      requiresNewReviewedPlan:
        mode === 'partial-replan-required' ||
        (mode === 'planned-destroy' && Boolean(review && Date.now() - Date.parse(review.review.createdAt) >= 300000)),
      assertOriginal,
      close,
    });
    returned = true;
    return result;
  } finally {
    try {
      await release?.();
    } finally {
      if (!returned) {
        current?.monitor.close();
        reviewMonitor?.close();
        source.close();
      }
    }
  }
}

type PersistInput = Parameters<typeof persistSuccessfulGcpCleanupOrigin>[0];
/** Public entry points preserve their distinct authority types while sharing
 * state snapshots, reviewed deletion and readonly recovery checks. */
export async function persistGcpAppliedSourceCleanupOrigin(
  input: PersistInput & { source: GcpSourceCampaignInputs; origin: GcpAppliedSourceTeardownOrigin },
  signal?: AbortSignal,
) {
  const result = await persistSuccessfulGcpCleanupOrigin(input, signal);
  if (result.original.kind !== 'applied-source-qualification')
    throw new Error('Original worker cleanup authority required');
  return Object.freeze({ ...result, original: result.original });
}
export async function persistInitialGcpAppliedCleanupOrigin(
  input: PersistInput & { source: InitialSource; origin: InitialGcpCleanupOrigin },
  signal?: AbortSignal,
) {
  const result = await persistSuccessfulGcpCleanupOrigin(input, signal);
  if (result.original.kind !== 'initial-gcp-qualification-cleanup')
    throw new Error('Original initial cleanup authority required');
  return Object.freeze({ ...result, original: result.original });
}
export async function inspectGcpAppliedSourceCleanupResume(
  input: GcpAppliedSourceCleanupResumeInput,
  signal?: AbortSignal,
) {
  const result = await inspectSuccessfulGcpCleanupResume(input, signal);
  if ('storageDirectory' in result.proof) {
    result.close();
    throw new Error('Original worker cleanup authority required');
  }
  return Object.freeze({ ...result, proof: result.proof });
}
export async function inspectInitialGcpAppliedCleanupResume(
  input: GcpAppliedSourceCleanupResumeInput,
  signal?: AbortSignal,
) {
  const result = await inspectSuccessfulGcpCleanupResume(input, signal);
  if (!('storageDirectory' in result.proof)) {
    result.close();
    throw new Error('Original initial cleanup authority required');
  }
  return Object.freeze({ ...result, proof: result.proof });
}
