/** Dispatch tests only: synthetic server workflow; SDK/live acceptance stays separate. */
import { expect, test } from 'bun:test';
import * as typebox from '@sinclair/typebox';
import { fingerprint } from '../../src/ce/discovery';
import { InitialGcpCleanupFailure } from '../../src/ce/initial-qualification-workflow';
import { createGcpCeTools } from '../../src/tools/gcp-ce';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

async function fixture(failure?: Error) {
  const f = await initialQualificationPlanFixture();
  const calls: string[] = [];
  const workflow = async (input: { phase: string }) => {
    calls.push(input.phase);
    if (failure) throw failure;
    return { state: input.phase, executionSubmitted: input.phase !== 'cleanup-plan', publicationQualified: false };
  };
  const tools = Reflect.apply(createGcpCeTools, undefined, [
    { typebox },
    () => f.runtime.api,
    undefined,
    async () => ({ storage: async () => f.store }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    workflow,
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
  const invoke = async (name: string, params: Record<string, unknown>) => {
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw new Error('Registered source tool missing');
    return tool.execute('source-id', params as never, undefined, undefined, { cwd: f.root });
  };
  return { ...f, calls, request, invoke };
}
test('registered initial tools select reviewed apply, cleanup plan and cleanup apply through server workflow', async () => {
  const f = await fixture();
  for (const [tool, operation, approvedPlanHash, phase] of [
    ['gcp_ce_apply', 'deploy', fingerprint('example-reviewed-create'), 'apply'],
    ['gcp_ce_plan', 'teardown', undefined, 'cleanup-plan'],
    ['gcp_ce_teardown', 'teardown', fingerprint('example-reviewed-cleanup'), 'cleanup-apply'],
  ] as const) {
    const result = await f.invoke(tool, { ...f.request, operation, approvedPlanHash });
    expect(result.isError).toBeUndefined();
    expect(result.details.state).toBe(phase);
  }
  expect(f.calls).toEqual(['apply', 'cleanup-plan', 'cleanup-apply']);
});
test('initial execution refuses omitted engine, foreign scope and missing review before selecting the workflow', async () => {
  const f = await fixture();
  for (const changed of [
    { engine: undefined, approvedPlanHash: fingerprint('example-reviewed') },
    { project: 'example-foreign-project', approvedPlanHash: fingerprint('example-reviewed') },
    { approvedPlanHash: undefined },
  ]) {
    const result = await f.invoke('gcp_ce_apply', { ...f.request, ...changed });
    expect(result.isError).toBe(true);
    expect(result.details.mutationAttempted).toBe(false);
  }
  expect(f.calls).toHaveLength(0);
  expect(f.seen.apply).toBe(0);
});

test('missing initial deployment or cleanup approval reports an actionable refusal before service selection', async () => {
  const f = await fixture();
  for (const [tool, operation] of [
    ['gcp_ce_apply', 'deploy'],
    ['gcp_ce_apply', 'teardown'],
    ['gcp_ce_teardown', 'teardown'],
  ] as const) {
    for (const approvedPlanHash of [undefined, 'bad-approval-do-not-echo']) {
      const result = await f.invoke(tool, { ...f.request, operation, approvedPlanHash });
      expect(result.isError).toBe(true);
      expect(result.details.reason).toBe('initial_plan_approval_required');
      expect(result.details.required).toContain('approvedPlanHash from the exact reviewed initial plan');
      expect(result.details.engine).toBe('terraform');
      expect(result.details.cloudReadAttempted).toBe(false);
      expect(result.details.mutationAttempted).toBe(false);
      expect(JSON.stringify(result)).not.toContain('bad-approval-do-not-echo');
    }
  }
  expect(f.calls).toHaveLength(0);
  expect(f.seen.apply).toBe(0);
  expect(f.seen.cloud).toBe(0);
});

test('cleanup runtime failure exposes only fixed guidance and a private digest', async () => {
  const f = await initialQualificationPlanFixture();
  const original = new Error('synthetic private runtime detail');
  const record = await f.store.writeImmutableBytes('immutable-initial-cleanup-failure-example.json', Buffer.from('{}'));
  const runtime = await fixture(new InitialGcpCleanupFailure('cleanup-plan', original, record));
  const result = await runtime.invoke('gcp_ce_plan', { ...runtime.request, operation: 'teardown' });
  expect(result.details.reason).toBe('initial_cleanup_execution_unavailable');
  expect(result.details.phase).toBe('cleanup-plan');
  expect(result.details.engine).toBe('terraform');
  expect(result.details.mutationAttempted).toBe(false);
  expect(result.details.privateFailureSha256).toBe(record.binding.sha256);
  expect(JSON.stringify(result)).not.toContain(original.message);
  expect(JSON.stringify(result)).not.toContain(record.binding.path);
});
