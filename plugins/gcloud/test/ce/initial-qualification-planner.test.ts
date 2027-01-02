/** Source tests use real Platform storage and synthetic backend facts; live SDK qualification remains separate. */
import { expect, test } from 'bun:test';
import { fingerprint } from '../../src/ce/discovery';
import { InitialGcpPlanUnavailable } from '../../src/ce/initial-plan-diagnostics';
import { createInitialGcpQualificationPlanner } from '../../src/ce/initial-qualification-planner';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

async function fixture() {
  const f = await initialQualificationPlanFixture();
  const request = {
    project: f.i.project,
    region: f.i.region,
    deploymentName: f.i.deploymentName,
    platformContext: f.i.platformContext,
    engine: 'terraform' as const,
    intent: structuredClone(f.i),
  };
  let opened = 0,
    selected = 0;
  const plan = createInitialGcpQualificationPlanner({
    runtime: async () => {
      opened++;
      return f.runtime as never;
    },
    sources: async () => {
      selected++;
      return f.sources;
    },
  });
  return { ...f, request, plan, opened: () => opened, selected: () => selected };
}
test('initial service planner preserves the separate immutable21-resource review without submission', async () => {
  const f = await fixture();
  const result = await f.plan(f.request);
  expect(result.review.kind).toBe('initial-gcp-terraform-ha-review');
  expect(result.review.scope.inventory.all).toHaveLength(21);
  expect(result.review.savedPlan.changes).toHaveLength(21);
  expect(result.review.intentFingerprint).toBe(fingerprint(f.i));
  expect(result.review.executionAuthorized).toBe(false);
  expect(result.review.publicationQualified).toBe(false);
  expect(await f.store.readImmutableBytes(result.record)).toEqual(Buffer.from(JSON.stringify(result.review)));
  expect(f.opened()).toBe(1);
  expect(f.selected()).toBe(1);
  expect(f.seen.apply).toBe(0);
});
test('initial qualification refuses native default and wrong engine before selecting server capabilities', async () => {
  const f = await fixture();
  await expect(f.plan({ ...f.request, engine: undefined })).rejects.toThrow();
  await expect(f.plan({ ...f.request, engine: 'native' })).rejects.toThrow();
  expect(f.opened()).toBe(0);
  expect(f.selected()).toBe(0);
  expect(f.seen.cloud).toBe(0);
});
test('initial planner refuses foreign project, region, deployment and selected Platform context', async () => {
  const f = await fixture();
  for (const fields of [
    { project: 'foreign-project' },
    { region: 'us-central1' },
    { deploymentName: 'foreign-deployment' },
    { platformContext: 'foreign-context' },
  ])
    await expect(f.plan({ ...f.request, ...fields })).rejects.toThrow();
  expect(f.opened()).toBe(0);
  expect(f.selected()).toBe(0);
});
test('initial planner refuses a different topology before any source capability opens', async () => {
  const f = await fixture();
  const changed = structuredClone(f.request);
  changed.intent.sites[0].nodes.pop();
  await expect(f.plan(changed)).rejects.toThrow();
  expect(f.opened()).toBe(0);
  expect(f.selected()).toBe(0);
});
test('initial planning snapshots original caller inputs across asynchronous server selection', async () => {
  const f = await fixture();
  const plan = createInitialGcpQualificationPlanner({
    sources: async () => {
      f.request.intent.engine = 'native';
      return f.sources;
    },
    runtime: async (intent) => {
      expect(intent.engine).toBe('terraform');
      return f.runtime as never;
    },
  });
  const result = await plan(f.request);
  expect(result.review.intentFingerprint).toBe(fingerprint(f.i));
  expect(f.request.intent.engine).toBe('native');
  expect(f.seen.apply).toBe(0);
});
test('initial planning retains a server capability failure without choosing a different engine', async () => {
  const f = await fixture();
  let opened = 0;
  const plan = createInitialGcpQualificationPlanner({
    sources: async () => {
      throw new Error('Installed original Terraform capability unavailable');
    },
    runtime: async () => {
      opened++;
      return f.runtime as never;
    },
  });
  let failure: unknown;
  try {
    await plan(f.request);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(InitialGcpPlanUnavailable);
  expect((failure as InitialGcpPlanUnavailable).stage).toBe('platform-sources');
  expect((failure as Error).cause).toBeInstanceOf(Error);
  expect(String((failure as Error).cause)).toContain('Installed original Terraform capability unavailable');
  expect(String(failure)).not.toContain('Installed original Terraform capability unavailable');
  expect(opened).toBe(0);
  expect(f.seen.cloud).toBe(0);
  expect(f.seen.apply).toBe(0);
});
test('consumed original initial authority refuses new planning without another provider operation', async () => {
  const f = await fixture();
  await f.store.writeImmutableBytes(
    'immutable-gcp-initial-authorization.json',
    Buffer.from(JSON.stringify({ original: 'already-consumed' })),
  );
  await expect(f.plan(f.request)).rejects.toThrow();
  expect(f.seen.plan).toBe(0);
  expect(f.seen.cloud).toBe(0);
  expect(f.seen.apply).toBe(0);
});

test('cancellation after the server runtime opens still closes its original session once', async () => {
  const f = await fixture(),
    controller = new AbortController();
  let closed = 0;
  Object.assign(f.runtime.session, {
    closeGoogleAdc: async () => {
      closed++;
    },
  });
  const plan = createInitialGcpQualificationPlanner({
    sources: async () => f.sources,
    runtime: async () => {
      controller.abort(new Error('Original cancellation'));
      return f.runtime as never;
    },
  });
  await expect(plan(f.request, controller.signal)).rejects.toThrow('Original cancellation');
  expect(closed).toBe(1);
  expect(f.seen.plan).toBe(0);
  expect(f.seen.apply).toBe(0);
});
test('a failed original runtime closure cannot report apparent initial review success', async () => {
  const f = await fixture();
  let closed = 0;
  Object.assign(f.runtime.session, {
    closeGoogleAdc: async () => {
      closed++;
      throw new Error('Original source closure failed');
    },
  });
  let failure: unknown;
  try {
    await f.plan(f.request);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(InitialGcpPlanUnavailable);
  expect((failure as InitialGcpPlanUnavailable).stage).toBe('session-final-check');
  expect(String((failure as Error).cause)).toContain('Original source closure failed');
  expect(String(failure)).not.toContain('Original source closure failed');
  expect(closed).toBe(1);
  expect(f.seen.apply).toBe(0);
});
