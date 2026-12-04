import { expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import type { CePlatformService } from '../../../platform/src/ce/service';
import type { PluginInterface } from '../../src/aws/types';
import { type AwsCeToolContext, saveAwsPlan } from '../../src/ce/artifacts';
import { captureAwsRevalidationRejection } from '../../src/ce/observation-rejection';
import { assertAwsTerraformDeploymentActive } from '../../src/ce/terraform-lifecycle';
import { collectAwsTerraformPreflightAbsence } from '../../src/ce/terraform-preflight-absence';
import { prepareAwsPreflightTeardown, runAwsPreflightTeardown } from '../../src/ce/terraform-preflight-teardown';
import { prepareAwsTerraformTeardown } from '../../src/ce/terraform-teardown-plan';
import { createAwsCeTeardownTool } from '../../src/tools/aws-ce-teardown';
import { fixture as original } from './observation-rejection.test';

async function fixture() {
  const f = await original('terraform');
  f.api.ssmVersion = 13;
  const rejected = await f.execute();
  expect(rejected.isError).toBe(true);
  const rejection = (await readdir(f.storage.directory)).find((name) => name.startsWith('observation-rejection-'));
  if (!rejection) throw Error('Original public preflight capture unavailable');
  let mode = 'absent',
    observations = 0;
  const calls: string[][] = [];
  const api = {
    exec: async (_command: string, args: string[]) => {
      calls.push(args);
      if (mode === 'service-failure') return { exitCode: 1, stdout: '', stderr: 'AccessDenied' };
      let value: unknown;
      if (args[0] === 'sts')
        value = {
          Account: mode === 'foreign-account' ? '000000000000' : f.plan.accountId,
          Arn: `arn:aws:iam::${f.plan.accountId}:role/example-role`,
        };
      else if (args[0] === 'ec2')
        value =
          mode === 'missing'
            ? {}
            : {
                Tags:
                  mode === 'present'
                    ? [{ Key: 'xcsh-deployment-id', Value: f.plan.deploymentName, ResourceId: 'eni-12345678' }]
                    : [],
                ...(mode === 'loop' ? { NextToken: 'same-token' } : {}),
                ...(mode === 'unsupported-token' ? { NextMarker: 'unsupported' } : {}),
              };
      else
        value = {
          ResourceTagMappingList:
            mode === 'foreign-resource'
              ? [
                  {
                    ResourceARN: `arn:aws:ec2:${f.plan.region}:000000000000:network-interface/eni-12345678`,
                    Tags: [],
                  },
                ]
              : [],
          PaginationToken: '',
        };
      return { exitCode: 0, stdout: JSON.stringify(value), stderr: '' };
    },
  };
  const runtime = {
    engine: 'terraform' as const,
    contract: { fingerprint: 'site' },
    unregisteredAbsence: async () => {
      observations++;
      return {
        status: mode === 'platform-unavailable' ? ('unknown' as const) : ('absent' as const),
        owner: mode === 'foreign-owner' ? { ...f.storage.owner, account: '000000000000' } : f.storage.owner,
        siteContractFingerprint: mode === 'foreign-contract' ? 'foreign' : 'site',
        ingressContractFingerprint: 'ingress',
        startedAt: mode === 'stale' ? '2000-01-01T00:00:00.000Z' : new Date().toISOString(),
        observedAt: mode === 'future' ? '2100-01-01T00:00:00.000Z' : new Date().toISOString(),
        sources: mode === 'partial' ? [] : ['sites', 'physical-sites', 'interfaces', 'tokens', 'listeners', 'origins'],
      };
    },
  };
  const contract = { fingerprint: 'ingress' };
  const prepare = () =>
    prepareAwsTerraformTeardown(f.plan, runtime as never, contract as never, f.storage, undefined, undefined, api);
  const authorize = async (plan: Awaited<ReturnType<typeof prepare>>) =>
    f.storage.write(`${plan.planId}-authorization.json`, {
      schemaVersion: 1,
      engine: 'terraform',
      sourcePlanSha256: f.plan.planSha256,
      teardownPlanSha256: plan.planSha256,
      mutations: true,
    });
  const run = async (plan: Awaited<ReturnType<typeof prepare>>, authorized = plan.planSha256) =>
    runAwsPreflightTeardown(f.plan, plan as never, authorized, runtime as never, contract as never, f.storage, api);
  return {
    ...f,
    rejection,
    api,
    runtime,
    contract,
    calls,
    prepare,
    authorize,
    run,
    setMode: (value: string) => {
      mode = value;
    },
    observations: () => observations,
  };
}

test('actual rejected public apply prepares and resumes a distinct teardown without creating a workspace or state', async () => {
  const f = await fixture();
  const plan = await f.prepare();
  expect(plan.kind).toBe('aws-ce-terraform-preflight-teardown');
  expect(plan.retirement).toEqual([]);
  expect(plan.drain.sites).toEqual([]);
  await f.authorize(plan);
  const receipt = await f.run(plan);
  expect(receipt.status).toBe('preflight-rejection-cleanup-verified');
  expect(receipt.terraformState).toBe('not-applicable');
  expect(receipt.finalTerraformPlan).toBe('not-applicable');
  expect(receipt.supportingInfrastructure).toBe('unverified');
  await expect(assertAwsTerraformDeploymentActive(f.storage)).rejects.toThrow('retirement');
  const count = f.observations();
  expect(await f.prepare()).toEqual(plan);
  expect((await f.run(plan)).status).toBe(receipt.status);
  expect(f.observations()).toBe(count + 3);
  expect(f.terraformOpens()).toBe(0);
  expect(
    (await readdir(f.storage.directory)).some((name) => /^(terraform|\.aws-terraform-lifecycle-lock)/.test(name)),
  ).toBe(false);
  expect(f.calls.every((args) => ['get-caller-identity', 'describe-tags', 'get-resources'].includes(args[1]))).toBe(
    true,
  );
});

for (const mode of [
  'foreign-account',
  'service-failure',
  'missing',
  'loop',
  'unsupported-token',
  'foreign-resource',
  'platform-unavailable',
  'foreign-owner',
  'foreign-contract',
  'stale',
  'future',
  'partial',
  'present',
])
  test(`preflight teardown rejects ${mode} evidence at prepare and apply`, async () => {
    const f = await fixture(),
      plan = await f.prepare();
    await f.authorize(plan);
    f.setMode(mode);
    await expect(f.prepare()).rejects.toThrow();
    await expect(f.run(plan)).rejects.toThrow();
    expect(await readdir(f.storage.directory)).not.toContain('aws-terraform-lifecycle-retirement.json');
    expect(f.terraformOpens()).toBe(0);
  });

test('unavailable and malformed cloud evidence remains unknown; observed owner resources remain pending', async () => {
  const f = await fixture();
  for (const mode of [
    'foreign-account',
    'service-failure',
    'missing',
    'loop',
    'unsupported-token',
    'foreign-resource',
  ]) {
    f.setMode(mode);
    expect((await collectAwsTerraformPreflightAbsence(f.plan, f.api)).status).toBe('unknown');
  }
  f.setMode('present');
  expect((await collectAwsTerraformPreflightAbsence(f.plan, f.api)).status).toBe('pending');
});

for (const name of [
  'terraform-authorization.json',
  'terraform-workflow.json',
  'terraform.tfstate',
  'terraform-admission.json',
  'unexplained.json',
])
  test(`preflight teardown refuses ${name} without fabricating lifecycle journals`, async () => {
    const f = await fixture();
    await f.storage.write(name, {});
    await expect(
      prepareAwsPreflightTeardown(f.plan, f.runtime as never, f.contract as never, f.storage, f.api),
    ).rejects.toThrow('blocks preflight');
    expect(f.observations()).toBe(0);
  });

test('foreign, altered, missing and non-rejected captures cannot authorize preflight cleanup', async () => {
  for (const mode of ['owner', 'digest', 'baseline', 'missing', 'unchanged']) {
    const f = await fixture();
    const capture = (await f.storage.read(f.rejection)) as Record<string, unknown>;
    if (mode === 'owner') capture.owner = { ...f.storage.owner, account: '000000000000' };
    if (mode === 'digest') capture.currentObservationSha256 = 'a'.repeat(64);
    if (mode === 'baseline') capture.baseline = {};
    if (mode === 'missing') await f.storage.remove(f.rejection);
    else if (mode === 'unchanged') {
      await f.storage.remove(f.rejection);
      await captureAwsRevalidationRejection(
        f.plan,
        f.baseline,
        f.baseline,
        f.plan.observationFingerprint,
        [],
        'terraform-preflight',
        f.storage,
      );
    } else await f.storage.write(f.rejection, capture);
    await expect(
      prepareAwsPreflightTeardown(f.plan, f.runtime as never, f.contract as never, f.storage, f.api),
    ).rejects.toThrow();
    expect(f.observations()).toBe(0);
  }
});

test('changed rejection after prepare, forged teardown and missing approval cannot retire the plan', async () => {
  const f = await fixture(),
    plan = await f.prepare();
  await expect(f.run(plan)).rejects.toThrow();
  await f.authorize(plan);
  await expect(f.run(plan, 'a'.repeat(64))).rejects.toThrow('authorization');
  await expect(f.run({ ...plan, terraformWorkspace: 'invented' } as never)).rejects.toThrow();
  const capture = (await f.storage.read(f.rejection)) as Record<string, unknown>;
  capture.capturedAt = new Date(Date.now() - 1000).toISOString();
  await f.storage.write(f.rejection, capture);
  await expect(f.run(plan)).rejects.toThrow();
  expect(await readdir(f.storage.directory)).not.toContain('aws-terraform-lifecycle-retirement.json');
});

test('active lifecycle locks and interrupted collection leave no cleanup success or orphan lock', async () => {
  const f = await fixture();
  const release = await acquireProcessLock(`${f.storage.directory}/.aws-terraform-lifecycle-lock`);
  try {
    await expect(f.prepare()).rejects.toThrow('live process');
  } finally {
    await release();
  }
  const controller = new AbortController();
  const runtime = {
    ...f.runtime,
    unregisteredAbsence: async () => {
      controller.abort();
      return f.runtime.unregisteredAbsence();
    },
  };
  await expect(
    prepareAwsPreflightTeardown(f.plan, runtime as never, f.contract as never, f.storage, f.api, controller.signal),
  ).rejects.toThrow();
  expect(await readdir(f.storage.directory)).not.toContain('.aws-terraform-lifecycle-lock');
  expect(await readdir(f.storage.directory)).not.toContain('aws-terraform-preflight-teardown-receipt.json');
});

test('public teardown prepare and apply execute the rejected-preflight contract with zero Terraform service opens', async () => {
  const f = await fixture();
  const artifacts: string[] = [];
  const ctx: AwsCeToolContext = {
    cwd: '/tmp',
    hasUI: false,
    ui: { confirm: async () => false },
    sessionManager: {
      getSessionId: () => 'preflight-teardown',
      getArtifactsDir: () => null,
      getArtifactPath: async () => null,
      saveArtifact: async (value: string) => {
        artifacts.push(value);
        return String(artifacts.length);
      },
    },
  };
  await saveAwsPlan(ctx.sessionManager, f.plan, f.baseline);
  let terraformServices = 0;
  const tool = createAwsCeTeardownTool(
    {
      typebox: {
        Type: {
          Object: (v: unknown) => v,
          String: () => ({}),
          Optional: (v: unknown) => v,
          Union: (v: unknown) => v,
          Literal: (v: unknown) => v,
        },
      },
    } as never as PluginInterface,
    () => f.api,
    {
      platform: async () =>
        ({ storage: async () => f.storage, runtime: async () => f.runtime }) as never as CePlatformService,
      contract: async () => f.contract as never,
      terraform: async () => {
        terraformServices++;
        throw Error('Terraform service must not open');
      },
      prepare: prepareAwsTerraformTeardown,
      run: async () => {
        throw Error('Provisioned teardown must not run');
      },
      prepareNative: async () => {
        throw Error('Native teardown must not run');
      },
      runNative: async () => {
        throw Error('Native teardown must not run');
      },
      applyNative: async () => {
        throw Error('Native apply must not run');
      },
    },
  );
  const prepared = await tool.execute(
    'prepare',
    { operation: 'prepare', basePlanId: f.plan.planId, basePlanSha256: f.plan.planSha256 },
    undefined,
    undefined,
    ctx,
  );
  expect(prepared).not.toHaveProperty('isError', true);
  const details = prepared.details as { planId: string; planSha256: string };
  const result = await tool.execute(
    'apply',
    {
      operation: 'apply',
      basePlanId: f.plan.planId,
      basePlanSha256: f.plan.planSha256,
      teardownPlanId: details.planId,
      teardownPlanSha256: details.planSha256,
    },
    undefined,
    undefined,
    ctx,
  );
  expect(result).not.toHaveProperty('isError', true);
  expect(result.details).toHaveProperty('status', 'preflight-rejection-cleanup-verified');
  expect(terraformServices).toBe(0);
});
