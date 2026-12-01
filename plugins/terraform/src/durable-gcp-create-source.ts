import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { readGcpCaptureCleanupStateCandidate } from '../../gcloud/src/ce/capture-cleanup-state';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import { readInitialGcpCleanupAuthority } from '../../gcloud/src/ce/initial-qualification-cleanup-origin';
import { publicTerraformContextHash } from '../../gcloud/src/ce/terraform-context';
import type { GcpCeIntent } from '../../gcloud/src/ce/types';
import { CeDeploymentStore, type CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import type { CePlatformService } from '../../platform/src/ce/service';
import { decodeEvidenceObject } from './evidence-json';
import { recoverInstalledCreateReaderReference } from './installed-reader-input-retention';
import { readOwnedInstalledInput } from './installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import type { Deployment, PlanReceipt } from './runner';
import { assertUnsubmittedGcpCreateSource, type UnsubmittedGcpCreateSource } from './unsubmitted-gcp-create';

export interface InstalledGcpCleanupOrigin {
  readonly reference: CeImmutableRecord;
  readonly review: CeImmutableRecord;
  readonly approvedPlanHash: string;
}
export interface DurableGcpCreateSource {
  readonly readerReference: CeImmutableRecord;
  assertOriginal(): Promise<void>;
  close(): void;
}
const issued = new WeakMap<
  DurableGcpCreateSource,
  { owner: string; deployment: string; receipt: string; directory: string }
>();
export function assertDurableGcpCreateSource(
  value: DurableGcpCreateSource,
  owner: CeOwner,
  deployment: Deployment,
  receipt: PlanReceipt,
  directory: string,
) {
  const proof = issued.get(value);
  if (
    !proof ||
    proof.owner !== fingerprint(owner) ||
    proof.deployment !== fingerprint(deployment) ||
    proof.receipt !== fingerprint(receipt) ||
    proof.directory !== directory
  )
    throw new Error('Original source-issued durable GCP create proof required');
}
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const identityFields = [
  'name',
  'project',
  'self_link',
  'zone',
  'region',
  'namespace',
  'site_name',
  'id',
  'instance_id',
  'disk_id',
  'numeric_id',
  'subnetwork_id',
  'creation_timestamp',
  'creation_identity_sha256',
] as const;
function identityRows(bytes: Uint8Array) {
  const state = decodeEvidenceObject(bytes);
  const result = new Map<string, string>();
  for (const row of state.resources as {
    mode: string;
    type: string;
    name: string;
    instances: { attributes: Record<string, unknown> }[];
  }[]) {
    if (row.mode === 'data') continue;
    const attributes = row.instances[0].attributes;
    result.set(
      `${row.type}.${row.name}`,
      fingerprint(
        Object.fromEntries(
          identityFields.filter((key) => Object.hasOwn(attributes, key)).map((key) => [key, attributes[key]]),
        ),
      ),
    );
  }
  return result;
}
const familyNames = ['capture-cleanup-verification', 'applied-source-cleanup-verification'] as const;
function bounded(record: CeImmutableRecord, maximum: number) {
  const size = Number(record?.binding?.expectedIdentity?.size);
  if (!Number.isSafeInteger(size) || size < 1 || size > maximum)
    throw new Error('Bounded original durable GCP evidence required');
}
/** Read preserved create evidence from its existing owned origin. No current
 * destroy checkpoint is adopted as create, and no replacement snapshot is written. */
export async function openDurableGcpCreateSource(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  original: InstalledGcpCleanupOrigin;
  platform: CePlatformService;
}): Promise<DurableGcpCreateSource> {
  const store = input.store,
    owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    original = structuredClone(input.original),
    platform = input.platform;
  const directory = join(store.directory, owner.deploymentId);
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash(deployment.configuration) ||
    receipt.providerLockSha256 !== hash(deployment.providerLock)
  )
    throw new Error('Original durable GCP deployment scope differs');
  const readerReference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  const reader = decodeEvidenceObject(await store.readImmutableBytes(readerReference));
  const family = familyNames.find(
    (name) =>
      original.reference?.binding?.path ===
      join(directory, name, 'admissions', basename(store.directory), original.reference.name),
  );
  if (!family) throw new Error('Original owned GCP cleanup origin path required');
  bounded(original.reference, 16 * 1024 * 1024);
  // Require the existing source before opening its owning store; absent input
  // cannot cause a new admission or a reconstructed record.
  await readOwnedInstalledInput(original.reference.binding.path, 16 * 1024 * 1024);
  const originStore = await CeDeploymentStore.open(join(directory, family, 'admissions'), owner);
  const origin = decodeEvidenceObject(await originStore.readImmutableBytes(original.reference));
  const applied = family === 'applied-source-cleanup-verification';
  const closed = origin.kind === 'initial-gcp-closed-cleanup-origin';
  if (
    origin.schemaVersion !== 1 ||
    (applied
      ? !['initial-gcp-applied-cleanup-origin', 'initial-gcp-closed-cleanup-origin'].includes(String(origin.kind))
      : origin.kind !== 'gcp-capture-cleanup-origin') ||
    origin.directory !== directory ||
    fingerprint(origin.receipt) !== fingerprint(receipt) ||
    fingerprint(origin.readerInputs) !== fingerprint(reader.readerInputs)
  )
    throw new Error('Original durable GCP create origin or readers differ');
  const intent = origin.intent as GcpCeIntent;
  if (
    intent?.engine !== 'terraform' ||
    intent.schemaVersion !== 2 ||
    intent.project !== owner.account ||
    intent.region !== owner.region ||
    intent.deploymentName !== owner.deploymentId
  )
    throw new Error('Original durable GCP intent owner differs');
  const authority = await readInitialGcpCleanupAuthority({
    runtime: { store },
    intent,
    review: original.review,
    approvedPlanHash: original.approvedPlanHash,
  });
  if (fingerprint(authority.review.savedPlan) !== fingerprint(receipt))
    throw new Error('Original durable GCP consumed authority receipt differs');
  const scope = origin.scopeInputs as Record<string, OriginalInputBinding>;
  const required = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    ...(applied ? [] : ['lock:claim.json', 'lock:lifetime.json', 'lock:capture-unresolved.json']),
  ];
  if (!scope || fingerprint(Object.keys(scope).sort()) !== fingerprint(required.sort()))
    throw new Error('Original durable GCP source coverage differs');
  for (const name of required) {
    const expected = name.startsWith('lock:')
      ? join(directory, '.terraform-executor-lock', name.slice(5))
      : join(directory, name);
    if (scope[name]?.path !== expected) throw new Error('Original durable GCP source path differs');
  }
  if (
    scope['main.tf.json'].sha256 !== receipt.configurationSha256 ||
    scope['.terraform.lock.hcl'].sha256 !== receipt.providerLockSha256
  )
    throw new Error('Original durable GCP source configuration differs');
  const manifest = decodeEvidenceObject((await readOwnedInstalledInput(scope['deployment.json'].path, 65536)).bytes);
  if (
    manifest.schemaVersion !== 1 ||
    manifest.engine !== 'terraform' ||
    manifest.stage !== undefined ||
    manifest.deploymentId !== deployment.deploymentId ||
    fingerprint(manifest.scope) !== fingerprint(deployment.scope) ||
    manifest.backendIdentity !== deployment.backendIdentity ||
    manifest.terraformVersion !== deployment.terraformVersion ||
    manifest.configurationSha256 !== receipt.configurationSha256 ||
    manifest.providerLockSha256 !== receipt.providerLockSha256
  )
    throw new Error('Original durable GCP deployment manifest differs');
  const stateSnapshot = origin.stateSnapshot as CeImmutableRecord,
    planSnapshot = origin.planSnapshot as CeImmutableRecord,
    checkpointSnapshot = origin.checkpointSnapshot as CeImmutableRecord;
  bounded(stateSnapshot, 16 * 1024 * 1024);
  bounded(planSnapshot, 16 * 1024 * 1024);
  bounded(checkpointSnapshot, 65536);
  const originalStateBytes = await originStore.readImmutableBytes(stateSnapshot);
  const candidate = readGcpCaptureCleanupStateCandidate({
    intent,
    createReceipt: receipt,
    bytes: originalStateBytes,
    expectedStateSha256: (origin.candidate as { state: { sha256: string } }).state.sha256,
  });
  if (decodeEvidenceObject(originalStateBytes).terraform_version !== deployment.terraformVersion)
    throw new Error('Original durable GCP state Terraform version differs');
  const originalIdentities = identityRows(originalStateBytes);
  const checkpoint = decodeEvidenceObject(await originStore.readImmutableBytes(checkpointSnapshot));
  await originStore.readImmutableBytes(planSnapshot);
  const ownership = (applied ? (origin.proof as { owned: unknown })?.owned : origin.ownership) as {
    complete?: boolean;
    intentFingerprint: string;
    receiptFingerprint: string;
    state: unknown;
    addresses: string[];
  };
  if (
    fingerprint(candidate) !== fingerprint(origin.candidate) ||
    planSnapshot.binding.sha256 !== receipt.planSha256 ||
    fingerprint(checkpoint.receipt) !== fingerprint(receipt) ||
    (applied && !closed
      ? checkpoint.state !== 'applied'
      : !['applying', 'applied'].includes(String(checkpoint.state))) ||
    !ownership ||
    ownership.intentFingerprint !== fingerprint(intent) ||
    ownership.receiptFingerprint !== fingerprint(receipt) ||
    fingerprint(ownership.state) !== fingerprint(candidate.state) ||
    fingerprint(ownership.addresses.slice().sort()) !==
      fingerprint(candidate.resources.map((row) => row.address).sort()) ||
    (applied && !closed && ownership.complete !== true)
  )
    throw new Error('Original durable GCP create snapshots or ownership differ');
  if (applied) {
    const source = origin.source as { kind: string; review: CeImmutableRecord; approvedPlanHash: string };
    const proof = origin.proof as {
      original: {
        reviewSourceSha256: string;
        authorizationSourceSha256: string;
        receiptFingerprint: string;
        planHash: string;
      };
    };
    if (
      source?.kind !== (closed ? 'initial-gcp-closed-authority' : 'initial-gcp-applied-authority') ||
      fingerprint(source.review) !== fingerprint(original.review) ||
      source.approvedPlanHash !== original.approvedPlanHash ||
      proof?.original?.reviewSourceSha256 !== original.review.binding.sha256 ||
      proof.original.authorizationSourceSha256 !== authority.authorizationRecord.binding.sha256 ||
      proof.original.receiptFingerprint !== fingerprint(receipt) ||
      proof.original.planHash !== original.approvedPlanHash
    )
      throw new Error('Original durable GCP applied authority differs');
  }
  if (!platform.gcpObservations) throw new Error('Normal Platform selected GCP context required');
  const observations = await platform.gcpObservations(owner, intent.platformContext);
  const readEnvironment = observations.terraformEnvironment?.bind(observations);
  if (!readEnvironment) throw new Error('Normal Platform GCP cleanup environment required');
  const inputs: Record<string, OriginalInputBinding> = {
    ...Object.fromEntries(Object.entries(scope).map(([name, value]) => [`scope:${name}`, value])),
    reader: readerReference.binding,
    origin: original.reference.binding,
    state: stateSnapshot.binding,
    plan: planSnapshot.binding,
    checkpoint: checkpointSnapshot.binding,
    review: original.review.binding,
    authorization: authority.authorizationRecord.binding,
  };
  const monitor = await monitorOriginalInputs(inputs);
  let retired = false,
    refusal: unknown;
  const close = () => {
    retired = true;
    monitor.close();
  };
  const assertOriginal = async () => {
    if (retired) throw new Error('Original durable GCP create proof retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      await originStore.verify();
      if (applied) {
        try {
          await lstat(join(directory, '.terraform-executor-lock', 'capture-unresolved.json'));
          throw new Error('Retained capture failure cannot enter successful durable cleanup');
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
      if (fingerprint(store.owner) !== fingerprint(owner) || fingerprint(originStore.owner) !== fingerprint(owner))
        throw new Error('Original durable GCP owner changed');
      await store.readImmutableBytes(readerReference);
      await store.readImmutableBytes(original.review);
      await store.readImmutableBytes(authority.authorizationRecord);
      const environment = await readEnvironment();
      if (
        !environment.XCSH_API_TOKEN ||
        publicTerraformContextHash(intent, environment.XCSH_API_URL) !== origin.contextHash
      )
        throw new Error('Original durable GCP selected context changed');
      const current = await readOwnedInstalledInput(join(directory, 'terraform.tfstate'), 16 * 1024 * 1024);
      if (decodeEvidenceObject(current.bytes).terraform_version !== deployment.terraformVersion)
        throw new Error('Original durable GCP current state Terraform version changed');
      const state = readGcpCaptureCleanupStateCandidate({
        intent,
        createReceipt: receipt,
        bytes: current.bytes,
        expectedStateSha256: current.binding.sha256,
      });
      const originalIds = new Map(candidate.resources.map((row) => [row.address, row.id]));
      const currentIdentities = identityRows(current.bytes);
      if (
        state.state.lineage !== candidate.state.lineage ||
        state.state.serial < candidate.state.serial ||
        (state.state.serial === candidate.state.serial && state.state.sha256 !== candidate.state.sha256) ||
        state.resources.some(
          (row) =>
            originalIds.get(row.address) !== row.id ||
            originalIdentities.get(row.address) !== currentIdentities.get(row.address),
        )
      )
        throw new Error('Original durable GCP current state lineage or identities changed');
      await monitor.assertOriginal();
      await store.verify();
      if (retired) throw new Error('Original durable GCP proof retired during verification');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertOriginal();
    const proof = Object.freeze({ readerReference, assertOriginal, close });
    issued.set(proof, {
      owner: fingerprint(owner),
      deployment: fingerprint(deployment),
      receipt: fingerprint(receipt),
      directory,
    });
    return proof;
  } catch (error) {
    close();
    throw error;
  }
}

/** Adapt only a verified no-submission source to the existing original reader recovery. */
export function durableUnsubmittedGcpCreateSource(
  source: UnsubmittedGcpCreateSource,
  owner: CeOwner,
  deployment: Deployment,
  receipt: PlanReceipt,
  directory: string,
): DurableGcpCreateSource {
  assertUnsubmittedGcpCreateSource(source, owner, deployment, receipt);
  if (source.originalInputs['deployment.json'].path !== join(directory, 'deployment.json'))
    throw new Error('Original no-submission durable directory differs');
  const durable = Object.freeze({
    readerReference: source.readerReference,
    assertOriginal: source.assertOriginal,
    close: source.close,
  });
  issued.set(durable, {
    owner: fingerprint(owner),
    deployment: fingerprint(deployment),
    receipt: fingerprint(receipt),
    directory,
  });
  return durable;
}
