/** Actual stored initial authority, immutable cleanup origins and installed service;
 * credentials/provider/cloud responses are synthetic. Not live acceptance. */
import { expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  openInitialGcpAppliedCleanupRuntime,
  resumeInitialGcpAppliedCleanupRuntime,
} from '../../gcloud/src/ce/initial-qualification-applied-cleanup';
import {
  openInitialGcpCapturedCleanupRuntime,
  openInitialGcpClosedCleanupRuntime,
  resumeInitialGcpCapturedCleanupRuntime,
  resumeInitialGcpClosedCleanupRuntime,
} from '../../gcloud/src/ce/initial-qualification-captured-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../gcloud/src/ce/initial-qualification-cleanup';
import { initialCleanupSourceFixture } from '../../gcloud/test/ce/initial-qualification-source-fixtures';
import { assertRecoveredClosedGcpCreateSource } from '../src/closed-gcp-create-recovery';
import type { InstalledGcpCleanupExecution } from '../src/installed-cleanup-service';
import { createInstalledReaderInputRetention } from '../src/installed-reader-input-retention';
import { persistOriginalReaderGroupSet } from '../src/original-reader-group-closure';
import { createCeTerraformService } from '../src/service';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
async function fixture(successful: boolean, closedCreate = false) {
  const f = await initialCleanupSourceFixture(successful),
    owner = f.store.owner,
    directory = f.args.inspection.directory;
  if (closedCreate) await rm(join(f.lock, 'capture-unresolved.json'));
  const readerInputs = await persistOriginalReaderGroupSet({
    store: f.store,
    owner,
    requiredSources: ['factory-preparation'],
    sources: [{ name: 'factory-preparation', attemptCount: 0, witnesses: [] }],
  });
  const retention = createInstalledReaderInputRetention({
    store: f.store,
    owner,
    executionDirectory: directory,
    readInputs: async () => readerInputs,
    createReceipt: () => f.receipt,
    executionGroups: () => [],
  });
  await retention.retain();
  f.args.readerInputs = readerInputs as never;
  const manifest = JSON.parse(await readFile(join(directory, 'deployment.json'), 'utf8'));
  const { configurationSha256, providerLockSha256, ...fields } = manifest;
  const deployment = {
    ...fields,
    configuration: await readFile(join(directory, 'main.tf.json'), 'utf8'),
    providerLock: await readFile(join(directory, '.terraform.lock.hcl'), 'utf8'),
  };
  let selections = 0;
  let failCleanupFinalization = false;
  const service = createCeTerraformService(async () => f.args.platform, {
    resolveRuntime: async (request) => {
      if (!request.cleanupSource) throw new Error('Original installed cleanup source required');
      assertRecoveredClosedGcpCreateSource(request.cleanupSource, directory);
      selections++;
      const policy = {
        accountSha256: hash('original-principal'),
        audienceSha256: hash('synthetic-client'),
        qualificationSha256: hash('qualified-source'),
        acquire: async () => {
          const bytes = JSON.stringify({
            type: 'authorized_user',
            client_id: 'synthetic-client',
            client_secret: 'synthetic-secret',
            refresh_token: 'synthetic-refresh',
          });
          const snapshotPath = join(f.store.directory, `synthetic-adc-${randomUUID()}.json`);
          await writeFile(snapshotPath, bytes, { mode: 0o400, flag: 'wx' });
          const verifiedAt = Date.now();
          return {
            schemaVersion: 1 as const,
            kind: 'google-adc-snapshot' as const,
            owner,
            snapshotPath,
            snapshotSha256: hash(bytes),
            accountSha256: policy.accountSha256,
            audienceSha256: policy.audienceSha256,
            qualificationSha256: policy.qualificationSha256,
            authenticationReceiptSha256: hash('synthetic-auth'),
            verifiedAt,
            expiresNoEarlierThan: verifiedAt + 3600000,
            assertOriginal: async () => {
              await f.store.verify();
            },
            closeAfterExecutorExit: async () => {},
          };
        },
      };
      return {
        googleAdc: policy,
        execute: async (request: Parameters<typeof f.args.execution.execute>[0]) => {
          const result = await f.args.execution.execute(request);
          return failCleanupFinalization && request.args[0] === 'apply' ? { ...result, code: 1 } : result;
        },
      };
    },
  });
  const open = successful
    ? openInitialGcpAppliedCleanupRuntime
    : closedCreate
      ? openInitialGcpClosedCleanupRuntime
      : openInitialGcpCapturedCleanupRuntime;
  const originalLockBytes = {
    claim: await readFile(join(f.lock, 'claim.json')),
    lifetime: await readFile(join(f.lock, 'lifetime.json')),
  };
  const first = await open(f.args);
  const original = { reference: first.reference, review: f.args.review, approvedPlanHash: f.args.approvedPlanHash };
  const review = await planInitialGcpQualificationCleanup(first.runtime, f.i, first.origin, f.policy);
  first.close();
  const resume = async () => {
    const operation = Reflect.get(service, 'resumeGcpCleanupExecution');
    if (typeof operation !== 'function') throw new Error('Installed durable cleanup resume API absent');
    return operation(owner, deployment, f.receipt, original);
  };
  return {
    ...f,
    owner,
    deployment,
    directory,
    service,
    retention,
    original,
    originalLockBytes,
    review,
    resume,
    selections: () => selections,
    failCleanupFinalization: () => {
      failCleanupFinalization = true;
    },
  };
}
for (const kind of ['applied', 'captured', 'closed'] as const)
  test(`installed cleanup reopens original ${kind === 'applied' ? 'successful' : kind === 'closed' ? 'closed interrupted' : 'failed-capture'} create after destroy planning and retains two non-submitting resumes`, async () => {
    const f = await fixture(kind === 'applied', kind === 'closed');
    const open =
      kind === 'applied'
        ? resumeInitialGcpAppliedCleanupRuntime
        : kind === 'closed'
          ? resumeInitialGcpClosedCleanupRuntime
          : resumeInitialGcpCapturedCleanupRuntime;
    let execution: InstalledGcpCleanupExecution | undefined, opened: Awaited<ReturnType<typeof open>> | undefined;
    try {
      expect(JSON.parse(await readFile(join(f.directory, 'plan-receipt.json'), 'utf8')).receipt.operation).toBe(
        'destroy',
      );
      const args = {
        intent: f.i,
        platform: f.args.platform,
        review: f.args.review,
        approvedPlanHash: f.args.approvedPlanHash,
        reference: f.original.reference,
        reviewReference: f.review.captureReviewReference,
        executionDirectory: f.directory,
        api: f.args.api,
        assertIndependentClosure: async () => {
          if (!execution) throw new Error('Original execution retired');
          await execution.assertIndependentClosure();
        },
      };
      execution = await f.resume();
      expect(execution.readerReference).toEqual(await f.retention.readReference());
      opened = await open({ ...args, execution });
      const done = await applyInitialGcpQualificationCleanup(
        opened.runtime,
        f.i,
        opened.origin,
        f.policy,
        f.review.record,
        f.review.review.planHash,
      );
      expect(done.state).toBe('done');
      expect(done.absentObjects).toBe(21);
      opened.close();
      opened = undefined;
      await execution.close();
      execution = undefined;
      const before = f.commands.filter((c) => c[0] === 'apply').length;
      for (let n = 0; n < 2; n++) {
        execution = await f.resume();
        opened = await open({ ...args, execution });
        const again = await applyInitialGcpQualificationCleanup(
          opened.runtime,
          f.i,
          opened.origin,
          f.policy,
          f.review.record,
          f.review.review.planHash,
        );
        expect(again.executionSubmitted).toBe(false);
        opened.close();
        opened = undefined;
        await execution.close();
        execution = undefined;
      }
      expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(before);
      expect(before).toBe(1);
    } finally {
      opened?.close();
      await execution?.close();
      await rm(f.root, { recursive: true, force: true });
    }
  }, 60000);

