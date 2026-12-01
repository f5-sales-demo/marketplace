/** Source dispatch tests use synthetic cloud effects; installed SDK and live gates remain independent. */
import { expect, test } from 'bun:test';
import * as typebox from '@sinclair/typebox';
import { fingerprint } from '../../src/ce/discovery';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { createGcpCeTools } from '../../src/tools/gcp-ce';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

async function fixture() {
  const f = await initialQualificationPlanFixture();
  let selected = 0;
  const planner = createInitialGcpQualificationPlanner({
    sources: async () => f.sources,
    runtime: async () => {
      selected++;
      return f.runtime as never;
    },
  });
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
    planner,
  ]) as ReturnType<typeof createGcpCeTools>;
  const request = {
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform' as const,
    operation: 'deploy' as const,
    qualification: 'initial-terraform-ha',
    intent: f.i,
  };
  const tool = (name: string) => {
    const t = tools.find((t) => t.name === name);
    if (!t) throw new Error('Missing source tool');
    return t;
  };
  return { ...f, request, tool, selected: () => selected };
}
test('registered plan schema declares the explicit initial qualification selector', async () => {
  const f = await fixture();
  expect(f.tool('gcp_ce_plan').parameters.properties.qualification).toBeDefined();
});
test('explicit initial plan dispatch produces its own21-resource immutable review and stores its source reference', async () => {
  const f = await fixture();
  const result = await f.tool('gcp_ce_plan').execute('id', f.request as never, undefined, undefined, { cwd: f.root });
  expect(result.isError).toBeUndefined();
  expect(result.details.qualification).toBe('initial-terraform-ha');
  expect(result.details.engine).toBe('terraform');
  const review = result.details.plan as { kind: string; planHash: string; scope: { inventory: { all: string[] } } };
  expect(review.kind).toBe('initial-gcp-terraform-ha-review');
  expect(review.scope.inventory.all).toHaveLength(21);
  expect(result.details.executionSubmitted).toBe(false);
  expect(result.details.publicationQualified).toBe(false);
  const ref = await f.store.read(`gcp-initial-review-source-${review.planHash.slice(7)}.json`);
  expect(ref).toMatchObject({ kind: 'ce-immutable-file' });
  expect(f.selected()).toBe(1);
  expect(f.seen.apply).toBe(0);
});
test('initial qualification never falls through to public apply or teardown before compiled cleanup admission', async () => {
  const f = await fixture();
  for (const [name, operation] of [
    ['gcp_ce_apply', 'deploy'],
    ['gcp_ce_plan', 'teardown'],
    ['gcp_ce_teardown', 'teardown'],
  ] as const) {
    const result = await f.tool(name).execute(
      'id',
      {
        ...f.request,
        operation,
        approvedPlanHash: name === 'gcp_ce_plan' ? undefined : fingerprint('unqualified'),
      } as never,
      undefined,
      undefined,
      { cwd: f.root },
    );
    expect(result.isError).toBe(true);
    expect(result.details.reason).toBe('terraform_setup_required');
    expect(result.details.mutationAttempted).toBe(false);
  }
  expect(f.selected()).toBe(0);
  expect(f.seen.apply).toBe(0);
  expect(f.seen.cloud).toBe(0);
});
test('initial planning still preserves native default and rejects wrong owning scope before backend selection', async () => {
  const f = await fixture();
  for (const changed of [
    { engine: undefined },
    { project: 'foreign-project' },
    { platformContext: 'foreign-context' },
  ]) {
    const result = await f
      .tool('gcp_ce_plan')
      .execute('id', { ...f.request, ...changed } as never, undefined, undefined, { cwd: f.root });
    expect(result.isError).toBe(true);
  }
  expect(f.selected()).toBe(0);
  expect(f.seen.apply).toBe(0);
});

test('default initial planner requests normal Platformv2 and Terraformv1 and reports missing installed capture capability', async () => {
  const f = await initialQualificationPlanFixture();
  const events: Array<{ channel: string; version: number }> = [];
  const platform = { storage: async () => f.store };
  const tools = createGcpCeTools(
    {
      typebox,
      events: {
        emit(channel: string, value: { version: number; resolve: (service: unknown) => void }) {
          events.push({ channel, version: value.version });
          if (channel === 'xcsh:ce-platform:v2:service') value.resolve(platform);
          else if (channel === 'xcsh:ce-terraform:v1:service')
            value.resolve({
              open: async () => {
                throw new Error('Unexpected session');
              },
            });
          else throw new Error('Unexpected source service channel');
        },
      },
    } as never,
    () => f.runtime.api,
  );
  const tool = tools.find((t) => t.name === 'gcp_ce_plan');
  if (!tool) throw new Error('Missing plan tool');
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
  expect(result.details.reason).toBe('terraform_setup_required');
  expect(result.details.engine).toBe('terraform');
  expect(result.details.required).toContain('xcsh plugin setup terraform');
  expect(events.map((e) => e.version)).toEqual([2, 1]);
  expect(f.seen.cloud).toBe(0);
  expect(f.seen.apply).toBe(0);
});

for (const toolName of ['gcp_ce_apply', 'gcp_ce_teardown'] as const) {
  for (const missing of ['intent', 'region', 'deploymentName', 'platformContext'] as const) {
    test(`initial cleanup ${toolName} reports missing original ${missing} before service or cloud selection`, async () => {
      const f = await fixture();
      const result = await f
        .tool(toolName)
        .execute('id', { ...f.request, operation: 'teardown', [missing]: undefined } as never, undefined, undefined, {
          cwd: f.root,
        });
      expect(result.isError).toBe(true);
      expect(result.details).toMatchObject({
        reason: 'initial_request_scope_required',
        engine: 'terraform',
        cloudReadAttempted: false,
        mutationAttempted: false,
      });
      expect(result.details.requiredFields).toEqual([missing]);
      expect(result.details.required).toContain(
        'Provide the retained original initial deployment intent and matching scope',
      );
      expect(f.selected()).toBe(0);
      expect(f.seen.cloud).toBe(0);
      expect(f.seen.apply).toBe(0);
    });
  }
}
