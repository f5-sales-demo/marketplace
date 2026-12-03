/** Actual reviewed workflow/controllers over synthetic deployment/credential/cloud effects. */
import { expect, test } from 'bun:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { fingerprint } from '../../src/ce/discovery';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { createInitialGcpQualificationWorkflow } from '../../src/ce/initial-qualification-workflow';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';
import { initialCleanupSourceFixture } from './initial-qualification-source-fixtures';

async function applyFixture() {
  const f = await initialQualificationPlanFixture();
  let requested = 0,
    runtimes = 0;
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: async () => ({ schemaVersion: 1, planSha256: f.receipt.planSha256, state: 'applied' }),
    apply: async () => {
      f.seen.apply++;
      const directory = join(f.store.directory, f.i.deploymentName);
      await mkdir(directory, { mode: 0o700, recursive: true });
      await writeFile(join(directory, 'plan-receipt.json'), JSON.stringify({ state: 'applied', receipt: f.receipt }), {
        mode: 0o600,
      });
    },
  });
  const platform = { storage: async () => f.store };
  const terraform = {
    bindGcpCaptureAccess: async () => {},
    openGcpCleanupExecution: async () => {
      throw new Error('Unexpected cleanup');
    },
    resumeGcpCleanupExecution: async () => {
      throw new Error('Unexpected cleanup');
    },
  };
  const planner = createInitialGcpQualificationPlanner({
    sources: async () => f.sources,
    runtime: async () => f.runtime as never,
  });
  const review = await planner({
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform',
    intent: f.i,
  });
  const workflow = createInitialGcpQualificationWorkflow({
    platform: async () => platform as never,
    api: () => f.runtime.api,
    terraform: async () => terraform as never,
    sources: async () => f.sources,
    runtime: async () => {
      runtimes++;
      return f.runtime as never;
    },
    onApplyRequested: () => {
      requested++;
    },
  });
  const request = {
    phase: 'apply' as const,
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform' as const,
    intent: f.i,
    approvedPlanHash: review.review.planHash,
  };
  return { ...f, review, workflow, request, requested: () => requested, runtimes: () => runtimes };
}
test('initial workflow consumes reviewed deployment once and inspects repeated apply without opening another actor', async () => {
  const f = await applyFixture();
  const first = await f.workflow(f.request);
  expect(first.executionSubmitted).toBe(true);
  expect(first.publicationQualified).toBe(false);
  const again = await f.workflow(f.request);
  expect(again.executionSubmitted).toBe(false);
  expect(again.state).toBe('original-submission-inspected');
  expect(f.seen.apply).toBe(1);
  expect(f.requested()).toBe(1);
  expect(f.runtimes()).toBe(1);
});
test('wrong original approval refuses before acquiring deployment runtime or notifying a request', async () => {
  const f = await applyFixture();
  await expect(f.workflow({ ...f.request, approvedPlanHash: `sha256:${'0'.repeat(64)}` })).rejects.toThrow();
  expect(f.seen.apply).toBe(0);
  expect(f.requested()).toBe(0);
  expect(f.runtimes()).toBe(0);
});
async function workflowCleanupFixture(successful = true) {
  const f = await initialCleanupSourceFixture(successful);
  let requests = 0;
  await f.store.write(`gcp-initial-review-source-${f.args.approvedPlanHash.slice(7)}.json`, f.args.review);
  const readerReference = await f.store.writeImmutableBytes(
    'immutable-synthetic-workflow-readers.json',
    Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        kind: 'original-installed-reader-inputs',
        owner: f.store.owner,
        createReceipt: f.receipt,
        readerInputs: f.args.readerInputs,
      }),
    ),
  );
  const execution = {
    ...f.args.execution,
    readerReference,
    executionAuthorized: false as const,
    assertIndependentClosure: f.args.inspection.assertIndependentClosure,
    googleAdcEnvironment: async () => ({ GOOGLE_APPLICATION_CREDENTIALS: join(f.root, 'synthetic-adc.json') }),
    close: async () => {},
  };
  const terraform = {
    bindGcpCaptureAccess: async () => {},
    openGcpCleanupExecution: async () => execution,
    resumeGcpCleanupExecution: async () => execution,
  };
  const workflow = createInitialGcpQualificationWorkflow({
    platform: async () => f.args.platform,
    api: () => f.args.api,
    terraform: async () => terraform as never,
    sources: async () => f.sources,
    runtime: async () => {
      throw new Error('Original create actor must not open');
    },
    onApplyRequested: () => {
      requests++;
    },
  });
  const input = {
    phase: 'cleanup-plan' as const,
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform' as const,
    intent: f.i,
  };
  return { ...f, input, workflow, requests: () => requests };
}
test('registered workflow plans typed cleanup and reopens its original source for apply and two completed inspections', async () => {
  const f = await workflowCleanupFixture();
  const { workflow, input } = f;
  const planned = await workflow(input);
  const plan = planned.plan as { planHash: string; remaining: string[] };
  expect(plan.remaining).toHaveLength(21);
  expect(planned.executionSubmitted).toBe(false);
  const applied = await workflow({ ...input, phase: 'cleanup-apply', approvedPlanHash: plan.planHash });
  expect(applied.state).toBe('done');
  expect(applied.absentObjects).toBe(21);
  expect(f.requests()).toBe(1);
  for (let n = 0; n < 2; n++) {
    const again = await workflow({ ...input, phase: 'cleanup-apply', approvedPlanHash: plan.planHash });
    expect(again.executionSubmitted).toBe(false);
  }
  expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(1);
  expect(f.requests()).toBe(1);
});