const changedPatchVersion = (version: string) => {
  const [major, minor, patch] = version.split('.').map(Number);
  return [major, minor, patch + 1].join('.');
};

for (const fault of [
  'origin-copy',
  'reader-replacement',
  'foreign-authority',
  'configuration',
  'resource-id',
  'numeric-id',
  'resource-scope',
  'terraform-version',
  'state-version',
  'failed-mode',
] as const)
  test(`installed durable reopen refuses changed original evidence before runtime selection: ${fault}`, async () => {
    const f = await fixture(true);
    try {
      if (fault === 'origin-copy')
        f.original.reference = structuredClone({
          ...f.original.reference,
          binding: { ...f.original.reference.binding, sha256: '0'.repeat(64) },
        });
      if (fault === 'reader-replacement') {
        const original = await f.retention.readReference(),
          replacement = `${original.binding.path}.replacement`;
        await writeFile(replacement, await readFile(original.binding.path), { mode: 0o400 });
        await rename(replacement, original.binding.path);
      }
      if (fault === 'terraform-version') {
        const original = f.deployment.terraformVersion;
        f.deployment.terraformVersion = changedPatchVersion(original);
        expect(f.deployment.terraformVersion).not.toBe(original);
      }
      if (fault === 'foreign-authority') f.original.approvedPlanHash = `sha256:${'0'.repeat(64)}`;
      if (fault === 'configuration')
        await writeFile(join(f.directory, 'main.tf.json'), '{"foreign":true}', { mode: 0o600 });
      if (fault === 'resource-id' || fault === 'numeric-id' || fault === 'resource-scope') {
        const path = join(f.directory, 'terraform.tfstate'),
          state = JSON.parse(await readFile(path, 'utf8'));
        state.serial++;
        const row = state.resources.find((r: { type: string }) => r.type === 'google_compute_instance');
        row.instances[0].attributes[
          fault === 'resource-id' ? 'id' : fault === 'numeric-id' ? 'instance_id' : 'project'
        ] = fault === 'resource-scope' ? 'example-foreign-project' : '999999999';
        await writeFile(path, JSON.stringify(state), { mode: 0o600 });
      }
      if (fault === 'state-version') {
        const path = join(f.directory, 'terraform.tfstate'),
          state = JSON.parse(await readFile(path, 'utf8'));
        state.serial++;
        const original = state.terraform_version;
        state.terraform_version = changedPatchVersion(original);
        expect(state.terraform_version).not.toBe(original);
        await writeFile(path, JSON.stringify(state), { mode: 0o600 });
      }
      if (fault === 'failed-mode') {
        await mkdir(f.lock, { mode: 0o700, recursive: true });
        await writeFile(join(f.lock, 'claim.json'), f.originalLockBytes.claim, { mode: 0o600 });
        await writeFile(join(f.lock, 'lifetime.json'), f.originalLockBytes.lifetime, { mode: 0o400 });
        await writeFile(join(f.lock, 'capture-unresolved.json'), '{"schemaVersion":1}', { mode: 0o400 });
      }
      await expect(f.resume()).rejects.toThrow();
      expect(f.selections()).toBe(0);
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  }, 60000);

test('fresh process reopens installed durable authority after destroy planning without provider submission', async () => {
  const f = await fixture(true);
  try {
    const payload = join(f.root, 'fresh-installed-durable.json'),
      script = join(f.root, 'fresh-installed-durable.ts');
    await writeFile(
      payload,
      JSON.stringify({
        root: f.root,
        owner: f.owner,
        deployment: f.deployment,
        receipt: f.receipt,
        original: f.original,
        environment: f.environment,
      }),
      { mode: 0o400 },
    );
    const servicePath = new URL('../src/service.ts', import.meta.url).pathname;
    const storePath = new URL('../../platform/src/ce/deployment-store.ts', import.meta.url).pathname;
    await writeFile(
      script,
      [
        `import {createCeTerraformService} from ${JSON.stringify(servicePath)};`,
        `import {CeDeploymentStore} from ${JSON.stringify(storePath)};`,
        'const p=await Bun.file(process.argv[2]).json();',
        'const store=await CeDeploymentStore.open(p.root,p.owner);let commands=0;',
        'const platform={storage:async()=>store,gcpObservations:async()=>({terraformEnvironment:async()=>p.environment})};',
        'const service=createCeTerraformService(async()=>platform,{resolveRuntime:async()=>({execute:async()=>{commands++;throw new Error("Provider submission forbidden");},googleAdc:{accountSha256:"a".repeat(64),audienceSha256:"b".repeat(64),qualificationSha256:"c".repeat(64),acquire:async()=>{throw new Error("Credential acquisition forbidden");}}})});',
        'const execution=await service.resumeGcpCleanupExecution(p.owner,p.deployment,p.receipt,p.original);',
        'try{const session=await execution.openSession();const state=await session.readStateIdentity();console.log(JSON.stringify({lineage:state.lineage,commands,reference:execution.readerReference,executionAuthorized:execution.executionAuthorized}));}finally{await execution.close();}',
      ].join('\n'),
      { mode: 0o400 },
    );
    const child = Bun.spawn([process.execPath, script, payload], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(await child.exited).toBe(0);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toEqual({
      lineage: 'original-initial-fixture',
      commands: 0,
      reference: await f.retention.readReference(),
      executionAuthorized: false,
    });
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);

test('installed durable partial cleanup requires a new surviving-resource review and does not replay the consumed destroy', async () => {
  const f = await fixture(true);
  let execution: InstalledGcpCleanupExecution | undefined;
  let opened: Awaited<ReturnType<typeof resumeInitialGcpAppliedCleanupRuntime>> | undefined;
  try {
    const args = {
      intent: f.i,
      platform: f.args.platform,
      review: f.args.review,
      approvedPlanHash: f.args.approvedPlanHash,
      reference: f.original.reference,
      executionDirectory: f.directory,
      api: f.args.api,
      assertIndependentClosure: async () => {
        if (!execution) throw new Error('Execution retired');
        await execution.assertIndependentClosure();
      },
    };
    execution = await f.resume();
    opened = await resumeInitialGcpAppliedCleanupRuntime({
      ...args,
      execution,
      reviewReference: f.review.captureReviewReference,
    });
    f.interruptCleanup();
    const partial = await applyInitialGcpQualificationCleanup(
      opened.runtime,
      f.i,
      opened.origin,
      f.policy,
      f.review.record,
      f.review.review.planHash,
    );
    expect(partial.state).toBe('reconciliation-required');
    expect(partial.absentObjects).toBe(1);
    opened.close();
    opened = undefined;
    await execution.close();
    execution = undefined;
    execution = await f.resume();
    opened = await resumeInitialGcpAppliedCleanupRuntime({
      ...args,
      execution,
      reviewReference: f.review.captureReviewReference,
    });
    expect(opened.mode).toBe('partial-replan-required');
    const before = f.commands.filter((c) => c[0] === 'apply').length;
    const inspected = await applyInitialGcpQualificationCleanup(
      opened.runtime,
      f.i,
      opened.origin,
      f.policy,
      f.review.record,
      f.review.review.planHash,
    );
    expect(inspected.executionSubmitted).toBe(false);
    expect(inspected.state).toBe('reconciliation-required');
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(before);
    const replacement = await planInitialGcpQualificationCleanup(opened.runtime, f.i, opened.origin, f.policy);
    expect(replacement.review.savedPlan.changes).toHaveLength(20);
    const done = await applyInitialGcpQualificationCleanup(
      opened.runtime,
      f.i,
      opened.origin,
      f.policy,
      replacement.record,
      replacement.review.planHash,
    );
    expect(done.state).toBe('done');
    expect(done.absentObjects).toBe(21);
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(2);
  } finally {
    opened?.close();
    await execution?.close();
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);

test('installed durable cleanup waits through an in-progress write to the owning state', async () => {
  const f = await fixture(false);
  let execution: InstalledGcpCleanupExecution | undefined;
  try {
    execution = await f.resume();
    const statePath = join(f.directory, 'terraform.tfstate');
    const state = await readFile(statePath);
    await writeFile(statePath, '');
    const completeWrite = Bun.sleep(180).then(() => writeFile(statePath, state));
    try {
      await execution.assertIndependentClosure();
    } finally {
      await completeWrite;
    }
    await execution.assertIndependentClosure();
    expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(0);
  } finally {
    await execution?.close();
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);

test('installed captured cleanup reconciles a consumed destroy after executor finalization fails with empty state', async () => {
  const f = await fixture(false);
  let execution: InstalledGcpCleanupExecution | undefined;
  let opened: Awaited<ReturnType<typeof resumeInitialGcpCapturedCleanupRuntime>> | undefined;
  const resume = async () => {
    execution = await f.resume();
    opened = await resumeInitialGcpCapturedCleanupRuntime({
      intent: f.i,
      platform: f.args.platform,
      review: f.args.review,
      approvedPlanHash: f.args.approvedPlanHash,
      reference: f.original.reference,
      reviewReference: f.review.captureReviewReference,
      executionDirectory: f.directory,
      api: f.args.api,
      execution,
      assertIndependentClosure: async () => {
        if (!execution) throw new Error('Original execution retired');
        await execution.assertIndependentClosure();
      },
    });
    return opened;
  };
  const finish = (session: Awaited<ReturnType<typeof resume>>) =>
    applyInitialGcpQualificationCleanup(
      session.runtime,
      f.i,
      session.origin,
      f.policy,
      f.review.record,
      f.review.review.planHash,
    );
  try {
    f.failCleanupFinalization();
    await expect(finish(await resume())).rejects.toThrow();
    expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(1);
    const statePath = join(f.directory, 'terraform.tfstate');
    const emptyState = await readFile(statePath);
    expect(JSON.parse(emptyState.toString()).resources).toEqual([]);
    opened?.close();
    await execution?.close();
    execution = undefined;
    opened = undefined;

    const recovery = await resume();
    expect(recovery.mode).toBe('completed-readonly');
    const reviewed = f.review.review.savedPlan;
    await expect(recovery.runtime.session.reconcileApplyFromEvidence(f.receipt, hash('foreign'))).rejects.toThrow();
    await expect(recovery.runtime.session.apply(reviewed, f.environment)).rejects.toThrow();
    const done = await finish(recovery);
    expect(done.state).toBe('done');
    expect(done.executionSubmitted).toBe(false);
    expect(done.absentObjects).toBe(21);
    expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(1);
    expect(await readFile(statePath)).toEqual(emptyState);
    const history = join(f.directory, 'plan-history');
    const archives = await Promise.all(
      (await readdir(history)).map(async (name) => {
        const directory = join(history, name);
        return {
          receipt: JSON.parse(await readFile(join(directory, 'plan-receipt.json'), 'utf8')),
          directory,
        };
      }),
    );
    const archive = archives.find(({ receipt }) => receipt.receipt.planSha256 === reviewed.planSha256);
    if (!archive) throw new Error('Original destroy archive missing');
    expect(archive.receipt.state).toBe('applied');
    expect(archive.receipt.receipt).toEqual(reviewed);
    const archivedPlan = await readFile(join(archive.directory, 'saved.tfplan'));
    expect(createHash('sha256').update(archivedPlan).digest('hex')).toBe(reviewed.planSha256);
    expect(await readdir(archive.directory)).toHaveLength(7);
  } finally {
    opened?.close();
    await execution?.close();
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);
