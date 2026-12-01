import { expect, test } from 'bun:test';
import * as typebox from '@sinclair/typebox';
import { InitialGcpPlanUnavailable } from '../../src/ce/initial-plan-diagnostics';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { createGcpCeTools } from '../../src/tools/gcp-ce';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

for (const stage of [
  'platform-sources',
  'terraform-runtime',
  'prerequisites',
  'policy',
  'discovery',
  'preflight',
  'funding',
  'byol',
] as const) {
  test(`initial planning reports original ${stage} failure with safe guidance and no submission`, async () => {
    const f = await initialQualificationPlanFixture();
    const original = new Error('private-diagnostic-canary');
    const planner = createInitialGcpQualificationPlanner({
      sources: async () => {
        if (stage === 'platform-sources') throw original;
        if (stage === 'terraform-runtime') return f.sources;
        return {
          ...f.sources,
          [stage === 'prerequisites' ? 'contract' : stage]: async () => {
            throw original;
          },
        };
      },
      runtime: async () => {
        if (stage === 'terraform-runtime') throw original;
        return f.runtime as never;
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
    let failure: unknown;
    try {
      await planner(request);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(InitialGcpPlanUnavailable);
    expect((failure as InitialGcpPlanUnavailable).stage).toBe(stage);
    expect((failure as Error).cause).toBe(original);
    expect(String(failure)).not.toContain('private-diagnostic-canary');
    expect(f.seen.apply).toBe(0);

    const tools = Reflect.apply(createGcpCeTools, undefined, [
      { typebox },
      () => f.runtime.api,
      async () => f.boundary,
      async () => ({ storage: async () => f.store }),
      async () => f.preflight,
      async () => f.policy,
      undefined,
      async () => f.funding,
      async () => f.runtime,
      async () => {
        throw failure;
      },
    ]) as ReturnType<typeof createGcpCeTools>;
    const tool = tools.find((value) => value.name === 'gcp_ce_plan');
    if (!tool) throw new Error('Missing registered initial plan');
    const result = await tool.execute(
      'id',
      { ...request, operation: 'deploy', qualification: 'initial-terraform-ha' },
      undefined,
      undefined,
      { cwd: f.root },
    );
    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({
      reason: 'initial_plan_prerequisite_unavailable',
      stage,
      engine: 'terraform',
      executionSubmitted: false,
      mutationAttempted: false,
    });
    expect(result.details.required).toBeArray();
    expect(JSON.stringify(result)).not.toContain('private-diagnostic-canary');
    expect(f.seen.apply).toBe(0);
  });
}

test('initial review closure failure retains both original failures without publishing apparent success', async () => {
  const f = await initialQualificationPlanFixture();
  const original = new Error('private-plan-failure-canary'),
    closure = new Error('private-closure-failure-canary');
  f.runtime.session.plan = async () => {
    throw original;
  };
  Object.assign(f.runtime.session, {
    closeGoogleAdc: async () => {
      throw closure;
    },
  });
  const planner = createInitialGcpQualificationPlanner({
    sources: async () => f.sources,
    runtime: async () => f.runtime as never,
  });
  let failure: unknown;
  try {
    await planner({
      project: f.i.project,
      region: f.i.region,
      deploymentName: f.i.deploymentName,
      platformContext: f.i.platformContext,
      engine: 'terraform',
      intent: f.i,
    });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(InitialGcpPlanUnavailable);
  expect((failure as InitialGcpPlanUnavailable).stage).toBe('session-final-check');
  const cause = (failure as Error).cause as AggregateError;
  expect(cause).toBeInstanceOf(AggregateError);
  expect((cause.errors[0] as Error).cause).toBe(original);
  expect(cause.errors[1]).toBe(closure);
  expect(String(failure)).not.toContain('canary');
  expect(f.seen.apply).toBe(0);
});

test('an unknown diagnostic stage cannot escape tool refusal or expose private fields', async () => {
  const f = await initialQualificationPlanFixture();
  const failure = new InitialGcpPlanUnavailable('terraform-runtime', new Error('private-stage-canary'));
  Object.assign(failure, { stage: 'private-stage-canary' });
  const tools = Reflect.apply(createGcpCeTools, undefined, [
    { typebox },
    () => f.runtime.api,
    async () => f.boundary,
    async () => ({ storage: async () => f.store }),
    async () => f.preflight,
    async () => f.policy,
    undefined,
    async () => f.funding,
    async () => f.runtime,
    async () => {
      throw failure;
    },
  ]) as ReturnType<typeof createGcpCeTools>;
  const tool = tools.find((value) => value.name === 'gcp_ce_plan');
  if (!tool) throw new Error('Missing initial plan');
  const result = await tool.execute(
    'id',
    {
      project: f.i.project,
      region: f.i.region,
      deploymentName: f.i.deploymentName,
      platformContext: f.i.platformContext,
      engine: 'terraform',
      operation: 'deploy',
      qualification: 'initial-terraform-ha',
      intent: f.i,
    },
    undefined,
    undefined,
    { cwd: f.root },
  );
  expect(result.isError).toBe(true);
  expect(result.details.reason).toBe('validation_or_read_failed');
  expect(JSON.stringify(result)).not.toContain('private-stage-canary');
  expect(f.seen.apply).toBe(0);
});
