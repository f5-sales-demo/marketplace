import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore, CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import type { CeOwner } from '../../platform/src/ce/runtime';
import { readClosedGcpCreateReaderReference } from './closed-gcp-create-readers';
import { assertDurableGcpCreateSource, type DurableGcpCreateSource } from './durable-gcp-create-source';
import { decodeEvidenceObject } from './evidence-json';
import { recoverInstalledCreateReaderReference } from './installed-reader-input-retention';
import { readOwnedInstalledInput } from './installed-runtime';
import type { OriginalInstalledRuntimeGroup } from './installed-runtime-source-closure';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import { assertOriginalReaderGroupInputs } from './original-reader-group-closure';
import type { Deployment, PlanReceipt } from './runner';

export interface ClosedGcpCreateRecovery {
  readonly executionAuthorized: false;
  readonly executionDirectory: string;
  assertIndependentClosure(): Promise<void>;
  readReference(): Promise<CeImmutableRecord>;
  close(): void;
}
const recoveredSources = new WeakSet<ClosedGcpCreateRecovery>();
const originalGroups = new WeakSet<ClosedGcpCreateRecovery>();
/** Physical source-group admission only; it grants neither a consumed-plan verdict nor execution. */
export function assertOriginalClosedGcpReaderGroups(value: ClosedGcpCreateRecovery, directory: string) {
  if (!originalGroups.has(value) || value.executionDirectory !== directory)
    throw new Error('Original source-issued closed GCP reader groups required');
}
/** This attestation belongs to the compiled recovery source, never a caller's flags. */
export function assertRecoveredClosedGcpCreateSource(value: ClosedGcpCreateRecovery, directory?: string): void {
  if (!recoveredSources.has(value) || (directory !== undefined && value.executionDirectory !== directory))
    throw new Error('Source-issued original closed GCP creation required');
}

/** Reopen only original closed process/source evidence. This issues no action
 * authority and does not establish capture completeness or guest health. */
export async function recoverOriginalGcpReaderGroups(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  durable?: DurableGcpCreateSource;
}): Promise<ClosedGcpCreateRecovery> {
  const store = input.store,
    owner = structuredClone(input.owner),
    receipt = structuredClone(input.receipt),
    deployment = structuredClone(input.deployment);
  const directory = join(store.directory, owner.deploymentId);
  const reference = await recoverInstalledCreateReaderReference({
    store,
    owner,
    executionDirectory: directory,
    receipt,
  });
  const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
  if (
    deployment.deploymentId !== owner.deploymentId ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.stage !== undefined ||
    !Array.isArray(record.executionGroups)
  )
    throw new Error('Original closed GCP execution group scope required');
  const groups = record.executionGroups as unknown as OriginalInstalledRuntimeGroup[];
  const readers = record.readerInputs as Record<string, OriginalInputBinding>;
  const values = Object.values(readers);
  if (values.length !== 1) throw new Error('One original reader group-set source required');
  const readerRecord = decodeEvidenceObject((await readOwnedInstalledInput(values[0].path, 16 * 1024 * 1024)).bytes);
  if (!Array.isArray(readerRecord.requiredSources) || !readerRecord.requiredSources.length)
    throw new Error('Original reader source coverage required');
  const required = readerRecord.requiredSources as string[];
  const bindings: Record<string, OriginalInputBinding> = { reference: reference.binding, ...readers };
  for (const [index, group] of groups.entries()) {
    if (
      !group ||
      Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
      group.inputs.claim.path !== join(group.directory, 'claim.json') ||
      group.inputs.lifetime.path !== join(group.directory, 'lifetime.json')
    )
      throw new Error('Original executor group bindings differ');
    bindings[`executor-${index}-claim`] = group.inputs.claim;
    bindings[`executor-${index}-lifetime`] = group.inputs.lifetime;
  }
  const monitor = await monitorOriginalInputs(bindings);
  let retired = false,
    refusal: unknown;
  const close = () => {
    retired = true;
    monitor.close();
  };
  const assertIndependentClosure = async () => {
    if (retired) throw new Error('Original closed GCP reader recovery retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await store.verify();
      if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original reader recovery owner changed');
      await store.readImmutableBytes(reference);

      for (const group of groups) await assertExecutorProcessGroupAbsent(group.directory);
      const parent = join(directory, '.terraform-executor-lock');
      let exists = true;
      try {
        await lstat(parent);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') exists = false;
        else throw error;
      }
      if (exists) await assertExecutorProcessGroupAbsent(parent);
      await assertOriginalReaderGroupInputs({ inputs: readers, owner, requiredSources: required });
      await monitor.assertOriginal();
      await store.verify();
      if (retired || fingerprint(store.owner) !== fingerprint(owner))
        throw new Error('Original reader closure changed during verification');
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await assertIndependentClosure();
    const recovered = Object.freeze({
      executionAuthorized: false as const,
      executionDirectory: directory,
      assertIndependentClosure,
      readReference: async () => {
        await assertIndependentClosure();
        return reference;
      },
      close,
    });
    originalGroups.add(recovered);
    return recovered;
  } catch (error) {
    close();
    throw error;
  }
}

/** Join physical closure to the original consumed create or source-branded immutable snapshots. */
export async function recoverClosedGcpCreateReaders(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  durable?: DurableGcpCreateSource;
}): Promise<ClosedGcpCreateRecovery> {
  const directory = join(input.store.directory, input.owner.deploymentId),
    durable = input.durable;
  if (durable) {
    assertDurableGcpCreateSource(durable, input.owner, input.deployment, input.receipt, directory);
    await durable.assertOriginal();
  }
  const groups = await recoverOriginalGcpReaderGroups(input);
  try {
    const reference = await groups.readReference();
    if (durable) {
      if (fingerprint(durable.readerReference) !== fingerprint(reference))
        throw new Error('Original durable reader reference differs');
      await durable.assertOriginal();
    } else await readClosedGcpCreateReaderReference({ ...input, capture: groups });
    const guard = async () => {
      await groups.assertIndependentClosure();
      await durable?.assertOriginal();
      await groups.assertIndependentClosure();
    };
    const recovered = Object.freeze({
      executionAuthorized: false as const,
      executionDirectory: directory,
      assertIndependentClosure: guard,
      readReference: async () => {
        await guard();
        return reference;
      },
      close: () => {
        groups.close();
        durable?.close();
      },
    });
    await guard();
    recoveredSources.add(recovered);
    return recovered;
  } catch (error) {
    groups.close();
    durable?.close();
    throw error;
  }
}
