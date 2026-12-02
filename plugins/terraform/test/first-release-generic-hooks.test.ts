import { expect, test } from 'bun:test';
import type { PlanReceipt } from '../src/runner';
import { TerraformApplyHookParser } from '../src/terraform-apply-hooks';

const lock = '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387';
const plan: PlanReceipt = {
  schemaVersion: 1,
  deploymentId: 'generic-current',
  engine: 'terraform',
  backendIdentity: 'local',
  configurationSha256: 'a'.repeat(64),
  providerLockSha256: 'b'.repeat(64),
  planSha256: 'c'.repeat(64),
  changes: [],
  noChanges: true,
};
const version = Buffer.from(
  JSON.stringify({
    '@level': 'info',
    '@message': 'fixture',
    '@module': 'terraform.ui',
    '@timestamp': '2026-11-28T00:00:00Z',
    type: 'version',
    terraform: '1.17.3',
    ui: '1.3',
  }) + '\n',
);
test('generic current hook candidates accept a non-GCP reviewed lock and grant no execution', () => {
  const parser = new TerraformApplyHookParser(plan);
  parser.push(version);
  expect(parser.finish()).toMatchObject({
    streamComplete: true,
    applyRpcQualified: false,
    originalInsertQualified: false,
  });
});
test('explicit GCP binding still requires the exact current reviewed lock', () => {
  expect(() => new TerraformApplyHookParser(plan, { terraformVersion: '1.17.3', providerLockSha256: lock })).toThrow();
  expect(
    () =>
      new TerraformApplyHookParser(
        { ...plan, providerLockSha256: lock },
        { terraformVersion: '1.17.1', providerLockSha256: lock },
      ),
  ).toThrow();
});

test('generic current hook parser rejects malformed reviewed locks and superseded headers', () => {
  expect(() => new TerraformApplyHookParser({ ...plan, providerLockSha256: 'not-a-hash' })).toThrow();
  expect(() =>
    new TerraformApplyHookParser(plan).push(Buffer.from(version.toString().replace('1.17.3', '1.16.6'))),
  ).toThrow();
});
