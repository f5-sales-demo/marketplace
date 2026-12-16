import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore, CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import type { CeOwner } from '../../platform/src/ce/runtime';
import { type ClosedGcpCreateReaders, readClosedGcpCreateReaderReference } from './closed-gcp-create-readers';
import { decodeEvidenceObject } from './evidence-json';
import { recoverInstalledCreateReaderReference } from './installed-reader-input-retention';
import { readOwnedInstalledInput } from './installed-runtime';
import type { OriginalInstalledRuntimeGroup } from './installed-runtime-source-closure';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import { assertOriginalReaderGroupInputs } from './original-reader-group-closure';
import {
  assertOriginalTerraformPlanProjection,
  type Deployment,
  type OriginalTerraformPlanProjection,
  type PlanReceipt,
} from './runner';

const originalFiles = [
  'deployment.json',
  'main.tf.json',
  '.terraform.lock.hcl',
  'deployment.tfrc',
  'saved.tfplan',
  'plan-receipt.json',
] as const;
const staticFiles = originalFiles.slice(0, 4);
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
function receiptName(receipt: PlanReceipt, reference = false) {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    !receipt.changes.length ||
    receipt.changes.some((r) => !Array.isArray(r.actions) || r.actions.join(',') !== 'create') ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256)
  )
    throw new Error('Original resource-only GCP create receipt required');
  return `immutable-gcp-unsubmitted-${reference ? 'reference' : 'create'}-${receipt.planSha256}.json`;
}
type ParentIdentity = NonNullable<OriginalInputBinding['expectedParentIdentity']>;
function originalParent(binding: OriginalInputBinding): ParentIdentity {
  const parent = binding.expectedParentIdentity;
  if (!parent) throw new Error('Original source parent identity required');
  return parent;
}

