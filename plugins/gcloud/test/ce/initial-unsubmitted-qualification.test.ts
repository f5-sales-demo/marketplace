/** Source integration only: actual runner/producer/services, synthetic cloud/provider effects. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInstalledReaderInputRetention } from '../../../terraform/src/installed-reader-input-retention';
import { persistOriginalReaderGroupSet } from '../../../terraform/src/original-reader-group-closure';
import {
  type Deployment,
  type Invocation,
  type PlanReceipt,
  readOriginalTerraformPlanSource,
  TerraformRunner,
} from '../../../terraform/src/runner';
import { createCeTerraformService } from '../../../terraform/src/service';
import { createInstalledGcpCreateSubmission } from '../../../terraform/src/unsubmitted-gcp-create';
import { fingerprint } from '../../src/ce/discovery';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { createInitialGcpQualificationWorkflow } from '../../src/ce/initial-qualification-workflow';
import { translateGcpTerraformObserverSiteCompute } from '../../src/ce/observer-plan';
import type { GcpTerraformRequestReason } from '../../src/ce/request-reason';
import { GCP_OBSERVER_TERRAFORM_ARTIFACTS } from '../../src/ce/terraform-public-artifacts';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function fixture() {
  const f = await initialQualificationPlanFixture();
  if (!f.i.observer) throw new Error('Original observer required');
  const savedInputs = (await f.store.read('gcp-terraform-session-inputs.json')) as {
    inputs: { requestReason: GcpTerraformRequestReason };
  };
  const translated = translateGcpTerraformObserverSiteCompute(
    f.i,
    GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    f.i.observer,
    savedInputs.inputs.requestReason,
  );
  const owner = f.store.owner;
  const directory = join(f.store.directory, f.i.deploymentName);
  const deployment: Deployment = {
    schemaVersion: 1,
    engine: 'terraform',
    deploymentId: f.i.deploymentName,
    scope: { cloud: 'gcp', account: f.i.project, region: f.i.region },
    terraformVersion: GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions.terraform,
    configuration: JSON.stringify(translated.configuration),
    providerLock: GCP_OBSERVER_TERRAFORM_ARTIFACTS.providerLock,
    backendIdentity: `local:${f.i.deploymentName}`,
  };
  const producer = createInstalledGcpCreateSubmission({ store: f.store, owner, deployment });
  let destroyPlanCount = 0;
  let destroyed = false,
    originalReceipt: PlanReceipt | undefined,
    requested = 0;
  const commands: string[][] = [];
  const execute = async (invocation: Invocation) => {
    commands.push(invocation.args);
    const command = invocation.args[0];
    if (command === 'plan') {
      destroyed = invocation.args.includes('-destroy');
      await writeFile(
        join(directory, 'saved.tfplan'),
        destroyed ? `synthetic-empty-destroy-${destroyPlanCount++}` : 'synthetic-original-create',
        { mode: 0o600 },
      );
    }
    if (command === 'apply') {
      const projection = await readOriginalTerraformPlanSource(invocation.originalPlanSource, {
        directory,
        engine: 'terraform',
        deploymentId: f.i.deploymentName,
        scope: deployment.scope,
        terraformVersion: deployment.terraformVersion,
        backendIdentity: deployment.backendIdentity,
      });
      originalReceipt = structuredClone(projection.receipt) as PlanReceipt;
      await producer.admit(projection);
      throw new Error('synthetic failure before native executor');
    }
    return {
      code: 0,
      stdout:
        command === 'version'
          ? JSON.stringify({ terraform_version: deployment.terraformVersion })
          : command === 'show'
            ? JSON.stringify({
                format_version: '1.2',
                terraform_version: deployment.terraformVersion,
                complete: true,
                errored: false,
                applyable: !destroyed, // codespell:ignore applyable
                resource_changes: destroyed
                  ? []
                  : translated.inventory.all.map((address) => ({
                      address,
                      type: address.split('.')[0],
                      mode: 'managed',
                      change: {
                        actions: ['create'],
                        after: { name: address.split('.')[1], project: f.i.project, zone: f.i.sites[0].nodes[0].zone },
                        after_unknown: { id: true },
                        after_sensitive: {},
                      },
                    })),
                output_changes: {},
              })
            : '',
    };
  };
  const runner = new TerraformRunner(f.store.directory, execute, undefined, 'gcp-resource-plan-v1');
  await runner.prepare(deployment);
  const session = {
    plan: (env: Record<string, string | undefined>) => runner.plan(env),
    apply: (receipt: PlanReceipt, env: Record<string, string | undefined>) => runner.apply(receipt, env),
    readConfigurationSha256: () => runner.readConfigurationSha256(),
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: (receipt: PlanReceipt) => runner.readApplyCheckpoint(receipt),
  };
  const runtime = { ...f.runtime, session };
  const planner = createInitialGcpQualificationPlanner({
    sources: async () => f.sources,
    runtime: async () => runtime as never,
  });
  const planned = await planner({
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform',
    intent: f.i,
  });
  const platform = {
    storage: async () => f.store,
    gcpObservations: async () => ({
      terraformEnvironment: async () => f.environment,
      teardown: f.runtime.observePlatform,
    }),
  };
  let leaseCount = 0;
  const policy = {
    accountSha256: hash('synthetic-principal'),
    audienceSha256: hash('synthetic-client'),
    qualificationSha256: hash('synthetic-qualification'),
    closeFailedAcquisition: async () => {},
    acquire: async () => {
      const bytes = JSON.stringify({
        type: 'authorized_user',
        client_id: 'synthetic-client',
        client_secret: 'synthetic-secret',
        refresh_token: 'synthetic-refresh',
      });
      const path = join(f.store.directory, `synthetic-adc-${leaseCount++}.json`);
      await writeFile(path, bytes, { mode: 0o400 });
      const verifiedAt = Date.now();
      return {
        schemaVersion: 1,
        kind: 'google-adc-snapshot',
        owner,
        snapshotPath: path,
        snapshotSha256: hash(bytes),
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
        authenticationReceiptSha256: hash('synthetic-auth'),
        verifiedAt,
        expiresNoEarlierThan: verifiedAt + 3600000,
        assertOriginal: async () => {},
        closeAfterExecutorExit: async () => {},
      };
    },
  };
  const service = createCeTerraformService(async () => platform as never, {
    resolveRuntime: async () => ({ execute, googleAdc: policy }),
  } as never);
  const terraform = { ...service, bindGcpCaptureAccess: async () => {} };
  const workflow = createInitialGcpQualificationWorkflow({
    platform: async () => platform as never,
    api: () => f.runtime.api,
    terraform: async () => terraform,
    sources: async () => f.sources,
    runtime: async () => runtime as never,
    onApplyRequested: () => {
      requested++;
    },
  });
  const request = {
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform' as const,
    intent: f.i,
  };
  await expect(workflow({ ...request, phase: 'apply', approvedPlanHash: planned.review.planHash })).rejects.toThrow(
    'before native',
  );
  if (!originalReceipt) throw new Error('Original consumed receipt missing');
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
    createReceipt: () => originalReceipt,
    executionGroups: () => [],
    readInputs: async () => readerInputs,
  });
  await retention.retain();
  await producer.retireAndRetain({ assertIndependentClosure: async () => {}, readReference: retention.readReference });
  return {
    ...f,
    directory,
    workflow,
    request,
    commands,
    createHash: planned.review.planHash,
    requested: () => requested,
  };
}
test('registered initial no-state cleanup reviews all21 absences and completes two resumes without submitting', async () => {
  const f = await fixture();
  const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
  const review = planned.plan as {
    planHash: string;
    remaining: string[];
    state: { presence: string };
    savedPlan: PlanReceipt;
  };
  expect(planned.executionSubmitted).toBe(false);
  expect(review.remaining).toEqual([]);
  expect(review.state.presence).toBe('absent');
  expect(review.savedPlan.noChanges).toBe(true);
  const before = f.requested();
  for (let n = 0; n < 3; n++) {
    const done = await f.workflow({ ...f.request, phase: 'cleanup-apply', approvedPlanHash: review.planHash });
    expect(done.state).toBe('done');
    expect(done.absentObjects).toBe(21);
    expect(done.executionSubmitted).toBe(false);
  }
  expect(f.requested()).toBe(before);
  const again = await f.workflow({ ...f.request, phase: 'apply', approvedPlanHash: f.createHash });
  expect(again.executionSubmitted).toBe(false);
  expect(f.requested()).toBe(before);
  expect(f.commands.filter((args) => args[0] === 'apply')).toHaveLength(1);
  expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
  expect(JSON.parse(await readFile(join(f.directory, 'plan-receipt.json'), 'utf8')).state).toBe('planned');
  expect(await Bun.file(join(f.directory, '.terraform-executor-lock/capture-unresolved.json')).exists()).toBe(false);
});

for (const fault of ['wrong-approval', 'state-appeared', 'foreign-resource', 'stale-review'] as const)
  test(`registered no-state completion refuses ${fault} without native apply`, async () => {
    const f = await fixture();
    const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
    let review = planned.plan as { planHash: string; createdAt: string };
    if (fault === 'state-appeared')
      await writeFile(join(f.directory, 'terraform.tfstate'), '{"resources":[]}', { mode: 0o600 });
    if (fault === 'foreign-resource') f.runtime.api.exec = async () => ({ stdout: '{}', stderr: '', exitCode: 0 });
    if (fault === 'stale-review') {
      const old = structuredClone(planned.plan) as Record<string, unknown>;
      old.createdAt = new Date(Date.now() - 600000).toISOString();
      delete old.planHash;
      const replacement = { ...old, planHash: fingerprint(old) };
      const record = await f.store.writeImmutableBytes(
        `immutable-gcp-unsubmitted-review-${replacement.planHash.slice(7)}.json`,
        Buffer.from(JSON.stringify(replacement)),
      );
      await f.store.write(`gcp-initial-cleanup-review-source-${replacement.planHash.slice(7)}.json`, { record });
      review = replacement as typeof review;
    }
    const before = f.requested();
    await expect(
      f.workflow({
        ...f.request,
        phase: 'cleanup-apply',
        approvedPlanHash: fault === 'wrong-approval' ? `sha256:${'f'.repeat(64)}` : review.planHash,
      }),
    ).rejects.toThrow();
    expect(f.requested()).toBe(before);
    expect(f.commands.filter((args) => args[0] === 'apply')).toHaveLength(1);
  });
test('approval persisted before interruption resumes without rewriting it or submitting an apply', async () => {
  const f = await fixture();
  const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
  const review = planned.plan as { planHash: string };
  const original = f.store.writeImmutableBytes.bind(f.store);
  let interrupted = false;
  f.store.writeImmutableBytes = async (name, bytes) => {
    const record = await original(name, bytes);
    if (!interrupted && name.startsWith('immutable-gcp-unsubmitted-approval-')) {
      interrupted = true;
      throw new Error('synthetic interruption after durable approval');
    }
    return record;
  };
  const request = { ...f.request, phase: 'cleanup-apply' as const, approvedPlanHash: review.planHash };
  await expect(f.workflow(request)).rejects.toThrow('after durable approval');
  const before = f.requested();
  const done = await f.workflow(request);
  expect(done.state).toBe('done');
  expect(done.absentObjects).toBe(21);
  expect(done.executionSubmitted).toBe(false);
  expect(f.requested()).toBe(before);
});

test('completed no-state recovery requires its original durable cleanup approval', async () => {
  const f = await fixture();
  const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
  const review = planned.plan as { planHash: string };
  const request = { ...f.request, phase: 'cleanup-apply' as const, approvedPlanHash: review.planHash };
  await f.workflow(request);
  await rm(join(f.store.directory, `immutable-gcp-unsubmitted-approval-${review.planHash.slice(7)}.json`));
  await expect(f.workflow(request)).rejects.toThrow('approval');
});

test('interruption after final empty planning recovers its inspected empty outcome with the original approval', async () => {
  const f = await fixture();
  const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
  const review = planned.plan as { planHash: string };
  const original = f.store.write.bind(f.store);
  let interrupted = false;
  f.store.write = async (name, value) => {
    if (!interrupted && name.startsWith('gcp-initial-unsubmitted-cleanup-')) {
      interrupted = true;
      throw new Error('synthetic interruption before completed journal');
    }
    return original(name, value);
  };
  const request = { ...f.request, phase: 'cleanup-apply' as const, approvedPlanHash: review.planHash };
  await expect(f.workflow(request)).rejects.toThrow('before completed journal');
  const done = await f.workflow(request);
  expect(done.state).toBe('done');
  expect(done.absentObjects).toBe(21);
  expect(done.executionSubmitted).toBe(false);
});

test('concurrent registered resumes serialize completion without a second create or apply', async () => {
  const f = await fixture();
  const planned = await f.workflow({ ...f.request, phase: 'cleanup-plan' });
  const review = planned.plan as { planHash: string };
  const request = { ...f.request, phase: 'cleanup-apply' as const, approvedPlanHash: review.planHash };
  const outcomes = await Promise.allSettled([f.workflow(request), f.workflow(request)]);
  expect(outcomes.some((r) => r.status === 'fulfilled' && r.value.state === 'done')).toBe(true);
  const done = await f.workflow(request);
  expect(done.state).toBe('done');
  expect(done.executionSubmitted).toBe(false);
  expect(done.absentObjects).toBe(21);
  expect(f.commands.filter((args) => args[0] === 'apply')).toHaveLength(1);
});
