import { expect, test } from 'bun:test';
import * as typebox from '@sinclair/typebox';
import type { GcpCeIntent } from '../../src/ce/types';
import type { PluginInterface } from '../../src/gcloud/types';
import { createGcpCeTools } from '../../src/tools/gcp-ce';

function fixture() {
  let adapters = 0,
    commands = 0;
  const tools = createGcpCeTools({ typebox } as unknown as PluginInterface, () => {
    adapters++;
    return {
      exec: async () => {
        commands++;
        throw new Error('No provider access allowed');
      },
    };
  });
  const plan = tools.find((tool) => tool.name === 'gcp_ce_plan');
  if (!plan) throw new Error('Missing CE plan tool');
  return { plan, observed: () => ({ adapters, commands }) };
}
const scope = { project: 'example-project', region: 'us-central1', platformContext: 'example' };

for (const engine of ['native', 'terraform'] as const) {
  test(`missing readiness intent reports required fields and preserves ${engine} before creating an adapter`, async () => {
    const f = fixture();
    const result = await f.plan.execute(
      'fixture',
      { ...scope, ...(engine === 'terraform' ? { engine } : {}) },
      undefined,
      null,
      { cwd: '/tmp' },
    );
    expect(result.details).toMatchObject({
      reason: 'gcp_ce_intent_required',
      engine,
      cloudReadAttempted: false,
      mutationAttempted: false,
    });
    expect(result.details.requiredFields).toEqual(
      expect.arrayContaining([
        'intent.schemaVersion',
        'intent.project',
        'intent.region',
        'intent.engine',
        'intent.sites',
        'intent.image',
        'intent.egress',
        'intent.ingress',
        'intent.routing',
      ]),
    );
    expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
  });
}
test('partial structured intent identifies nested missing fields without retaining caller values or unknown keys', async () => {
  const f = fixture();
  const marker = 'private-fixture-marker';
  const intent = {
    schemaVersion: 1,
    engine: 'native',
    project: scope.project,
    region: scope.region,
    image: {},
    sites: [{ name: marker, nodes: [{ name: marker, interfaces: [{}] }] }],
    [marker]: marker,
  } as unknown as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, intent }, undefined, null, { cwd: '/tmp' });
  expect(result.details.reason).toBe('gcp_ce_intent_incomplete');
  expect(result.details.requiredFields).toEqual(
    expect.arrayContaining([
      'intent.deploymentName',
      'intent.image.id',
      'intent.image.licenses',
      'intent.sites[0].nodes[0].zone',
      'intent.sites[0].nodes[0].interfaces[0].network',
    ]),
  );
  expect(JSON.stringify(result)).not.toContain(marker);
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('version2 still requires its observer while optional access/version fields are not invented', async () => {
  const f = fixture();
  const intent = { schemaVersion: 2, engine: 'terraform', project: scope.project, region: scope.region } as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, engine: 'terraform', intent }, undefined, null, {
    cwd: '/tmp',
  });
  expect(result.details.requiredFields).toContain('intent.observer');
  expect(result.details.requiredFields).not.toContain('intent.initialAccess');
  expect(result.details.requiredFields).not.toContain('intent.initialVersions');
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('zero and false remain supplied values rather than being reported as missing', async () => {
  const f = fixture();
  const intent = {
    schemaVersion: 1,
    engine: 'native',
    project: scope.project,
    region: scope.region,
    diskGiB: 0,
    ipForwarding: false,
  } as unknown as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, intent }, undefined, null, { cwd: '/tmp' });
  expect(result.details.reason).toBe('gcp_ce_intent_incomplete');
  expect(result.details.requiredFields).not.toContain('intent.diskGiB');
  expect(result.details.requiredFields).not.toContain('intent.ipForwarding');
});
test('malformed nested containers produce safe field guidance without provider access', async () => {
  const f = fixture();
  const intent = {
    schemaVersion: 1,
    engine: 'native',
    project: scope.project,
    region: scope.region,
    image: [],
    sites: 'private-fixture-marker',
  } as unknown as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, intent }, undefined, null, { cwd: '/tmp' });
  expect(result.details.reason).toBe('gcp_ce_intent_invalid');
  expect(result.details.requiredFields).toContain('intent.image');
  expect(result.details.requiredFields).toContain('intent.sites');
  expect(JSON.stringify(result)).not.toContain('private-fixture-marker');
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('missing top-level region is explicit in the same safe planning refusal', async () => {
  const f = fixture();
  const result = await f.plan.execute('fixture', { project: scope.project }, undefined, null, { cwd: '/tmp' });
  expect(result.details.requiredFields).toContain('region');
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('owning-engine mismatch remains ahead of incomplete-intent guidance', async () => {
  const f = fixture();
  const intent = { engine: 'terraform' } as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, engine: 'native', intent }, undefined, null, {
    cwd: '/tmp',
  });
  expect(result.details.reason).toBe('owning_engine_mismatch');
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('ledger-based teardown does not acquire a new creation-intent requirement', async () => {
  const f = fixture();
  const result = await f.plan.execute('fixture', { ...scope, operation: 'teardown' }, undefined, null, { cwd: '/tmp' });
  expect(result.details.reason).not.toBe('gcp_ce_intent_required');
  expect(result.details.reason).not.toBe('gcp_ce_intent_incomplete');
  expect(f.observed().commands).toBe(0);
});
test('unqualified operation refusal remains ahead of creation-intent guidance', async () => {
  const f = fixture();
  const result = await f.plan.execute(
    'fixture',
    { ...scope, engine: 'terraform', operation: 'upgrade' },
    undefined,
    null,
    { cwd: '/tmp' },
  );
  expect(result.details).toMatchObject({
    reason: 'gcp_operation_not_qualified',
    engine: 'terraform',
    mutationAttempted: false,
  });
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});

test('large incomplete input keeps guidance bounded and explicitly incomplete', async () => {
  const f = fixture();
  const marker = 'private-fixture-marker';
  const intent = {
    schemaVersion: 1,
    engine: 'native',
    project: scope.project,
    region: scope.region,
    sites: Array.from({ length: 100 }, () => ({ name: marker, nodes: [{ name: marker, interfaces: [{}] }] })),
  } as unknown as GcpCeIntent;
  const result = await f.plan.execute('fixture', { ...scope, intent }, undefined, null, { cwd: '/tmp' });
  expect(result.details.reason).toBe('gcp_ce_intent_incomplete');
  expect((result.details.requiredFields as string[]).length).toBeLessThanOrEqual(64);
  expect(result.details.inputIssuesTruncated).toBe(true);
  expect(JSON.stringify(result)).not.toContain(marker);
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});

for (const incomplete of [undefined, { schemaVersion: 1, engine: 'terraform' }] as const) {
  test(`explicit Terraform creation guidance includes installation and setup before inspecting provider state (${incomplete ? 'partial' : 'absent'} intent)`, async () => {
    const f = fixture();
    const result = await f.plan.execute(
      'fixture',
      { ...scope, engine: 'terraform', intent: incomplete as GcpCeIntent | undefined },
      undefined,
      null,
      { cwd: '/tmp' },
    );
    expect(result.details).toMatchObject({
      engine: 'terraform',
      terraformReadiness: 'not_checked',
      cloudReadAttempted: false,
      mutationAttempted: false,
    });
    expect(result.details.required).toEqual(
      expect.arrayContaining([
        'xcsh plugin install terraform',
        'xcsh plugin setup terraform',
        'shared Terraform GCP runner',
      ]),
    );
    expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
  });
}
test('native incomplete guidance does not require the optional Terraform plugin', async () => {
  const f = fixture();
  const result = await f.plan.execute('fixture', scope, undefined, null, { cwd: '/tmp' });
  expect(result.details.engine).toBe('native');
  expect(result.details).not.toHaveProperty('terraformReadiness');
  expect(result.details.required).not.toContain('xcsh plugin install terraform');
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
test('unqualified explicit Terraform operation retains concrete installation and setup guidance', async () => {
  const f = fixture();
  const result = await f.plan.execute(
    'fixture',
    { ...scope, engine: 'terraform', operation: 'upgrade' },
    undefined,
    null,
    { cwd: '/tmp' },
  );
  expect(result.details.reason).toBe('gcp_operation_not_qualified');
  expect(result.details.terraformReadiness).toBe('not_checked');
  expect(result.details.required).toEqual(
    expect.arrayContaining(['xcsh plugin install terraform', 'xcsh plugin setup terraform']),
  );
  expect(f.observed()).toEqual({ adapters: 0, commands: 0 });
});