test.each([false, true])(
  'registered cleanup refreshes its saved review without submitting: successful=%s',
  async (successful) => {
    const f = await workflowCleanupFixture(successful);
    const first = await f.workflow(f.input);
    const prior = first.plan as { planHash: string; state: unknown; original: unknown; remaining: string[] };
    const original = await f.store.read(`gcp-initial-cleanup-review-source-${prior.planHash.slice(7)}.json`);
    const refreshed = await f.workflow(f.input);
    const current = refreshed.plan as typeof prior;
    expect(refreshed.state).toBe('initial-cleanup-review-required');
    expect(refreshed.executionSubmitted).toBe(false);
    expect(current.planHash).not.toBe(prior.planHash);
    expect(current.state).toEqual(prior.state);
    expect(current.original).toEqual(prior.original);
    expect(current.remaining).toEqual(prior.remaining);
    expect(current.remaining).toHaveLength(21);
    expect(await f.store.read(`gcp-initial-cleanup-review-source-${prior.planHash.slice(7)}.json`)).toEqual(original);
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(0);
    expect(f.requests()).toBe(0);
  },
);

test('changed current cleanup review reference refuses before another destroy is planned', async () => {
  const f = await workflowCleanupFixture(false);
  await f.workflow(f.input);
  const reference = (await f.store.read('gcp-initial-cleanup-current-review-source.json')) as {
    captureReviewReference: { binding: { sha256: string } };
  };
  reference.captureReviewReference.binding.sha256 = '0'.repeat(64);
  await f.store.write('gcp-initial-cleanup-current-review-source.json', reference);
  const plans = f.commands.filter((c) => c[0] === 'plan').length;
  await expect(f.workflow(f.input)).rejects.toThrow();
  expect(f.commands.filter((c) => c[0] === 'plan')).toHaveLength(plans);
  expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(0);
  expect(f.requests()).toBe(0);
});

test('stale initial approval refuses before a new runtime opens', async () => {
  const f = await applyFixture();
  const stale = structuredClone(f.review.review);
  stale.createdAt = new Date(Date.now() - 600000).toISOString();
  const { planHash, ...body } = stale;
  stale.planHash = fingerprint(body);
  const record = await f.store.writeImmutableBytes(
    'immutable-example-stale-workflow.json',
    Buffer.from(JSON.stringify(stale)),
  );
  await f.store.write(`gcp-initial-review-source-${stale.planHash.slice(7)}.json`, record);
  await expect(f.workflow({ ...f.request, approvedPlanHash: stale.planHash })).rejects.toThrow('stale');
  expect(f.runtimes()).toBe(0);
  expect(f.requested()).toBe(0);
});

for (const empty of [false, true])
  test(`natural incomplete create ${empty ? 'with zero resources ' : ''}and independently closed readers can plan cleanup without a failed-capture marker`, async () => {
    const f = await initialCleanupSourceFixture(false);
    await rm(join(f.lock, 'capture-unresolved.json'));
    if (empty) {
      // Set both the synthetic provider's backing state and its independent cloud
      // view to the original empty outcome, then clear fixture-only command history.
      await f.args.execution.execute({ cwd: f.args.inspection.directory, args: ['apply'], env: {} });
      f.commands.length = 0;
    }
    const reader = join(f.root, 'closed-original-reader.json');
    await writeFile(reader, '{"closed":true}', { mode: 0o400 });
    const readerInputs = { reader: (await readOwnedInstalledInput(reader)).binding };
    const readerReference = await f.store.writeImmutableBytes(
      'immutable-example-closed-reader-reference.json',
      Buffer.from(
        JSON.stringify({
          schemaVersion: 1,
          kind: 'original-installed-reader-inputs',
          owner: f.store.owner,
          createReceipt: f.receipt,
          readerInputs,
        }),
      ),
    );
    await f.store.write(`gcp-initial-review-source-${f.args.approvedPlanHash.slice(7)}.json`, f.args.review);
    const execution = {
      ...f.args.execution,
      readerReference,
      executionAuthorized: false as const,
      assertIndependentClosure: async () => {},
      googleAdcEnvironment: async () => ({ GOOGLE_APPLICATION_CREDENTIALS: join(f.root, 'synthetic-adc.json') }),
      close: async () => {},
    };
    const terraform = {
      bindGcpCaptureAccess: async () => {},
      openGcpCleanupExecution: async () => execution,
      resumeGcpCleanupExecution: async () => execution,
    };
    const workflow = createInitialGcpQualificationWorkflow({
      platform: async () => f.args.platform,
      api: () => f.args.api,
      terraform: async () => terraform as never,
      sources: async () => f.sources,
      runtime: async () => {
        throw new Error('No create actor replay');
      },
    });
    const planned = await workflow({
      phase: 'cleanup-plan',
      project: f.i.project,
      region: f.i.region,
      deploymentName: f.i.deploymentName,
      platformContext: f.i.platformContext,
      engine: 'terraform',
      intent: f.i,
    });
    expect((planned.plan as { remaining: string[] }).remaining).toHaveLength(empty ? 0 : 21);
    expect(planned.executionSubmitted).toBe(false);
    expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(false);
    const hash = (planned.plan as { planHash: string }).planHash;
    for (let n = 0; n < 3; n++) {
      const done = await workflow({
        phase: 'cleanup-apply',
        project: f.i.project,
        region: f.i.region,
        deploymentName: f.i.deploymentName,
        platformContext: f.i.platformContext,
        engine: 'terraform',
        intent: f.i,
        approvedPlanHash: hash,
      });
      expect(done.state).toBe('done');
      expect(done.absentObjects).toBe(21);
      if (empty || n > 0) expect(done.executionSubmitted).toBe(false);
    }
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(empty ? 0 : 1);
  });
