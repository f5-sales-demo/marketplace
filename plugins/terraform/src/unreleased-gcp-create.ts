import { createHash } from 'node:crypto';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import type { CeDeploymentStore, CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import { assertOriginalClosedGcpReaderGroups, type ClosedGcpCreateRecovery } from './closed-gcp-create-recovery';
import { decodeEvidenceObject } from './evidence-json';
import { readOwnedInstalledInput } from './installed-runtime';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import type { Deployment, PlanReceipt } from './runner';
import { signalFreeBootstrapSource } from './signal-free-executor';
import { assertUnsubmittedGcpCreateSource, type UnsubmittedGcpCreateSource } from './unsubmitted-gcp-create';

const files = [
  'deployment.json',
  'main.tf.json',
  '.terraform.lock.hcl',
  'deployment.tfrc',
  'saved.tfplan',
  'plan-receipt.json',
] as const;
const staticFiles = files.slice(0, 4);
const hash = (raw: Uint8Array | string) => createHash('sha256').update(raw).digest('hex');
const absent = async (path: string) => {
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Original unreleased create requires an absent state and submission marker');
};
const mode = (binding: OriginalInputBinding) => Number(binding.expectedIdentity?.mode) & 0o777;
const parent = (binding: OriginalInputBinding) => {
  if (!binding.expectedParentIdentity) throw new Error('Original unreleased source parent identity required');
  return binding.expectedParentIdentity;
};
const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
export interface UnreleasedGcpCreateSource {
  readonly nativeGateReleased: false;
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
const sources = new WeakMap<UnreleasedGcpCreateSource, { owner: string; deployment: string; receipt: string }>();
export function assertUnreleasedGcpCreateSource(
  value: UnreleasedGcpCreateSource,
  owner: CeOwner,
  deployment: Deployment,
  receipt: PlanReceipt,
) {
  const original = sources.get(value);
  if (
    !original ||
    original.owner !== fingerprint(owner) ||
    original.deployment !== fingerprint(deployment) ||
    original.receipt !== fingerprint(receipt)
  )
    throw new Error('Original source-issued unreleased creation required');
}
export type AbsentGcpCreateSource = UnsubmittedGcpCreateSource | UnreleasedGcpCreateSource;
export function assertAbsentGcpCreateSource(
  value: AbsentGcpCreateSource,
  owner: CeOwner,
  deployment: Deployment,
  receipt: PlanReceipt,
) {
  if ('nativeGateReleased' in value) assertUnreleasedGcpCreateSource(value, owner, deployment, receipt);
  else assertUnsubmittedGcpCreateSource(value, owner, deployment, receipt);
}
const nameFor = (receipt: PlanReceipt, reference = false) =>
  `immutable-gcp-unreleased-${reference ? 'reference-' : 'create-'}${receipt.planSha256}.json`;

/** Inspect original source records, not a caller boolean or absence alone.
 * The fixed signal-free gate records submission before writing "go". A matching
 * closed exit73/startup failure with no marker cannot have released that gate.
 * This preserves incomplete captures and every original lock; it issues only
 * an empty-state inspection capability and never authorizes apply. */
export async function recoverUnreleasedGcpCreateSource(input: {
  store: CeDeploymentStore;
  owner: CeOwner;
  deployment: Deployment;
  receipt: PlanReceipt;
  capture: ClosedGcpCreateRecovery;
  expectedReference?: CeImmutableRecord;
}): Promise<UnreleasedGcpCreateSource> {
  const store = input.store,
    owner = freeze(structuredClone(input.owner)),
    deployment = freeze(structuredClone(input.deployment)),
    receipt = freeze(structuredClone(input.receipt)),
    capture = input.capture,
    directory = join(store.directory, owner.deploymentId);
  assertOriginalClosedGcpReaderGroups(capture, directory);
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    deployment.engine !== 'terraform' ||
    deployment.stage !== undefined ||
    deployment.scope.cloud !== 'gcp' ||
    deployment.scope.account !== owner.account ||
    deployment.scope.region !== owner.region ||
    deployment.deploymentId !== owner.deploymentId ||
    deployment.backendIdentity !== `local:${owner.deploymentId}` ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.deploymentId !== owner.deploymentId ||
    receipt.backendIdentity !== deployment.backendIdentity ||
    receipt.configurationSha256 !== hash(deployment.configuration) ||
    receipt.providerLockSha256 !== hash(deployment.providerLock) ||
    receipt.noChanges !== false ||
    !Array.isArray(receipt.changes) ||
    !receipt.changes.length ||
    receipt.changes.some((row) => !Array.isArray(row.actions) || row.actions.join(',') !== 'create') ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !/^[a-f0-9]{64}$/.test(receipt.planSha256)
  )
    throw new Error('Original local resource-only GCP unreleased creation scope required');
  await store.verify();
  if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original unreleased source owner differs');
  await capture.assertIndependentClosure();
  const readerReference = await capture.readReference();
  const readers = decodeEvidenceObject(await store.readImmutableBytes(readerReference));
  if (
    !Array.isArray(readers.executionGroups) ||
    fingerprint(readers.createReceipt) !== fingerprint(receipt) ||
    fingerprint(readers.owner) !== fingerprint(owner) ||
    readers.executionDirectory !== directory
  )
    throw new Error('Original unreleased source reader/receipt scope differs');
  const read = async (path: string, limit = 65536) => {
    const value = await readOwnedInstalledInput(path, limit);
    if ((mode(value.binding) & 0o077) !== 0) throw new Error('Original private unreleased source required');
    return value;
  };
  const immutable = async (name: string, bytes: Uint8Array): Promise<CeImmutableRecord> => {
    let existing: Awaited<ReturnType<typeof readOwnedInstalledInput>> | undefined;
    try {
      existing = await read(join(store.directory, name), 16 * 1024 * 1024);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (!existing) return store.writeImmutableBytes(name, bytes);
    if (mode(existing.binding) !== 0o400 || existing.binding.sha256 !== hash(bytes))
      throw new Error('Original unreleased immutable record differs');
    return { schemaVersion: 1, kind: 'ce-immutable-file', name, binding: existing.binding };
  };
  let publishedBody: Record<string, unknown> | undefined;
  let publicationReference: CeImmutableRecord | undefined;
  let proofPublished = false;
  let publication: Awaited<ReturnType<typeof readOwnedInstalledInput>> | undefined;
  try {
    publication = await read(join(store.directory, nameFor(receipt, true)), 65536);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const current: Record<string, Awaited<ReturnType<typeof readOwnedInstalledInput>>> = {};
  let originalInputs: Record<string, OriginalInputBinding>,
    snapshots: Record<string, CeImmutableRecord>,
    evidence: Record<string, OriginalInputBinding>,
    reference: CeImmutableRecord;
  if (publication) {
    const pointer = decodeEvidenceObject(publication.bytes);
    if (
      mode(publication.binding) !== 0o400 ||
      pointer.schemaVersion !== 1 ||
      pointer.kind !== 'original-installed-gcp-unreleased-create-reference' ||
      fingerprint(pointer.owner) !== fingerprint(owner) ||
      fingerprint(pointer.createReceipt) !== fingerprint(receipt)
    )
      throw new Error('Original unreleased source publication differs');
    reference = pointer.reference as CeImmutableRecord;
    if (
      reference?.name !== nameFor(receipt) ||
      (input.expectedReference && fingerprint(input.expectedReference) !== fingerprint(reference))
    )
      throw new Error('Original unreleased source reference differs');
    const record = decodeEvidenceObject(await store.readImmutableBytes(reference));
    publishedBody = record;
    publicationReference = {
      schemaVersion: 1,
      kind: 'ce-immutable-file',
      name: nameFor(receipt, true),
      binding: publication.binding,
    };
    proofPublished = true;
    if (
      record.schemaVersion !== 1 ||
      record.kind !== 'original-installed-gcp-unreleased-create' ||
      record.nativeExecutorInvoked !== true ||
      record.nativeGateReleased !== false ||
      record.captureAcceptanceComplete !== false ||
      record.executionAuthorized !== false ||
      record.publicationQualified !== false ||
      record.executionDirectory !== directory ||
      fingerprint(record.owner) !== fingerprint(owner) ||
      fingerprint(record.createReceipt) !== fingerprint(receipt) ||
      fingerprint(record.readerReference) !== fingerprint(readerReference)
    )
      throw new Error('Original unreleased creation proof differs');
    originalInputs = record.originalInputs as Record<string, OriginalInputBinding>;
    snapshots = record.snapshots as Record<string, CeImmutableRecord>;
    evidence = record.evidence as Record<string, OriginalInputBinding>;
    if (
      !originalInputs ||
      !snapshots ||
      !evidence ||
      fingerprint(Object.keys(originalInputs).sort()) !== fingerprint([...files].sort()) ||
      fingerprint(Object.keys(snapshots).sort()) !== fingerprint([...files].sort())
    )
      throw new Error('Original unreleased snapshot coverage differs');
    for (const file of files) {
      const binding = originalInputs[file],
        snapshot = snapshots[file];
      if (
        binding.path !== join(directory, file) ||
        snapshot.name !== `immutable-gcp-unreleased-${receipt.planSha256}-${file.replaceAll('.', '_')}.json` ||
        hash(await store.readImmutableBytes(snapshot)) !== binding.sha256
      )
        throw new Error('Original unreleased snapshot identity or digest differs');
    }
    for (const file of staticFiles) current[file] = await read(join(directory, file), 16 * 1024 * 1024);
  } else {
    if (input.expectedReference) throw new Error('Original unreleased publication is missing');
    for (const file of files) current[file] = await read(join(directory, file), 16 * 1024 * 1024);
    const { configuration, providerLock, ...identity } = deployment;
    if (
      fingerprint(decodeEvidenceObject(current['deployment.json'].bytes)) !==
        fingerprint({
          ...identity,
          configurationSha256: hash(configuration),
          providerLockSha256: hash(providerLock),
        }) ||
      current['main.tf.json'].binding.sha256 !== receipt.configurationSha256 ||
      current['.terraform.lock.hcl'].binding.sha256 !== receipt.providerLockSha256 ||
      current['saved.tfplan'].binding.sha256 !== receipt.planSha256
    )
      throw new Error('Original unreleased applying inputs differ');
    const journal = decodeEvidenceObject(current['plan-receipt.json'].bytes);
    if (journal.state !== 'applying' || fingerprint(journal.receipt) !== fingerprint(receipt))
      throw new Error('Original unreleased applying receipt differs');
    originalInputs = Object.fromEntries(Object.entries(current).map(([name, value]) => [name, value.binding]));
    snapshots = {};
    evidence = {};
    reference = {
      schemaVersion: 1,
      kind: 'ce-immutable-file',
      name: nameFor(receipt),
      binding: current['deployment.json'].binding,
    };
  }
  const lock = join(directory, '.terraform-executor-lock');
  const claim = await read(join(lock, 'claim.json')),
    lifetime = await read(join(lock, 'lifetime.json')),
    failure = await read(join(lock, 'capture-unresolved.json'));
  const actor = decodeEvidenceObject(claim.bytes),
    failed = decodeEvidenceObject(failure.bytes);
  if (
    hash(claim.bytes) !== hash(lifetime.bytes) ||
    actor.schemaVersion !== 2 ||
    !Number.isSafeInteger(actor.pid) ||
    Number(actor.pid) < 2 ||
    actor.group !== actor.pid ||
    typeof actor.bootId !== 'string' ||
    typeof actor.processStartTicks !== 'string' ||
    failed.schemaVersion !== 1 ||
    failed.pid !== actor.pid ||
    !['originalStartMs', 'originalDeadlineMs', 'finalStartedMs'].every(
      (key) => Number.isSafeInteger(failed[key]) && Number(failed[key]) >= 0,
    ) ||
    failed.originalDeadlineMs !== Number(failed.originalStartMs) + 7200000
  )
    throw new Error('Original failed unreleased claim or budget differs');
  const groups = readers.executionGroups as Array<{ directory: string; inputs: Record<string, OriginalInputBinding> }>;
  const matching = groups.filter(
    (group) =>
      group.inputs.claim.sha256 === claim.binding.sha256 && group.inputs.lifetime.sha256 === lifetime.binding.sha256,
  );
  if (matching.length !== 1)
    throw new Error('Original failed executor is absent or ambiguous in retained source groups');
  const actorIdentity = { pid: actor.pid, group: actor.group, start: actor.processStartTicks, boot: actor.bootId };
  let diagnostic: string;
  if (publication) {
    diagnostic = evidence.completion?.path.slice(0, -'/completion.private.json'.length);
    if (!diagnostic?.startsWith(`${join(directory, 'executor-diagnostics')}/`))
      throw new Error('Original unreleased diagnostic reference differs');
  } else {
    const candidates: string[] = [];
    for (const child of await readdir(join(directory, 'executor-diagnostics'), { withFileTypes: true })) {
      if (!child.isDirectory() || !/^[a-f0-9-]{36}$/.test(child.name)) continue;
      const path = join(directory, 'executor-diagnostics', child.name);
      let bootstrap: Awaited<ReturnType<typeof readOwnedInstalledInput>> | undefined;
      try {
        bootstrap = await read(join(path, 'bootstrap.json'));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      const value = decodeEvidenceObject(bootstrap.bytes);
      if (
        value.pid === actor.pid &&
        value.group === actor.group &&
        value.start === actor.processStartTicks &&
        value.boot === actor.bootId
      )
        candidates.push(path);
    }
    if (candidates.length !== 1) throw new Error('Original unreleased executor diagnostics absent or ambiguous');
    diagnostic = candidates[0];
  }
  const originalEvidence: Record<string, OriginalInputBinding> = {
    claim: claim.binding,
    lifetime: lifetime.binding,
    failure: failure.binding,
    gate: (await read(join(diagnostic, 'gate.py'))).binding,
    bootstrap: (await read(join(diagnostic, 'bootstrap.json'))).binding,
    final: (await read(join(diagnostic, 'final.private.json'))).binding,
    completion: (await read(join(diagnostic, 'completion.private.json'))).binding,
  };
  const retainedEvidence = evidence;
  evidence = originalEvidence;
  const completion = decodeEvidenceObject((await read(evidence.completion.path)).bytes),
    final = decodeEvidenceObject((await read(evidence.final.path)).bytes),
    bootstrap = decodeEvidenceObject((await read(evidence.bootstrap.path)).bytes);
  if (
    evidence.gate.sha256 !== (publishedBody ? publishedBody.nativeGateSourceSha256 : hash(signalFreeBootstrapSource)) ||
    fingerprint(completion.identity) !== fingerprint(actorIdentity) ||
    fingerprint(final.identity) !== fingerprint(actorIdentity) ||
    completion.pid !== actor.pid ||
    final.pid !== actor.pid ||
    bootstrap.pid !== actor.pid ||
    bootstrap.group !== actor.pid ||
    !Number.isSafeInteger(bootstrap.ppid) ||
    !/^[a-f0-9]{64}$/.test(String(bootstrap.pythonSha256)) ||
    ['submitted', 'signalsSent'].some((key) => completion[key] !== false) ||
    typeof completion.captureClosed !== 'boolean' ||
    completion.originalGroupClosed !== true ||
    completion.actualExitCode !== 73 ||
    !['startup', 'deadline', 'cancelled', 'input-changed', 'output-limit'].includes(String(completion.reason)) ||
    final.submitted !== false ||
    typeof final.originalGroupClosed !== 'boolean' ||
    (final.actualExitCode !== 73 && final.actualExitCode !== null) ||
    final.signalsSent !== false ||
    final.reason !== completion.reason ||
    completion.originalDeadlineMs !== failed.originalDeadlineMs ||
    completion.finalStartedMs !== failed.finalStartedMs ||
    completion.finalDeadlineMs !== Number(completion.finalStartedMs) + 300000 ||
    !['invocationStartedMs', 'finalStartedMs', 'finalDeadlineMs', 'finishedMs'].every((key) =>
      Number.isSafeInteger(completion[key]),
    ) ||
    Number(completion.invocationStartedMs) < Number(failed.originalStartMs) ||
    Number(completion.finalStartedMs) < Number(completion.invocationStartedMs) ||
    Number(completion.finishedMs) < Number(completion.finalStartedMs) ||
    Number(completion.finishedMs) > Number(completion.finalDeadlineMs) ||
    !Number.isSafeInteger(final.finishedMs) ||
    Number(final.finishedMs) > Number(completion.finishedMs) ||
    completion.stdoutPath !== join(diagnostic, 'stdout.private') ||
    completion.stderrPath !== join(diagnostic, 'stderr.private') ||
    ['invocationStartedMs', 'finalStartedMs', 'finalDeadlineMs', 'originalDeadlineMs'].some(
      (key) => completion[key] !== final[key],
    )
  )
    throw new Error('Original signal-free unreleased completion is not qualified');
  if (completion.reason === 'startup') {
    const failures = completion.startupFailureEvidence;
    if (!Array.isArray(failures) || !failures.length || failures.length > 2)
      throw new Error('Original unreleased startup failure attribution required');
    const phases = new Set<string>();
    for (const item of failures) {
      if (
        item?.schemaVersion !== 1 ||
        !['callback', 'deadline'].includes(item.phase) ||
        phases.has(item.phase) ||
        item.path !== join(diagnostic, `startup-${item.phase}-failure.private.json`) ||
        !/^[a-f0-9]{64}$/.test(item.sha256)
      )
        throw new Error('Original startup failure reference escaped its executor');
      phases.add(item.phase);
      const original = await read(item.path);
      if (mode(original.binding) !== 0o400 || original.binding.sha256 !== item.sha256)
        throw new Error('Original startup failure digest differs');
      const value = decodeEvidenceObject(original.bytes);
      if (
        value.schemaVersion !== 1 ||
        value.kind !== 'original-executor-startup-failure' ||
        value.phase !== item.phase ||
        fingerprint(value.identity) !== fingerprint(actorIdentity) ||
        value.pid !== actor.pid ||
        value.originalStartMs !== failed.originalStartMs ||
        value.originalDeadlineMs !== failed.originalDeadlineMs ||
        value.invocationStartedMs !== completion.invocationStartedMs ||
        value.finalStartedMs !== completion.finalStartedMs ||
        value.signalsSent !== false ||
        !Number.isSafeInteger(value.observedMs) ||
        Number(value.observedMs) < Number(value.invocationStartedMs) ||
        Number(value.observedMs) > Number(completion.finishedMs)
      )
        throw new Error('Original startup failure scope or timeline differs');
      evidence[`startup:${item.phase}`] = original.binding;
    }
  }
  if (publication && fingerprint(retainedEvidence) !== fingerprint(evidence))
    throw new Error('Original unreleased diagnostic input identity changed');
  for (const file of staticFiles)
    if (fingerprint(current[file].binding) !== fingerprint(originalInputs[file]))
      throw new Error('Original unreleased static inputs changed');
  const state = { presence: 'absent', directoryIdentity: parent(originalInputs['deployment.json']) };
  if (publishedBody && fingerprint(publishedBody.state) !== fingerprint(state))
    throw new Error('Original unreleased absent-state binding differs');
  const checkState = async () => {
    const value = await lstat(directory, { bigint: true });
    if (
      ['dev', 'ino', 'uid', 'mode'].some(
        (key) =>
          String(value[key as keyof typeof value]) !==
          state.directoryIdentity[key as keyof typeof state.directoryIdentity],
      )
    )
      throw new Error('Original unreleased execution directory changed');
    for (const file of ['terraform.tfstate', 'terraform.tfstate.backup']) await absent(join(directory, file));
    await absent(join(diagnostic, 'submission.private.json'));
  };
  const bindings = {
    reader: readerReference.binding,
    ...evidence,
    ...Object.fromEntries(staticFiles.map((file) => [`current:${file}`, originalInputs[file]])),
    ...(publication
      ? {
          publication: publication.binding,
          proof: reference.binding,
          ...Object.fromEntries(Object.entries(snapshots).map(([file, ref]) => [`snapshot:${file}`, ref.binding])),
        }
      : {}),
  };
  const monitor = await monitorOriginalInputs(bindings);
  let retired = false,
    refusal: unknown;
  const guard = async () => {
    if (retired) throw new Error('Original unreleased source retired');
    if (refusal) throw refusal;
    try {
      await monitor.assertOriginal();
      await capture.assertIndependentClosure();
      await store.verify();
      if (fingerprint(store.owner) !== fingerprint(owner)) throw new Error('Original unreleased owner changed');
      await checkState();
      if (proofPublished) {
        await store.readImmutableBytes(reference);
        if (!publicationReference) throw new Error('Original unreleased publication source unavailable');
        await store.readImmutableBytes(publicationReference);
        for (const [name, snapshot] of Object.entries(snapshots))
          if (hash(await store.readImmutableBytes(snapshot)) !== originalInputs[name].sha256)
            throw new Error('Original unreleased snapshot changed');
      }
      await capture.assertIndependentClosure();
      await monitor.assertOriginal();
    } catch (error) {
      refusal = error;
      throw error;
    }
  };
  try {
    await guard();
    if (!publication) {
      for (const file of files)
        snapshots[file] = await immutable(
          `immutable-gcp-unreleased-${receipt.planSha256}-${file.replaceAll('.', '_')}.json`,
          current[file].bytes,
        );
      const record = {
        schemaVersion: 1,
        kind: 'original-installed-gcp-unreleased-create',
        owner,
        executionDirectory: directory,
        createReceipt: receipt,
        readerReference,
        originalInputs,
        snapshots,
        evidence,
        state,
        nativeExecutorInvoked: true,
        nativeGateReleased: false,
        captureAcceptanceComplete: false,
        nativeGateSourceSha256: evidence.gate.sha256,
        executionAuthorized: false,
        publicationQualified: false,
      };
      await guard();
      reference = await immutable(nameFor(receipt), Buffer.from(JSON.stringify(record)));
      const pointer = {
        schemaVersion: 1,
        kind: 'original-installed-gcp-unreleased-create-reference',
        owner,
        createReceipt: receipt,
        reference,
      };
      publicationReference = await immutable(nameFor(receipt, true), Buffer.from(JSON.stringify(pointer)));
      proofPublished = true;
      await guard();
    }
    const value = Object.freeze({
      nativeGateReleased: false as const,
      executionAuthorized: false as const,
      owner,
      deployment,
      createReceipt: receipt,
      reference: freeze(structuredClone(reference)),
      readerReference,
      snapshots: freeze(structuredClone(snapshots)),
      originalInputs: freeze(structuredClone(originalInputs)),
      assertOriginal: guard,
      close: () => {
        retired = true;
        monitor.close();
        capture.close();
      },
    });
    sources.set(value, {
      owner: fingerprint(owner),
      deployment: fingerprint(deployment),
      receipt: fingerprint(receipt),
    });
    return value;
  } catch (error) {
    monitor.close();
    throw error;
  }
}
export function unreleasedGcpCreateReferenceName(receipt: PlanReceipt) {
  return nameFor(receipt, true);
}
