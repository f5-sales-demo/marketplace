import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore, CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import { decodeEvidenceObject } from './evidence-json';
import { freezeAdmittedCaptureInputs } from './installed-capture-context';
import { readOwnedInstalledInput } from './installed-runtime';
import type { OriginalInstalledRuntimeGroup } from './installed-runtime-source-closure';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import type { PlanReceipt } from './runner';

export interface InstalledReaderInputRetention {
  retain(): Promise<void>;
  /** Return only the exact record issued by this original owner; never create one by reading. */
  readReference(): Promise<CeImmutableRecord>;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Own the original immutable reader reference without granting execution or guest acceptance. */
export function createInstalledReaderInputRetention(input: {
  readonly store: CeDeploymentStore;
  readonly owner: CeOwner;
  readonly executionDirectory: string;
  readonly readInputs: () => Promise<Readonly<Record<string, OriginalInputBinding>> | undefined>;
  readonly createReceipt?: () => PlanReceipt | undefined;
  readonly executionGroups?: () => readonly OriginalInstalledRuntimeGroup[];
}): InstalledReaderInputRetention {
  const owner = freeze(structuredClone(input.owner));
  const store = input.store,
    storeDirectory = store.directory;
  const executionDirectory = input.executionDirectory;
  const readInputs = input.readInputs;
  const readCreateReceipt = input.createReceipt;
  const readExecutionGroups = input.executionGroups;
  let originalCreateReceipt: PlanReceipt | undefined;
  let saved: CeImmutableRecord | undefined;
  let savedReference: CeImmutableRecord | undefined;
  let originalExecutionGroups: readonly OriginalInstalledRuntimeGroup[] | undefined;
  let inFlight: Promise<void> | undefined;
  let refusal: unknown;
  const verifyScope = async () => {
    await store.verify();
    if (
      store.directory !== storeDirectory ||
      !isAbsolute(executionDirectory) ||
      resolve(executionDirectory) !== executionDirectory ||
      (await realpath(executionDirectory)) !== executionDirectory ||
      (['provider', 'engine', 'account', 'region', 'deploymentId'] as const).some(
        (key) => store.owner[key] !== owner[key],
      )
    )
      throw new Error('Original installed reader retention scope differs');
  };
  const checkRecord = async (inputs: Readonly<Record<string, OriginalInputBinding>>) => {
    if (!saved) throw new Error('Original installed reader reference has not been retained');
    if (originalCreateReceipt) {
      if (!savedReference) throw new Error('Original create reader reference publication incomplete');
      const issued = decodeEvidenceObject(await store.readImmutableBytes(savedReference));
      if (
        issued.schemaVersion !== 1 ||
        issued.kind !== 'original-installed-create-reader-reference' ||
        fingerprint(issued.owner) !== fingerprint(owner) ||
        fingerprint(issued.createReceipt) !== fingerprint(originalCreateReceipt) ||
        fingerprint(issued.reference) !== fingerprint(saved)
      )
        throw new Error('Original create reader reference changed');
    }
    const record = JSON.parse((await store.readImmutableBytes(saved)).toString());
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'original-installed-reader-inputs' ||
      fingerprint(record.owner) !== fingerprint(owner) ||
      record.executionDirectory !== executionDirectory ||
      record.executionAccepted !== false ||
      record.guestAcceptanceComplete !== false ||
      (originalCreateReceipt
        ? fingerprint(record.createReceipt) !== fingerprint(originalCreateReceipt)
        : record.createReceipt !== undefined) ||
      (originalCreateReceipt &&
        (fingerprint(record.executionGroups) !== fingerprint(originalExecutionGroups) ||
          fingerprint(readExecutionGroups?.() ?? []) !== fingerprint(originalExecutionGroups))) ||
      fingerprint(record.readerInputs) !== fingerprint(inputs)
    )
      throw new Error('Original installed reader inputs changed after retention');
  };
  const inspect = async (publish: boolean) => {
    if (refusal) throw refusal;
    try {
      const original = await readInputs();
      if (original === undefined) {
        if (saved || !publish) throw new Error('Original installed reader source unavailable');
        return;
      }
      const inputs = freezeAdmittedCaptureInputs(original);
      const receipt = readCreateReceipt?.();
      if (receipt) installedCreateReaderRecordName(receipt);
      if (
        saved &&
        (originalCreateReceipt ? fingerprint(receipt) !== fingerprint(originalCreateReceipt) : receipt !== undefined)
      )
        throw new Error('Original installed create receipt changed after retention');
      await verifyScope();
      const monitor = await monitorOriginalInputs(inputs);
      try {
        await monitor.assertOriginal();
        await verifyScope();
        if (saved) await checkRecord(inputs);
        else {
          if (!publish) throw new Error('Original installed reader reference has not been retained');
          originalCreateReceipt = receipt && freeze(structuredClone(receipt));
          originalExecutionGroups = originalCreateReceipt && freeze(structuredClone(readExecutionGroups?.() ?? []));
          saved = freeze(
            await store.writeImmutableBytes(
              originalCreateReceipt
                ? installedCreateReaderRecordName(originalCreateReceipt)
                : `immutable-installed-reader-inputs-${randomUUID()}.json`,
              Buffer.from(
                JSON.stringify({
                  schemaVersion: 1,
                  kind: 'original-installed-reader-inputs',
                  owner,
                  executionDirectory,
                  readerInputs: inputs,
                  ...(originalCreateReceipt
                    ? { createReceipt: originalCreateReceipt, executionGroups: originalExecutionGroups }
                    : {}),
                  executionAccepted: false,
                  guestAcceptanceComplete: false,
                }),
              ),
            ),
          );
          if (originalCreateReceipt) {
            savedReference = freeze(
              await store.writeImmutableBytes(
                installedCreateReaderReferenceName(originalCreateReceipt),
                Buffer.from(
                  JSON.stringify({
                    schemaVersion: 1,
                    kind: 'original-installed-create-reader-reference',
                    owner,
                    createReceipt: originalCreateReceipt,
                    reference: saved,
                  }),
                ),
              ),
            );
          }
        }
        await monitor.assertOriginal();
        await verifyScope();
        await checkRecord(inputs);
      } finally {
        monitor.close();
      }
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  return Object.freeze({
    retain() {
      if (refusal) return Promise.reject(refusal);
      inFlight ??= inspect(true).finally(() => {
        inFlight = undefined;
      });
      return inFlight;
    },
    async readReference() {
      await inFlight;
      if (refusal) throw refusal;
      // A missing reference is not an observed identity failure; legitimate first
      // retention remains possible. Reading never starts retention or scans UUIDs.
      if (!saved) throw new Error('Original installed reader reference has not been retained');
      await inspect(false);
      return freeze(structuredClone(saved));
    },
  });
}

/** Consumed create identity excludes planning and custom capture records. */
export function installedCreateReaderRecordName(receipt: PlanReceipt): string {
  if (
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    !receipt.changes.length ||
    receipt.changes.some((row) => row.actions.join(',') !== 'create') ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256)
  )
    throw new Error('Original consumed create receipt required for reader identity');
  return `immutable-installed-create-readers-${receipt.planSha256}.json`;
}
export function installedCreateReaderReferenceName(receipt: PlanReceipt): string {
  installedCreateReaderRecordName(receipt);
  return `immutable-installed-create-reader-reference-${receipt.planSha256}.json`;
}
/** Reopen the source-issued binding, never recapture the reader record's identity.
 * The owned immutable issuance record is the durable trust root; consumers still
 * independently verify original closure and the consumed execution checkpoint. */
export async function recoverInstalledCreateReaderReference(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  executionDirectory: string;
  receipt: PlanReceipt;
}): Promise<CeImmutableRecord> {
  const owner = structuredClone(input.owner),
    receipt = structuredClone(input.receipt),
    store = input.store;
  const name = installedCreateReaderRecordName(receipt),
    directory = join(store.directory, owner.deploymentId);
  await store.verify();
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    fingerprint(store.owner) !== fingerprint(owner) ||
    input.executionDirectory !== directory ||
    receipt.deploymentId !== owner.deploymentId
  )
    throw new Error('Original consumed create reader scope differs');
  const issued = await readOwnedInstalledInput(
    join(store.directory, installedCreateReaderReferenceName(receipt)),
    65536,
  );
  if ((Number(issued.binding.expectedIdentity.mode) & 0o777) !== 0o400)
    throw new Error('Original immutable create reader issuance required');
  const publication = decodeEvidenceObject(issued.bytes);
  if (
    publication.schemaVersion !== 1 ||
    publication.kind !== 'original-installed-create-reader-reference' ||
    fingerprint(publication.owner) !== fingerprint(owner) ||
    fingerprint(publication.createReceipt) !== fingerprint(receipt)
  )
    throw new Error('Original create reader issuance scope differs');
  const reference = publication.reference as CeImmutableRecord;
  if (reference?.name !== name) throw new Error('Original issued create reader name differs');
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    record.schemaVersion !== 1 ||
    record.kind !== 'original-installed-reader-inputs' ||
    fingerprint(record.owner) !== fingerprint(owner) ||
    record.executionDirectory !== directory ||
    fingerprint(record.createReceipt) !== fingerprint(receipt) ||
    record.executionAccepted !== false ||
    record.guestAcceptanceComplete !== false ||
    !record.readerInputs
  )
    throw new Error('Original consumed create reader record differs');
  const monitor = await monitorOriginalInputs({
    issuance: issued.binding,
    reference: reference.binding,
    ...Object.fromEntries(
      Object.entries(record.readerInputs as Record<string, OriginalInputBinding>).map(([key, binding]) => [
        `reader:${key}`,
        binding,
      ]),
    ),
  });
  try {
    await monitor.assertOriginal();
    await store.readImmutableBytes(reference);
    await store.verify();
    if (fingerprint(store.owner) !== fingerprint(owner))
      throw new Error('Original reader owner changed during recovery');
    await monitor.assertOriginal();
    return freeze(reference);
  } finally {
    monitor.close();
  }
}
