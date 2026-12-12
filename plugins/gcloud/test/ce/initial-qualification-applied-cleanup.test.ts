/** Source qualification: genuine shared state/session with synthetic cloud effects. */
import { expect, test } from 'bun:test';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gcpCaptureCleanupReadCommands } from '../../src/ce/capture-cleanup-cli';
import {
  openInitialGcpAppliedCleanupRuntime,
  resumeInitialGcpAppliedCleanupRuntime,
} from '../../src/ce/initial-qualification-applied-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../src/ce/initial-qualification-cleanup';
import { readInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';
import { initialCleanupSourceFixture } from './initial-qualification-source-fixtures';

test('successful initial source cleanup restores complete ownership without failed flags or public journals', async () => {
  const f = await initialCleanupSourceFixture(true);
  const first = await openInitialGcpAppliedCleanupRuntime(f.args);
  try {
    expect((await readInitialGcpCleanupOrigin(first.origin, f.i)).owned.addresses).toHaveLength(21);
    expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(false);
    expect(await Bun.file(join(f.store.directory, 'gcp-tf-public-deployment.json')).exists()).toBe(false);
    await expect(first.runtime.session.apply(f.receipt, first.runtime.environment)).rejects.toThrow();
  } finally {
    first.close();
  }
});

test('successful initial reviewed cleanup survives two completed source reopens without submission', async () => {
  const f = await initialCleanupSourceFixture(true);
  const first = await openInitialGcpAppliedCleanupRuntime(f.args);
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
  const second = await resumeInitialGcpAppliedCleanupRuntime(args);
  try {
    expect(second.mode).toBe('planned-destroy');
    const done = await applyInitialGcpQualificationCleanup(
      second.runtime,
      f.i,
      second.origin,
      f.policy,
      review.record,
      review.review.planHash,
    );
    expect(done.state).toBe('done');
    expect(done.absentObjects).toBe(21);
  } finally {
    second.close();
  }
  for (let n = 0; n < 2; n++) {
    const reopened = await resumeInitialGcpAppliedCleanupRuntime(args);
    try {
      expect(reopened.mode).toBe('completed-readonly');
      const done = await applyInitialGcpQualificationCleanup(
        reopened.runtime,
        f.i,
        reopened.origin,
        f.policy,
        review.record,
        review.review.planHash,
      );
      expect(done.state).toBe('done');
      expect(done.executionSubmitted).toBe(false);
    } finally {
      reopened.close();
    }
  }
  expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(1);
  expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(false);
});

for (const mode of ['unattested', 'closure', 'failed-capture'] as const)
  test(`successful initial source refuses invalid original proof: ${mode}`, async () => {
    const f = await initialCleanupSourceFixture(mode !== 'failed-capture');
    if (mode === 'closure') f.change('closure');
    if (mode === 'unattested') {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(
        join(f.args.inspection.directory, 'plan-receipt.json'),
        JSON.stringify({ state: 'applying', receipt: f.receipt }),
        { mode: 0o600 },
      );
    }
    await expect(openInitialGcpAppliedCleanupRuntime(f.args)).rejects.toThrow();
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(0);
  });

function resumeArgs(
  f: Awaited<ReturnType<typeof initialCleanupSourceFixture>>,
  reference: Parameters<typeof resumeInitialGcpAppliedCleanupRuntime>[0]['reference'],
) {
  return {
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
}
test('successful initial interrupted cleanup requires a new reviewed surviving subset and never replays', async () => {
  const f = await initialCleanupSourceFixture(true);
  const first = await openInitialGcpAppliedCleanupRuntime(f.args);
  const reference = first.reference;
  let review: Awaited<ReturnType<typeof planInitialGcpQualificationCleanup>>;
  try {
    review = await planInitialGcpQualificationCleanup(first.runtime, f.i, first.origin, f.policy);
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
    expect(partial.absentObjects).toBe(1);
  } finally {
    first.close();
  }
  const second = await resumeInitialGcpAppliedCleanupRuntime({
    ...resumeArgs(f, reference),
    reviewReference: review.captureReviewReference,
  });
  try {
    expect(second.mode).toBe('partial-replan-required');
    const inspected = await applyInitialGcpQualificationCleanup(
      second.runtime,
      f.i,
      second.origin,
      f.policy,
      review.record,
      review.review.planHash,
    );
    expect(inspected.executionSubmitted).toBe(false);
    const fresh = await planInitialGcpQualificationCleanup(second.runtime, f.i, second.origin, f.policy);
    expect(fresh.review.remaining).toHaveLength(20);
    const done = await applyInitialGcpQualificationCleanup(
      second.runtime,
      f.i,
      second.origin,
      f.policy,
      fresh.record,
      fresh.review.planHash,
    );
    expect(done.state).toBe('done');
    expect(done.absentObjects).toBe(21);
  } finally {
    second.close();
  }
  expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(2);
});
test('successful initial context credentials rotate while all session operations retire on closure', async () => {
  const f = await initialCleanupSourceFixture(true);
  const first = await openInitialGcpAppliedCleanupRuntime(f.args);
  try {
    f.change('credential');
    await first.runtime.session.readStateIdentity?.();
    expect(first.runtime.environment.XCSH_API_TOKEN).toBe('synthetic-renewed');
    for (const name of ['plan', 'planAction', 'reviseConfiguration', 'reconcileApplyFromEvidence'] as const)
      await expect(
        (first.runtime.session[name] as (...args: unknown[]) => Promise<unknown>)(f.receipt, f.environment),
      ).rejects.toThrow();
    f.change('closure');
    await expect(first.runtime.session.readStateIdentity?.()).rejects.toThrow();
  } finally {
    first.close();
  }
  await expect(first.runtime.session.readStateIdentity?.()).rejects.toThrow();
  expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(0);
});
for (const mode of ['reader', 'identity', 'endpoint'] as const)
  test(`successful initial source rejects changed original ${mode}`, async () => {
    const f = await initialCleanupSourceFixture(true);
    const first = await openInitialGcpAppliedCleanupRuntime(f.args);
    const reference = first.reference;
    first.close();
    if (mode === 'reader') {
      const replacement = join(f.store.directory, 'replacement-reader.json');
      await writeFile(replacement, 'changed-original-reader', { mode: 0o400 });
      await rename(replacement, join(f.store.directory, 'original-reader.json'));
    }
    if (mode === 'endpoint') f.change('endpoint');
    if (mode === 'identity') {
      const path = join(f.args.inspection.directory, 'terraform.tfstate');
      const state = await Bun.file(path).json();
      state.resources[0].instances[0].attributes.id = 'replacement';
      state.serial++;
      await writeFile(path, JSON.stringify(state), { mode: 0o600 });
    }
    await expect(resumeInitialGcpAppliedCleanupRuntime(resumeArgs(f, reference))).rejects.toThrow();
    expect(f.commands.filter((c) => c[0] === 'apply')).toHaveLength(0);
  });
test('fresh Bun process restores successful initial authority without worker evidence or provider execution', async () => {
  const f = await initialCleanupSourceFixture(true);
  const first = await openInitialGcpAppliedCleanupRuntime(f.args);
  const reference = first.reference;
  first.close();
  const responses: Record<string, unknown> = {};
  for (const args of gcpCaptureCleanupReadCommands(f.i))
    responses[JSON.stringify(args)] = await f.args.api.exec('gcloud', [...args]);
  const platformResponses = Object.fromEntries(
    await Promise.all(
      f.i.sites[0].nodes.map(async (node) => [
        `${node.name}-token`,
        await f.cloud.runtime.observePlatform(f.i.sites[0].name, `${node.name}-token`),
      ]),
    ),
  );
  const payload = join(f.root, 'successful-replay.private.json');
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
  const source = join(f.root, 'successful-replay.ts');
  const resumeModule = new URL('../../src/ce/initial-qualification-applied-cleanup.ts', import.meta.url).pathname;
  const originModule = new URL('../../src/ce/initial-qualification-cleanup-origin.ts', import.meta.url).pathname;
  const storeModule = new URL('../../../platform/src/ce/deployment-store.ts', import.meta.url).pathname;
  await writeFile(
    source,
    [
      'import {join} from "node:path";',
      `import {resumeInitialGcpAppliedCleanupRuntime} from ${JSON.stringify(resumeModule)};`,
      `import {readInitialGcpCleanupOrigin} from ${JSON.stringify(originModule)};`,
      `import {CeDeploymentStore} from ${JSON.stringify(storeModule)};`,
      'const p=await Bun.file(process.argv[2]).json();',
      'const owner={provider:"gcp",engine:"terraform",account:p.intent.project,region:p.intent.region,deploymentId:p.intent.deploymentName};',
      'const store=await CeDeploymentStore.open(p.root,owner);const commands=[];',
      'const execute=async invocation=>{commands.push(invocation.args);throw new Error("Unexpected provider execution");};',
      'const platform={storage:async()=>store,gcpObservations:async()=>({terraformEnvironment:async()=>p.environment,teardown:async(_site,token)=>p.platformResponses[token]})};',
      'const api={exec:async(_command,args)=>{const value=p.responses[JSON.stringify(args)];if(!value)throw new Error("Unbound source read");return value;}};',
      'const {createCeTerraformService}=await import(' +
        JSON.stringify(new URL('../../../terraform/src/service.ts', import.meta.url).pathname) +
        ');',
      'const manifest=await Bun.file(join(p.directory,"deployment.json")).json();',
      'const {configurationSha256,providerLockSha256,...deploymentFields}=manifest;',
      'const deployment={...deploymentFields,configuration:await Bun.file(join(p.directory,"main.tf.json")).text(),providerLock:await Bun.file(join(p.directory,".terraform.lock.hcl")).text()};',
      'const execution={execute,openSession:async recovery=>createCeTerraformService(async()=>platform,{execute,assertApplyReady:async()=>{await store.verify();},planSource:"gcp-resource-plan-v1",...(recovery?{captureCleanup:recovery}:{})}).open(store.owner,deployment,true)};',
      'const opened=await resumeInitialGcpAppliedCleanupRuntime({intent:p.intent,platform,review:p.review,approvedPlanHash:p.approvedPlanHash,reference:p.reference,executionDirectory:p.directory,api,execution,assertIndependentClosure:async()=>{if(await Bun.file("/proc/999999999/stat").exists())throw new Error("Original reader live");}});',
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

test('normal GCloud exports successful initial cleanup entry points', async () => {
  const plugin = await import('../../src/index');
  expect(Reflect.get(plugin, 'openInitialGcpAppliedCleanupRuntime')).toBe(openInitialGcpAppliedCleanupRuntime);
  expect(Reflect.get(plugin, 'resumeInitialGcpAppliedCleanupRuntime')).toBe(resumeInitialGcpAppliedCleanupRuntime);
});
