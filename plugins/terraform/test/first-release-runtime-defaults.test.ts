import { expect, test } from 'bun:test';
import { GoogleHttpRpcTraceParser } from '../src/gcp-http-rpc-trace';
import { GoogleProviderLifecycleParser } from '../src/google-provider-lifecycle';
import type { PlanReceipt } from '../src/runner';
import { TerraformApplyHookParser } from '../src/terraform-apply-hooks';

const plan: PlanReceipt = {
  schemaVersion: 1,
  deploymentId: 'current-example',
  engine: 'terraform',
  backendIdentity: 'local',
  configurationSha256: 'a'.repeat(64),
  providerLockSha256: '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
  planSha256: 'b'.repeat(64),
  changes: [],
  noChanges: true,
};
const row = (version: string) =>
  Buffer.from(
    JSON.stringify({
      '@level': 'info',
      '@message': 'synthetic version fixture',
      '@module': 'terraform.ui',
      '@timestamp': '2026-11-28T00:00:00.000Z',
      type: 'version',
      terraform: version,
      ui: '1.3',
    }) + '\n',
  );
test('default hook parsing uses current version and bound GCP requires its exact plan lock', () => {
  const parser = new TerraformApplyHookParser(plan);
  parser.push(row('1.17.3'));
  expect(parser.finish().streamComplete).toBe(true);
  expect(
    () =>
      new TerraformApplyHookParser(
        { ...plan, providerLockSha256: 'c'.repeat(64) },
        { terraformVersion: '1.17.3', providerLockSha256: plan.providerLockSha256 },
      ),
  ).toThrow();
  expect(() => new TerraformApplyHookParser(plan).push(row('1.16.6'))).toThrow();
});
test('default lifecycle parsing accepts only current provider path', () => {
  expect(
    () =>
      new GoogleProviderLifecycleParser({
        providerPath: '/private/example/terraform-provider-google_v8.12.0_x5',
        planSha256: plan.planSha256,
      }),
  ).not.toThrow();
  expect(
    () =>
      new GoogleProviderLifecycleParser({
        providerPath: '/private/example/terraform-provider-google_v8.7.0_x5',
        planSha256: plan.planSha256,
      }),
  ).toThrow();
});
test('explicit superseded parser bindings are rejected', () => {
  const binding = {
    terraformVersion: '1.16.6',
    providerLockSha256: '6d7c7b6c9f2d2c0ca301e7c845b893b07722149b0bc6853f6058d5f27a28050a',
  };
  expect(
    () =>
      new GoogleProviderLifecycleParser(
        {
          providerPath: '/private/example/terraform-provider-google_v8.7.0_x5',
          planSha256: plan.planSha256,
        },
        binding,
      ),
  ).toThrow();
  expect(
    () =>
      new GoogleHttpRpcTraceParser(
        {
          rpc: 'ReadDataSource',
          resourceType: 'google_compute_zones',
          method: 'GET',
          url: 'https://compute.googleapis.com/compute/v1/projects/example-project/zones',
          planSha256: plan.planSha256,
          requestReason: 'current-example',
        },
        binding,
      ),
  ).toThrow();
});