async function assertAbsent(directory: string, parent: ParentIdentity, includeRunnerLock = true) {
  const value = await lstat(directory, { bigint: true });
  if (
    !value.isDirectory() ||
    value.isSymbolicLink() ||
    (await realpath(directory)) !== directory ||
    ['dev', 'ino', 'uid', 'mode'].some(
      (k) => String(value[k as keyof typeof value]) !== parent[k as keyof ParentIdentity],
    )
  )
    throw new Error('Original unsubmitted execution directory changed');
  for (const name of [
    'terraform.tfstate',
    '.terraform-executor-lock',
    ...(includeRunnerLock ? ['.runner-lock'] : []),
  ]) {
    try {
      await lstat(join(directory, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    throw new Error('Original unsubmitted state or executor lock is no longer absent');
  }
}
export interface InstalledGcpCreateSubmission {
  admit(projection: OriginalTerraformPlanProjection): Promise<void>;
  /** Calling the executor is conservatively treated as a possible submission, even when it fails. */
  invokeNative<T>(operation: () => Promise<T>): Promise<T>;
  retireAndRetain(capture: ClosedGcpCreateReaders): Promise<CeImmutableRecord | undefined>;
  readReference(): Promise<CeImmutableRecord>;
}
/** The owning installed producer tracks invocation in memory. A checkpoint,
 * missing state or caller boolean can never issue a no-submission statement. */
export function createInstalledGcpCreateSubmission(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
}): InstalledGcpCreateSubmission {
  const store = input.store,
    owner = freeze(structuredClone(input.owner)),
    deployment = freeze(structuredClone(input.deployment)),
    directory = join(store.directory, owner.deploymentId);
  const storeDirectory = store.directory;
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.backendIdentity !== `local:${owner.deploymentId}`
  )
    throw new Error('Original local GCP creation owner required');
  let attempted = false,
    invocationAttempted = false,
    nativeInvoked = false,
    retired = false,
    active = 0;
  let originalProjection: OriginalTerraformPlanProjection | undefined;
  let receipt: PlanReceipt | undefined;
  let files: Record<string, Awaited<ReturnType<typeof readOwnedInstalledInput>>> | undefined;
  let monitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
  let publishing: Promise<CeImmutableRecord | undefined> | undefined;
  let capture: ClosedGcpCreateReaders | undefined;
  let saved: CeImmutableRecord | undefined, publication: CeImmutableRecord | undefined;
  let snapshots: Record<string, CeImmutableRecord> | undefined;
  let reader: CeImmutableRecord | undefined;
  let failure: unknown;
  const scope = async () => {
    await store.verify();
    if (store.directory !== storeDirectory || fingerprint(store.owner) !== fingerprint(owner))
      throw new Error('Original unsubmitted source storage changed');
  };
  const verifyPublished = async () => {
    if (!saved || !publication || !receipt || !snapshots || !reader || !files || !capture)
      throw new Error('Original no-submission source has not been issued');
    if (failure) throw failure;
    const originalFiles = files;
    const inputs: Record<string, OriginalInputBinding> = {
      proof: saved.binding,
      publication: publication.binding,
      reader: reader.binding,
      ...Object.fromEntries(Object.entries(snapshots).map(([name, ref]) => [`snapshot:${name}`, ref.binding])),
      ...Object.fromEntries(staticFiles.map((name) => [`current:${name}`, originalFiles[name].binding])),
    };
    const current = await monitorOriginalInputs(inputs);
    try {
      await scope();
      await current.assertOriginal();
      await assertAbsent(directory, originalParent(files['deployment.json'].binding));
      await capture.assertIndependentClosure();
      if (fingerprint(await capture.readReference()) !== fingerprint(reader))
        throw new Error('Original unsubmitted reader reference differs');
      const issued = decodeEvidenceObject(await store.readImmutableBytes(publication));
      if (
        issued.schemaVersion !== 1 ||
        issued.kind !== 'original-installed-gcp-unsubmitted-create-reference' ||
        fingerprint(issued.owner) !== fingerprint(owner) ||
        fingerprint(issued.createReceipt) !== fingerprint(receipt) ||
        fingerprint(issued.reference) !== fingerprint(saved)
      )
        throw new Error('Original no-submission publication differs');
      const record = decodeEvidenceObject(await store.readImmutableBytes(saved));
      if (
        record.schemaVersion !== 1 ||
        record.kind !== 'original-installed-gcp-unsubmitted-create' ||
        record.nativeExecutorInvoked !== false ||
        record.executionAuthorized !== false ||
        record.publicationQualified !== false ||
        record.executionDirectory !== directory ||
        fingerprint(record.state) !==
          fingerprint({ presence: 'absent', directoryIdentity: originalParent(files['deployment.json'].binding) }) ||
        fingerprint(record.owner) !== fingerprint(owner) ||
        fingerprint(record.createReceipt) !== fingerprint(receipt) ||
        fingerprint(record.readerReference) !== fingerprint(reader) ||
        fingerprint(record.snapshots) !== fingerprint(snapshots) ||
        fingerprint(record.originalInputs) !==
          fingerprint(Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.binding])))
      )
        throw new Error('Original no-submission proof differs');
      for (const [name, ref] of Object.entries(snapshots))
        if (hash(await store.readImmutableBytes(ref)) !== files[name].binding.sha256)
          throw new Error('Original no-submission snapshot differs');
      await assertAbsent(directory, originalParent(files['deployment.json'].binding));
      await capture.assertIndependentClosure();
      await current.assertOriginal();
      await scope();
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      current.close();
    }
  };
  return Object.freeze({
    async admit(projection: OriginalTerraformPlanProjection) {
      if (retired) throw new Error('Original GCP create producer retired');
      if (attempted) throw new Error('Original GCP create source is already bound');
      attempted = true;
      try {
        await assertOriginalTerraformPlanProjection(projection);
        const candidate = structuredClone(projection.receipt) as PlanReceipt;
        receiptName(candidate);
        if (
          projection.directory !== directory ||
          fingerprint(projection.scope) !== fingerprint(deployment.scope) ||
          projection.terraformVersion !== deployment.terraformVersion ||
          candidate.deploymentId !== owner.deploymentId ||
          candidate.backendIdentity !== deployment.backendIdentity ||
          candidate.configurationSha256 !== hash(deployment.configuration) ||
          candidate.providerLockSha256 !== hash(deployment.providerLock)
        )
          throw new Error('Original unsubmitted creation source scope differs');
        const original: Record<string, Awaited<ReturnType<typeof readOwnedInstalledInput>>> = Object.fromEntries(
          await Promise.all(
            originalFiles.map(async (name) => [
              name,
              await readOwnedInstalledInput(
                join(directory, name),
                ['saved.tfplan', 'main.tf.json'].includes(name) ? 16 * 1024 * 1024 : 65536,
              ),
            ]),
          ),
        );
        const { configuration, providerLock, ...identity } = deployment;
        const manifest = {
          ...identity,
          configurationSha256: hash(configuration),
          providerLockSha256: hash(providerLock),
        };
        const journal = decodeEvidenceObject(original['plan-receipt.json'].bytes);
        if (
          fingerprint(decodeEvidenceObject(original['deployment.json'].bytes)) !== fingerprint(manifest) ||
          original['main.tf.json'].binding.sha256 !== candidate.configurationSha256 ||
          original['.terraform.lock.hcl'].binding.sha256 !== candidate.providerLockSha256 ||
          original['saved.tfplan'].binding.sha256 !== candidate.planSha256 ||
          journal.state !== 'applying' ||
          fingerprint(journal.receipt) !== fingerprint(candidate)
        )
          throw new Error('Original applying source inputs differ');
        monitor = await monitorOriginalInputs(
          Object.fromEntries(Object.entries(original).map(([name, f]) => [name, f.binding])),
        );
        await monitor.assertOriginal();
        await assertOriginalTerraformPlanProjection(projection);
        await scope();
        files = original;
        receipt = freeze(candidate);
        originalProjection = projection;
      } catch (error) {
        monitor?.close();
        throw error;
      }
    },
    async invokeNative<T>(operation: () => Promise<T>): Promise<T> {
      if (retired) throw new Error('Original GCP create producer retired');
      if (!receipt || !monitor || !originalProjection || invocationAttempted)
        throw new Error('One original GCP create invocation required');
      // Reserve synchronously before yielding; concurrent retirement or another call cannot win.
      invocationAttempted = true;
      active++;
      try {
        await scope();
        await assertOriginalTerraformPlanProjection(originalProjection);
        await monitor.assertOriginal();
        await assertOriginalTerraformPlanProjection(originalProjection);
        // Set before entering the executor: a thrown or interrupted call stays unproven.
        nativeInvoked = true;
        return await operation();
      } finally {
        active--;
      }
    },
    retireAndRetain(originalCapture: ClosedGcpCreateReaders) {
      if (active) return Promise.reject(new Error('Original GCP native invocation remains in flight'));
      retired = true;
      publishing ??= (async () => {
        try {
          if (!receipt || !files || !monitor || nativeInvoked) return undefined;
          try {
            await lstat(join(directory, 'terraform.tfstate'));
            return undefined;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          capture = originalCapture;
          await scope();
          await monitor.assertOriginal();
          await assertAbsent(directory, originalParent(files['deployment.json'].binding));
          reader = await readClosedGcpCreateReaderReference({
            store,
            owner,
            deployment,
            receipt,
            capture: originalCapture,
          });
          await monitor.assertOriginal();
          snapshots = {};
          for (const name of originalFiles)
            snapshots[name] = await store.writeImmutableBytes(
              `immutable-gcp-unsubmitted-${receipt.planSha256}-${name.replaceAll('.', '_')}.json`,
              files[name].bytes,
            );
          const record = {
            schemaVersion: 1,
            kind: 'original-installed-gcp-unsubmitted-create',
            owner,
            executionDirectory: directory,
            createReceipt: receipt,
            readerReference: reader,
            originalInputs: Object.fromEntries(Object.entries(files).map(([name, f]) => [name, f.binding])),
            snapshots,
            state: { presence: 'absent', directoryIdentity: files['deployment.json'].binding.expectedParentIdentity },
            nativeExecutorInvoked: false,
            executionAuthorized: false,
            publicationQualified: false,
          };
          await assertAbsent(directory, originalParent(files['deployment.json'].binding));
          await originalCapture.assertIndependentClosure();
          saved = await store.writeImmutableBytes(receiptName(receipt), Buffer.from(JSON.stringify(record)));
          publication = await store.writeImmutableBytes(
            receiptName(receipt, true),
            Buffer.from(
              JSON.stringify({
                schemaVersion: 1,
                kind: 'original-installed-gcp-unsubmitted-create-reference',
                owner,
                createReceipt: receipt,
                reference: saved,
              }),
            ),
          );
          await monitor.assertOriginal();
          await verifyPublished();
          return freeze(structuredClone(saved));
        } catch (error) {
          failure = error;
          throw error;
        } finally {
          monitor?.close();
        }
      })();
      return publishing.then(async (reference) => {
        if (reference) await verifyPublished();
        return reference;
      });
    },
    async readReference() {
      await publishing;
      if (!retired) throw new Error('Original GCP create producer retirement required');
      await verifyPublished();
      if (!saved) throw new Error('Original no-submission proof missing after verification');
      return freeze(structuredClone(saved));
    },
  });
}

