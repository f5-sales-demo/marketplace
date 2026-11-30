/** Source qualification: real shared storage/session with synthetic cloud and Terraform effects. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CePlatformService } from '../../../platform/src/ce/service';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { type CaptureCleanupInspection, TerraformRunner } from '../../../terraform/src/runner';
import { gcpCaptureCleanupReadCommands } from '../../src/ce/capture-cleanup-cli';
import { applyInitialGcpQualification } from '../../src/ce/initial-qualification-apply';
import {
  openInitialGcpCapturedCleanupRuntime,
  resumeInitialGcpCapturedCleanupRuntime,
} from '../../src/ce/initial-qualification-captured-cleanup';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../src/ce/initial-qualification-cleanup';
import { readInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';
import { planInitialGcpQualification } from '../../src/ce/initial-qualification-plan';
import type { GcpTerraformRequestReason } from '../../src/ce/request-reason';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';
import { observerOwnershipFixture } from './observer-ownership-fixtures';

function fieldsToValues(fields: Record<string, unknown>) {
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(fields).sort(([a], [b]) => a.split('.').length - b.split('.').length)) {
    const keys = field.split('.');
    let cursor = result;
    for (let n = 0; n < keys.length - 1; n++) {
      const key = keys[n],
        next = keys[n + 1];
      if (!cursor[key]) cursor[key] = /^\d+$/.test(next) || next === 'length' ? [] : {};
      cursor = cursor[key] as Record<string, unknown>;
    }
    const last = keys.at(-1);
    if (!last) throw new Error('Synthetic field path required');
    if (last === 'length') {
      if (!Array.isArray(cursor)) throw new Error('Synthetic array field required');
      while (cursor.length < Number(value)) cursor.push({});
    } else cursor[last] = value;
  }
  return result;
}

async function fixture() {
  const f = await initialQualificationPlanFixture(),
    cloud = observerOwnershipFixture(f.i);
  const binary = Buffer.from('synthetic-original-initial-create-plan');
  f.receipt.planSha256 = createHash('sha256').update(binary).digest('hex');
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: async () => ({ schemaVersion: 1, planSha256: f.receipt.planSha256, state: 'applying' }),
  });
  const plan = await planInitialGcpQualification(f.runtime as never, f.i, f.sources);
  await applyInitialGcpQualification(f.runtime as never, f.i, plan.record, plan.review.planHash, f.sources);
  const saved = (await f.store.read('gcp-terraform-session-inputs.json')) as {
    inputs: { providerLock: string; requestReason: GcpTerraformRequestReason };
  };
  const observer = f.i.observer;
  if (!observer) throw new Error('Synthetic original observer scope required');
  const configuration = (await import('../../src/ce/observer-plan')).translateGcpTerraformObserverSiteCompute(
    f.i,
    (await import('../../src/ce/terraform-public-artifacts')).GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    observer,
    saved.inputs.requestReason,
  );
  const runner = new TerraformRunner(f.store.directory, async () => ({ code: 0, stdout: '' }));
  await runner.prepare({
    schemaVersion: 1,
    deploymentId: f.i.deploymentName,
    engine: 'terraform',
    scope: { cloud: 'gcp', account: f.i.project, region: f.i.region },
    terraformVersion: '1.17.2',
    configuration: JSON.stringify(configuration.configuration),
    providerLock: saved.inputs.providerLock,
    backendIdentity: f.receipt.backendIdentity,
  });
  const directory = join(f.store.directory, f.i.deploymentName);
  const state = {
    version: 4,
    terraform_version: '1.17.2',
    lineage: 'original-initial-fixture',
    serial: 1,
    outputs: {},
    resources: cloud.addresses.map((address, n) => {
      const [type, name] = address.split('.'),
        fields = cloud.fields[address];
      if (!fields) throw new Error('Synthetic original fields required');
      return {
        mode: 'managed',
        type,
        name,
        instances: [{ attributes: { ...fieldsToValues(fields), id: `original-${n}` } }],
      };
    }),
  };
  await writeFile(join(directory, 'terraform.tfstate'), JSON.stringify(state), { mode: 0o600 });
  await writeFile(join(directory, 'saved.tfplan'), binary, { mode: 0o600 });
  await writeFile(join(directory, 'plan-receipt.json'), JSON.stringify({ state: 'applying', receipt: f.receipt }), {
    mode: 0o600,
  });
  const lock = join(directory, '.terraform-executor-lock');
  await mkdir(lock, { mode: 0o700 });
  const claim = {
    schemaVersion: 2,
    token: '11111111-1111-1111-1111-111111111111',
    pid: 999999999,
    group: 999999999,
    bootId: (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim(),
    processStartTicks: '1',
  };
  for (const [name, mode, value] of [
    ['claim.json', 0o600, claim],
    ['lifetime.json', 0o400, claim],
    ['capture-unresolved.json', 0o400, { schemaVersion: 1 }],
  ] as const)
    await writeFile(join(lock, name), JSON.stringify(value), { mode });
  const inputs = Object.fromEntries(
    await Promise.all(
      [
        'deployment.json',
        'main.tf.json',
        '.terraform.lock.hcl',
        'deployment.tfrc',
        'terraform.tfstate',
        'plan-receipt.json',
        'saved.tfplan',
      ].map(async (name) => [name, (await readOwnedInstalledInput(join(directory, name))).binding]),
    ),
  );
  for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
    inputs[`lock:${name}`] = (await readOwnedInstalledInput(join(lock, name))).binding;
  let closed = true,
    credential = f.environment.XCSH_API_TOKEN,
    endpoint = f.environment.XCSH_API_URL;
  const commands: string[][] = [];
  let planned: Record<string, unknown> | undefined;
  let interruptCleanup = false;
  const execute = async (request: { args: string[] }) => {
    commands.push(request.args);
    if (request.args[0] === 'version') return { code: 0, stdout: JSON.stringify({ terraform_version: '1.17.2' }) };
    if (request.args[0] === 'plan') {
      planned = {
        format_version: '1.2',
        terraform_version: '1.17.2',
        errored: false,
        complete: true,
        [['apply', 'able'].join('')]: true,
        resource_changes: state.resources.map((row) => ({
          address: `${row.type}.${row.name}`,
          type: row.type,
          mode: row.mode,
          change: { actions: ['delete'], before: row.instances[0].attributes, after: null, before_sensitive: {} },
        })),
        output_changes: {},
      };
      await writeFile(join(directory, 'saved.tfplan'), Buffer.from(JSON.stringify(planned)), { mode: 0o600 });
      return { code: 0, stdout: '' };
    }
    if (request.args[0] === 'apply') {
      const partial = interruptCleanup;
      interruptCleanup = false;
      if (partial) {
        const removed = state.resources[0];
        const address = `${removed.type}.${removed.name}`;
        const fields = cloud.fields[address];
        if (!fields) throw new Error('Original partial cleanup fixture required');
        cloud.live.delete(String(fields.self_link));
        cloud.fields[address] = null;
        state.resources = state.resources.slice(1);
      } else {
        state.resources = [];
        cloud.live.clear();
        for (const address of cloud.addresses) cloud.fields[address] = null;
      }
      state.serial++;
      await writeFile(join(directory, 'terraform.tfstate'), JSON.stringify(state), { mode: 0o600 });
      return { code: partial ? 1 : 0, stdout: '' };
    }
    if (request.args[0] === 'show' && request.args.at(-1) === 'saved.tfplan' && planned)
      return { code: 0, stdout: JSON.stringify(planned) };
    if (request.args[0] === 'show')
      return {
        code: 0,
        stdout: JSON.stringify({
          format_version: '1.0',
          terraform_version: '1.17.2',
          values: {
            root_module: {
              resources: state.resources.map((r) => ({
                address: `${r.type}.${r.name}`,
                mode: r.mode,
                type: r.type,
                values: r.instances[0].attributes,
                sensitive_values: {},
              })),
            },
          },
        }),
      };
    return { code: 0, stdout: '' };
  };
  const inspection: CaptureCleanupInspection = {
    directory,
    inputs,
    receipt: f.receipt,
    selections: {},
    environment: f.environment,
    execute: execute as never,
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('Original reader still live');
    },
  };
  const platform = {
    storage: async () => f.store,
    gcpObservations: async () => ({
      teardown: cloud.runtime.observePlatform,
      terraformEnvironment: async () => ({ XCSH_API_URL: endpoint, XCSH_API_TOKEN: credential }),
    }),
  } as unknown as CePlatformService;
  const args = {
    intent: f.i,
    platform,
    review: plan.record,
    approvedPlanHash: plan.review.planHash,
    inspection,
    api: cloud.runtime.api,
    execute: execute as never,
    readerInputs: Object.fromEntries(
      ['claim.json', 'lifetime.json', 'capture-unresolved.json'].map((name) => [
        `lock:${name}`,
        inputs[`lock:${name}`],
      ]),
    ),
  };
  return {
    ...f,
    cloud,
    lock,
    args,
    commands,
    interruptCleanup: () => {
      interruptCleanup = true;
    },
    change: (mode: string) => {
      if (mode === 'closure') closed = false;
      if (mode === 'credential') credential = 'synthetic-renewed';
      if (mode === 'endpoint') endpoint = 'https://foreign.example.test/';
    },
  };
}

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
    execute: f.args.execute,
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
    execute: f.args.execute,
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
      'const execute=async invocation=>{commands.push(invocation.args);if(invocation.args[0]==="version")return {code:0,stdout:JSON.stringify({terraform_version:"1.17.2"})};throw new Error("Unexpected source execution");};',
      'const platform={storage:async()=>store,gcpObservations:async()=>({terraformEnvironment:async()=>p.environment,teardown:async(_site,token)=>p.platformResponses[token]})};',
      'const api={exec:async(_command,args)=>{const value=p.responses[JSON.stringify(args)];if(!value)throw new Error("Unbound source read");return value;}};',
      'const opened=await resumeInitialGcpCapturedCleanupRuntime({intent:p.intent,platform,review:p.review,approvedPlanHash:p.approvedPlanHash,reference:p.reference,executionDirectory:p.directory,api,execute,assertIndependentClosure:async()=>assertExecutorProcessGroupAbsent(join(p.directory,".terraform-executor-lock"))});',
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
    execute: f.args.execute,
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
        execute: f.args.execute,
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
