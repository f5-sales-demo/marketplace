import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore, CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import { decodeEvidenceObject } from './evidence-json';
import { readOwnedInstalledInput } from './installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import type { Deployment, PlanReceipt } from './runner';

export interface ClosedGcpCreateReaders {
  assertIndependentClosure(): Promise<void>;
  readReference(): Promise<CeImmutableRecord>;
  /** Original installed producer proof; missing state alone grants no statement. */
  readUnsubmittedReference?(): Promise<CeImmutableRecord>;
}
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
/** Inspect the exact original consumed create without invoking the runner or
 * acquiring/reclaiming its executor lock. A reader reference grants no action. */
export async function readClosedGcpCreateReaderReference(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  capture: ClosedGcpCreateReaders;
}): Promise<CeImmutableRecord> {
  const owner = structuredClone(input.owner),
    deployment = structuredClone(input.deployment),
    receipt = structuredClone(input.receipt);
  const store = input.store,
    storeDirectory = store.directory;
  const directory = join(storeDirectory, owner.deploymentId);
  const assertClosure = input.capture.assertIndependentClosure.bind(input.capture);
  const readReference = input.capture.readReference.bind(input.capture);
  const verifyScope = async () => {
    await store.verify();
    if (store.directory !== storeDirectory || fingerprint(store.owner) !== fingerprint(owner))
      throw new Error('Original closed GCP reader storage scope changed');
  };
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    owner.deploymentId !== deployment.deploymentId ||
    owner.account !== deployment.scope.account ||
    owner.region !== deployment.scope.region ||
    deployment.scope.cloud !== 'gcp' ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== owner.deploymentId ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    receipt.changes.length === 0 ||
    receipt.changes.some((row) => !Array.isArray(row.actions) || row.actions.join(',') !== 'create') ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    receipt.configurationSha256 !== hash(deployment.configuration) ||
    receipt.providerLockSha256 !== hash(deployment.providerLock)
  )
    throw new Error('Original closed GCP create receipt and owner required');
  await verifyScope();
  await assertClosure();
  const names = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'plan-receipt.json',
    'saved.tfplan',
  ] as const;
  const files = Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        await readOwnedInstalledInput(
          join(directory, name),
          name === 'saved.tfplan' || name === 'main.tf.json' ? 16 * 1024 * 1024 : 65536,
        ),
      ]),
    ),
  );
  const monitor = await monitorOriginalInputs(Object.fromEntries(names.map((name) => [name, files[name].binding])));
  let sourceMonitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
  try {
    const manifest = decodeEvidenceObject(files['deployment.json'].bytes);
    const journal = decodeEvidenceObject(files['plan-receipt.json'].bytes);
    if (
      manifest.schemaVersion !== 1 ||
      manifest.engine !== 'terraform' ||
      manifest.stage !== undefined ||
      manifest.deploymentId !== deployment.deploymentId ||
      fingerprint(manifest.scope) !== fingerprint(deployment.scope) ||
      manifest.backendIdentity !== deployment.backendIdentity ||
      manifest.terraformVersion !== deployment.terraformVersion ||
      manifest.configurationSha256 !== receipt.configurationSha256 ||
      manifest.providerLockSha256 !== receipt.providerLockSha256 ||
      files['main.tf.json'].binding.sha256 !== receipt.configurationSha256 ||
      files['.terraform.lock.hcl'].binding.sha256 !== receipt.providerLockSha256 ||
      files['saved.tfplan'].binding.sha256 !== receipt.planSha256 ||
      !['applying', 'applied'].includes(String(journal.state)) ||
      fingerprint(journal.receipt) !== fingerprint(receipt)
    )
      throw new Error('Original consumed GCP create checkpoint or saved inputs differ');
    await monitor.assertOriginal();
    await assertClosure();
    await verifyScope();
    const reference = await readReference();
    const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'original-installed-reader-inputs' ||
      fingerprint(record.owner) !== fingerprint(owner) ||
      fingerprint(record.createReceipt) !== fingerprint(receipt) ||
      record.executionDirectory !== directory ||
      record.executionAccepted !== false ||
      record.guestAcceptanceComplete !== false ||
      !record.readerInputs ||
      typeof record.readerInputs !== 'object' ||
      Array.isArray(record.readerInputs)
    )
      throw new Error('Original closed GCP reader reference scope differs');
    const readers = record.readerInputs as Record<string, OriginalInputBinding>;
    sourceMonitor = await monitorOriginalInputs({
      reference: reference.binding,
      ...Object.fromEntries(Object.entries(readers).map(([name, binding]) => [`reader:${name}`, binding])),
    });
    await sourceMonitor.assertOriginal();
    await monitor.assertOriginal();
    await assertClosure();
    await verifyScope();
    await sourceMonitor.assertOriginal();
    await monitor.assertOriginal();
    return freeze(structuredClone(reference));
  } finally {
    sourceMonitor?.close();
    monitor.close();
  }
}