/** The service reads only the owning producer's existing immutable statement. */
export async function readUnsubmittedGcpCreateReference(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  capture: ClosedGcpCreateReaders;
}): Promise<CeImmutableRecord> {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt),
    capture = input.capture,
    store = input.store;
  const name = receiptName(receipt);
  if (
    !capture.readUnsubmittedReference ||
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    receipt.deploymentId !== owner.deploymentId ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash(deployment.configuration) ||
    receipt.providerLockSha256 !== hash(deployment.providerLock)
  )
    throw new Error('Original source no-submission capability and receipt required');
  await store.verify();
  await capture.assertIndependentClosure();
  const reference = await capture.readUnsubmittedReference();
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    reference.name !== name ||
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-gcp-unsubmitted-create' ||
    record.nativeExecutorInvoked !== false ||
    record.executionAuthorized !== false ||
    record.publicationQualified !== false ||
    record.executionDirectory !== join(store.directory, owner.deploymentId) ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    fingerprint(store.owner) !== fingerprint(owner) ||
    fingerprint(record.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original source no-submission receipt or owner differs');
  await capture.assertIndependentClosure();
  await store.verify();
  await store.readImmutableBytes(reference);
  return freeze(structuredClone(reference));
}

export interface UnsubmittedGcpCreateSource {
  readonly executionAuthorized: false;
  readonly owner: Readonly<CeOwner>;
  readonly deployment: Readonly<Deployment>;
  readonly createReceipt: Readonly<PlanReceipt>;
  readonly reference: CeImmutableRecord;
  readonly readerReference: CeImmutableRecord;
  readonly snapshots: Readonly<Record<string, CeImmutableRecord>>;
  readonly originalInputs: Readonly<Record<string, OriginalInputBinding>>;
  assertOriginal(): Promise<void>;
  close(): void;
}
const recoveredUnsubmitted = new WeakMap<
  UnsubmittedGcpCreateSource,
  {
    owner: string;
    deployment: string;
    receipt: string;
    directory: string;
  }
