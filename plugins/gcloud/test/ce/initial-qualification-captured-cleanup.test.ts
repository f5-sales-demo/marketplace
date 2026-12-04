/** Source qualification: real shared storage/session with synthetic cloud and Terraform effects. */
import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gcpCaptureCleanupReadCommands } from '../../src/ce/capture-cleanup-cli';
import {
  openInitialGcpCapturedCleanupRuntime,
  resumeInitialGcpCapturedCleanupRuntime,
} from '../../src/ce/initial-qualification-captured-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../src/ce/initial-qualification-cleanup';
import { readInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';

import { initialCleanupSourceFixture as fixture } from './initial-qualification-source-fixtures';

test('initial captured cleanup reopens original shared sessions from its durable source without replay', async () => {
  const f = await fixture();
  const original = await openInitialGcpCapturedCleanupRuntime(f.args);
  const reference = structuredClone(original.reference);
  original.close();
  const args = {
    intent: f.i,
    platform: f.args.platform,
    review: f.args.review,
    approvedPlanHash: f.args.approvedPlanHash,
    reference,
    executionDirectory: f.args.inspection.directory,
    api: f.args.api,
    execution: f.args.execution,
    assertIndependentClosure: async () => f.args.inspection.assertIndependentClosure(),
  };
  for (let n = 0; n < 2; n++) {
    const resumed = await resumeInitialGcpCapturedCleanupRuntime(args);
    try {
      expect(resumed.mode).toBe('original');
      const proof = await readInitialGcpCleanupOrigin(resumed.origin, f.i);
      expect(proof.owned.addresses).toHaveLength(21);
      expect((await resumed.runtime.session.readStateIdentity?.())?.lineage).toBe('original-initial-fixture');
      await expect(resumed.runtime.session.apply(f.receipt, resumed.runtime.environment)).rejects.toThrow();
    } finally {
      resumed.close();
    }
  }
  expect(f.commands.some((c) => c[0] === 'apply')).toBe(false);
  expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(true);
  expect(await Bun.file(join(f.store.directory, 'gcp-tf-public-deployment.json')).exists()).toBe(false);
});

test('actual initial reviewed destroy survives source retirement and two completed reopens without replay', async () => {
  const f = await fixture();
  const first = await openInitialGcpCapturedCleanupRuntime(f.args);
  const reference = first.reference;
  const review = await planInitialGcpQualificationCleanup(first.runtime, f.i, first.origin, f.policy);
  expect(review.captureReviewReference).toBeDefined();
  first.close();
  const args = {
    intent: f.i,
    platform: f.args.platform,
    review: f.args.review,
    approvedPlanHash: f.args.approvedPlanHash,
    reference,
    reviewReference: review.captureReviewReference,
    executionDirectory: f.args.inspection.directory,
    api: f.args.api,
    execution: f.args.execution,
    assertIndependentClosure: async () => f.args.inspection.assertIndependentClosure(),
  };
  const second = await resumeInitialGcpCapturedCleanupRuntime(args);
  try {
    expect(second.mode).toBe('planned-destroy');
    const result = await applyInitialGcpQualificationCleanup(
      second.runtime,
      f.i,
      second.origin,
      f.policy,
      review.record,
      review.review.planHash,
    );
    expect(result.state).toBe('done');
    expect(result.absentObjects).toBe(21);
  } finally {
    second.close();
  }
  const before = f.commands.filter((command) => command[0] === 'apply').length;
  for (let n = 0; n < 2; n++) {
    const reopened = await resumeInitialGcpCapturedCleanupRuntime(args);
    try {
      expect(reopened.mode).toBe('completed-readonly');
      const result = await applyInitialGcpQualificationCleanup(
        reopened.runtime,
        f.i,
        reopened.origin,
        f.policy,
        review.record,
        review.review.planHash,
      );
      expect(result.state).toBe('done');
      expect(result.executionSubmitted).toBe(false);
    } finally {
      reopened.close();
    }
  }
  expect(before).toBe(1);
  expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(1);
  expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(true);
});

test('a fresh Bun process restores initial authority and the actual shared session without execution', async () => {
  const f = await fixture();
  const first = await openInitialGcpCapturedCleanupRuntime(f.args);
  const reference = first.reference;
  first.close();
  const responses: Record<string, unknown> = {};
  for (const args of gcpCaptureCleanupReadCommands(f.i))
    responses[JSON.stringify(args)] = await f.args.api.exec('gcloud', [...args]);
  const platformResponses = Object.fromEntries(
    await Promise.all(
      f.i.sites[0].nodes.map(async (node) => {
        const name = `${node.name}-token`;
        return [name, await f.cloud.runtime.observePlatform(f.i.sites[0].name, name)];
      }),
    ),
  );
  const payload = join(f.root, 'initial-replay.private.json');
  await writeFile(
    payload,
    JSON.stringify({
      intent: f.i,
      root: f.root,
      review: f.args.review,
      approvedPlanHash: f.args.approvedPlanHash,
      reference,
      directory: f.args.inspection.directory,
      environment: f.environment,
      responses,
      platformResponses,
    }),
    { mode: 0o400 },
  );
  const source = join(f.root, 'initial-replay.ts');
  const resumeModule = new URL('../../src/ce/initial-qualification-captured-cleanup.ts', import.meta.url).pathname;
  const originModule = new URL('../../src/ce/initial-qualification-cleanup-origin.ts', import.meta.url).pathname;
  const storeModule = new URL('../../../platform/src/ce/deployment-store.ts', import.meta.url).pathname;
  const lockModule = new URL('../../../platform/src/ce/process-lock.ts', import.meta.url).pathname;
  await writeFile(
    source,
    [
      `import { resumeInitialGcpCapturedCleanupRuntime } from ${JSON.stringify(resumeModule)};`,
      `import { readInitialGcpCleanupOrigin } from ${JSON.stringify(originModule)};`,
      `import { CeDeploymentStore } from ${JSON.stringify(storeModule)};`,
      `import { assertExecutorProcessGroupAbsent } from ${JSON.stringify(lockModule)};`,
      'import { join } from "node:path";',
      'const p=await Bun.file(process.argv[2]).json();',
      'const owner={provider:"gcp",engine:"terraform",account:p.intent.project,region:p.intent.region,deploymentId:p.intent.deploymentName};',
      'const store=await CeDeploymentStore.open(p.root,owner);',
      'const commands=[];',
      'const execute=async invocation=>{commands.push(invocation.args);if(invocation.args[0]==="version")return {code:0,stdout:JSON.stringify({terraform_version:"1.17.3"})};throw new Error("Unexpected source execution");};',
      'const platform={storage:async()=>store,gcpObservations:async()=>({terraformEnvironment:async()=>p.environment,teardown:async(_site,token)=>p.platformResponses[token]})};',
      'const api={exec:async(_command,args)=>{const value=p.responses[JSON.stringify(args)];if(!value)throw new Error("Unbound source read");return value;}};',
      'const {createCeTerraformService}=await import(' +
        JSON.stringify(new URL('../../../terraform/src/service.ts', import.meta.url).pathname) +
        ');',
      'const manifest=await Bun.file(join(p.directory,"deployment.json")).json();',
      'const {configurationSha256,providerLockSha256,...deploymentFields}=manifest;',
      'const deployment={...deploymentFields,configuration:await Bun.file(join(p.directory,"main.tf.json")).text(),providerLock:await Bun.file(join(p.directory,".terraform.lock.hcl")).text()};',
      'const execution={execute,openSession:async recovery=>createCeTerraformService(async()=>platform,{execute,assertApplyReady:async()=>{await store.verify();},planSource:"gcp-resource-plan-v1",...(recovery?{captureCleanup:recovery}:{})}).open(store.owner,deployment,true)};',
      'const opened=await resumeInitialGcpCapturedCleanupRuntime({intent:p.intent,platform,review:p.review,approvedPlanHash:p.approvedPlanHash,reference:p.reference,executionDirectory:p.directory,api,execution,assertIndependentClosure:async()=>assertExecutorProcessGroupAbsent(join(p.directory,".terraform-executor-lock"))});',
      'try{const proof=await readInitialGcpCleanupOrigin(opened.origin,p.intent);const state=await opened.runtime.session.readStateIdentity();console.log(JSON.stringify({mode:opened.mode,owned:proof.owned.addresses.length,lineage:state.lineage,commands,executionAuthorized:opened.origin.executionAuthorized}));}finally{opened.close();}',
    ].join('\n'),
    { mode: 0o400 },
  );
  const child = Bun.spawn([process.execPath, source, payload], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect(await child.exited).toBe(0);
  expect(stderr).toBe('');
  expect(JSON.parse(stdout)).toEqual({
    mode: 'original',
    owned: 21,
    lineage: 'original-initial-fixture',
    commands: [],
    executionAuthorized: false,
  });
});

test('interrupted initial cleanup reopens only its surviving subset and requires a new reviewed destroy', async () => {
  const f = await fixture();
  const first = await openInitialGcpCapturedCleanupRuntime(f.args);
  const review = await planInitialGcpQualificationCleanup(first.runtime, f.i, first.origin, f.policy);
  const reference = first.reference;
  f.interruptCleanup();
  const partial = await applyInitialGcpQualificationCleanup(
    first.runtime,
    f.i,
    first.origin,
    f.policy,
    review.record,
    review.review.planHash,
  );
  expect(partial.state).toBe('reconciliation-required');
  first.close();
  const reopened = await resumeInitialGcpCapturedCleanupRuntime({
    intent: f.i,
    platform: f.args.platform,
    review: f.args.review,
    approvedPlanHash: f.args.approvedPlanHash,
    reference,
    reviewReference: review.captureReviewReference,
    executionDirectory: f.args.inspection.directory,
    api: f.args.api,
    execution: f.args.execution,
    assertIndependentClosure: async () => f.args.inspection.assertIndependentClosure(),
  });
  try {
    expect(reopened.mode).toBe('partial-replan-required');
    const old = await applyInitialGcpQualificationCleanup(
      reopened.runtime,
      f.i,
      reopened.origin,
      f.policy,
      review.record,
      review.review.planHash,
    );
    expect(old.executionSubmitted).toBe(false);
    expect(old.state).toBe('reconciliation-required');
    expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(1);
    const current = await planInitialGcpQualificationCleanup(reopened.runtime, f.i, reopened.origin, f.policy);
    expect(current.review.remaining).toHaveLength(20);
    expect(current.captureReviewReference).toBeDefined();
    const done = await applyInitialGcpQualificationCleanup(
      reopened.runtime,
      f.i,
      reopened.origin,
      f.policy,
      current.record,
      current.review.planHash,
    );
    expect(done.state).toBe('done');
    expect(done.absentObjects).toBe(21);
    expect(f.commands.filter((command) => command[0] === 'apply')).toHaveLength(2);
  } finally {
    reopened.close();
  }
});

for (const change of ['closure', 'endpoint', 'engine'] as const)
  test(`initial durable opener refuses changed original ${change} before shared execution`, async () => {
    const f = await fixture();
    const original = await openInitialGcpCapturedCleanupRuntime(f.args);
    const reference = original.reference;
    original.close();
    const before = f.commands.length;
    f.change(change);
    if (change === 'engine') f.i.engine = 'native';
    await expect(
      resumeInitialGcpCapturedCleanupRuntime({
        intent: f.i,
        platform: f.args.platform,
        review: f.args.review,
        approvedPlanHash: f.args.approvedPlanHash,
        reference,
        executionDirectory: f.args.inspection.directory,
        api: f.args.api,
        execution: f.args.execution,
        assertIndependentClosure: async () => f.args.inspection.assertIndependentClosure(),
      }),
    ).rejects.toThrow();
    expect(f.commands).toHaveLength(before);
  });
test('initial captured cleanup opens the actual shared runner, retains original failed locks and refuses create replay', async () => {
  const f = await fixture(),
    opened = await openInitialGcpCapturedCleanupRuntime(f.args);
  try {
    const proof = await readInitialGcpCleanupOrigin(opened.origin, f.i);
    expect(proof.owned.addresses).toHaveLength(21);
    expect((await opened.runtime.session.readStateIdentity?.())?.lineage).toBe('original-initial-fixture');
    await expect(opened.runtime.session.apply(f.receipt, opened.runtime.environment)).rejects.toThrow();
    expect(f.commands.some((c) => c[0] === 'apply')).toBe(false);
    expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(true);
    expect(await Bun.file(join(f.store.directory, 'gcp-tf-public-deployment.json')).exists()).toBe(false);
    f.change('credential');
    await readInitialGcpCleanupOrigin(opened.origin, f.i);
    f.change('endpoint');
    await expect(readInitialGcpCleanupOrigin(opened.origin, f.i)).rejects.toThrow();
  } finally {
    opened.close();
  }
});
test('initial captured cleanup refuses original reader closure before any shared runner command', async () => {
  const f = await fixture();
  f.change('closure');
  await expect(openInitialGcpCapturedCleanupRuntime(f.args)).rejects.toThrow();
  expect(f.commands).toHaveLength(0);
});