>();
export function assertUnsubmittedGcpCreateSource(
  source: UnsubmittedGcpCreateSource,
  owner: CeOwner,
  deployment: Deployment,
  receipt: PlanReceipt,
) {
  const original = recoveredUnsubmitted.get(source);
  if (
    !original ||
    original.owner !== fingerprint(owner) ||
    original.deployment !== fingerprint(deployment) ||
    original.receipt !== fingerprint(receipt)
  )
    throw new Error('Original source-issued no-submission recovery required');
}
/** Reopen the original publication and immutable create snapshots; this reads no
 * current destroy file as create and allocates no runner or execution authority. */
export async function recoverUnsubmittedGcpCreateSource(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  expectedReference?: CeImmutableRecord;
}): Promise<UnsubmittedGcpCreateSource> {
  const store = input.store,
    owner = freeze(structuredClone(input.owner)),
    deployment = freeze(structuredClone(input.deployment)),
    receipt = freeze(structuredClone(input.receipt));
  const directory = join(store.directory, owner.deploymentId);
  const name = receiptName(receipt),
    publicationName = receiptName(receipt, true);
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.deploymentId !== owner.deploymentId ||
    receipt.deploymentId !== owner.deploymentId ||
    deployment.backendIdentity !== `local:${owner.deploymentId}` ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash(deployment.configuration) ||
    receipt.providerLockSha256 !== hash(deployment.providerLock)
  )
    throw new Error('Original no-submission recovery owner or receipt differs');
  await store.verify();
  if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original no-submission recovery owner differs');
  const published = await readOwnedInstalledInput(join(store.directory, publicationName), 65536);
  if ((Number(published.binding.expectedIdentity.mode) & 0o777) !== 0o400)
    throw new Error('Immutable original no-submission publication required');
  const publication = decodeEvidenceObject(published.bytes);
  if (
    publication.schemaVersion !== 1 ||
    publication.kind !== 'original-installed-gcp-unsubmitted-create-reference' ||
    fingerprint(publication.owner) !== fingerprint(owner) ||
    fingerprint(publication.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original no-submission publication owner or receipt differs');
  const reference = publication.reference as CeImmutableRecord;
  if (
    reference?.name !== name ||
    (input.expectedReference && fingerprint(reference) !== fingerprint(input.expectedReference))
  )
    throw new Error('Original no-submission reference differs');
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  const originalInputs = record.originalInputs as Record<string, OriginalInputBinding>;
  const snapshots = record.snapshots as Record<string, CeImmutableRecord>;
  if (
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-gcp-unsubmitted-create' ||
    record.nativeExecutorInvoked !== false ||
    record.executionAuthorized !== false ||
    record.publicationQualified !== false ||
    record.executionDirectory !== directory ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    fingerprint(record.createReceipt) !== fingerprint(receipt) ||
    !originalInputs ||
    !snapshots ||
    fingerprint(Object.keys(originalInputs).sort()) !== fingerprint([...originalFiles].sort()) ||
    fingerprint(Object.keys(snapshots).sort()) !== fingerprint([...originalFiles].sort())
  )
    throw new Error('Original no-submission snapshot coverage differs');
  const parent = originalParent(originalInputs['deployment.json']);
  if (fingerprint(record.state) !== fingerprint({ presence: 'absent', directoryIdentity: parent }))
    throw new Error('Original absent-state descriptor differs');
  const bytes: Record<string, Buffer> = {};
  for (const name of originalFiles) {
    const ref = snapshots[name],
      binding = originalInputs[name];
    if (
      binding.path !== join(directory, name) ||
      fingerprint(binding.expectedParentIdentity) !== fingerprint(parent) ||
      ref.name !== `immutable-gcp-unsubmitted-${receipt.planSha256}-${name.replaceAll('.', '_')}.json`
    )
      throw new Error('Original no-submission snapshot path differs');
    bytes[name] = await store.readImmutableBytes(ref);
    if (
      bytes[name].byteLength > (['main.tf.json', 'saved.tfplan'].includes(name) ? 16 * 1024 * 1024 : 65536) ||
      hash(bytes[name]) !== binding.sha256
    )
      throw new Error('Original no-submission snapshot digest differs');
  }
  const { configuration, providerLock, ...identity } = deployment;
  const manifest = { ...identity, configurationSha256: hash(configuration), providerLockSha256: hash(providerLock) };
  const journal = decodeEvidenceObject(bytes['plan-receipt.json']);
  const configurationValue = decodeEvidenceObject(bytes['main.tf.json']);
  const terraform = configurationValue.terraform as Record<string, unknown> | undefined;
  if (
    fingerprint(decodeEvidenceObject(bytes['deployment.json'])) !== fingerprint(manifest) ||
    hash(bytes['main.tf.json']) !== receipt.configurationSha256 ||
    hash(bytes['.terraform.lock.hcl']) !== receipt.providerLockSha256 ||
    hash(bytes['saved.tfplan']) !== receipt.planSha256 ||
    journal.state !== 'applying' ||
    fingerprint(journal.receipt) !== fingerprint(receipt) ||
    terraform?.backend ||
    terraform?.cloud
  )
    throw new Error('Original consumed no-submission inputs or local backend differ');
  const readerReference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  if (fingerprint(record.readerReference) !== fingerprint(readerReference))
    throw new Error('Original no-submission reader issuance differs');
  const reader = decodeEvidenceObject(await store.readImmutableBytes(readerReference));
  const readers = reader.readerInputs as Record<string, OriginalInputBinding>;
  const values = Object.values(readers);
  if (values.length !== 1 || !Array.isArray(reader.executionGroups))
    throw new Error('Original no-submission reader coverage required');
  const readerRecord = decodeEvidenceObject((await readOwnedInstalledInput(values[0].path, 16 * 1024 * 1024)).bytes);
  if (
    !Array.isArray(readerRecord.requiredSources) ||
    !readerRecord.requiredSources.length ||
    readerRecord.requiredSources.some((value) => typeof value !== 'string')
  )
    throw new Error('Original no-submission reader source names required');
  const required = readerRecord.requiredSources as string[];
  const groups = reader.executionGroups as unknown as OriginalInstalledRuntimeGroup[];
  const bindings: Record<string, OriginalInputBinding> = {
    publication: published.binding,
    reference: reference.binding,
    reader: readerReference.binding,
    ...readers,
    ...Object.fromEntries(Object.entries(snapshots).map(([name, ref]) => [`snapshot:${name}`, ref.binding])),
    ...Object.fromEntries(staticFiles.map((name) => [`current:${name}`, originalInputs[name]])),
  };
  for (const [i, group] of groups.entries()) {
    if (
      Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
      group.inputs.claim.path !== join(group.directory, 'claim.json') ||
      group.inputs.lifetime.path !== join(group.directory, 'lifetime.json')
    )
      throw new Error('Original no-submission executor group bindings differ');
    bindings[`group:${i}:claim`] = group.inputs.claim;
    bindings[`group:${i}:lifetime`] = group.inputs.lifetime;
  }
  const monitor = await monitorOriginalInputs(bindings);
  let retired = false,
    refusal: unknown;
  const assertOriginal = async () => {
    if (retired) throw new Error('Original no-submission recovery retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original no-submission owner changed');
      await assertAbsent(directory, parent, false);
      for (const group of groups) await assertExecutorProcessGroupAbsent(group.directory);
      await assertOriginalReaderGroupInputs({ inputs: readers, owner, requiredSources: required });
      await store.readImmutableBytes(reference);
      await assertAbsent(directory, parent, false);
      await monitor.assertOriginal();
      if (retired) throw new Error('Original no-submission recovery retired during inspection');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertOriginal();
    const source = Object.freeze({
      executionAuthorized: false as const,
      owner,
      deployment,
      createReceipt: receipt,
      reference: freeze(structuredClone(reference)),
      readerReference: freeze(structuredClone(readerReference)),
      snapshots: freeze(structuredClone(snapshots)),
      originalInputs: freeze(structuredClone(originalInputs)),
      assertOriginal,
      close: () => {
        retired = true;
        monitor.close();
      },
    });
    recoveredUnsubmitted.set(source, {
      owner: fingerprint(owner),
      deployment: fingerprint(deployment),
      receipt: fingerprint(receipt),
      directory,
    });
    return source;
  } catch (error) {
    monitor.close();
    throw error;
  }
}

export function unsubmittedGcpCreateReferenceName(receipt: PlanReceipt) {
  return receiptName(receipt, true);
}
