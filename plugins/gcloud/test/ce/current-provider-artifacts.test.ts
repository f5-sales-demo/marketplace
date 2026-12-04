import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import * as artifacts from '../../src/ce/terraform-public-artifacts';

test('fresh current and observer artifacts use the verified current authenticated tuple', () => {
  const current = artifacts.GCP_PUBLIC_TERRAFORM_ARTIFACTS;
  expect(current.versions).toEqual({ terraform: '1.17.3', google: '8.12.0', xcsh: '15.17.16' });
  expect(current.expectedLockSha256).toBe('sha256:e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff');
  expect(`sha256:${createHash('sha256').update(current.providerLock).digest('hex')}`).toBe(current.expectedLockSha256);
  expect(artifacts.GCP_OBSERVER_TERRAFORM_ARTIFACTS.configurationVersion).toBe(3);
  expect(artifacts.GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions).toEqual(current.versions);
});

test('superseded artifact requests cannot select another signed tuple', () => {
  const current = artifacts.GCP_PUBLIC_TERRAFORM_ARTIFACTS;
  expect(() =>
    artifacts.resolveGcpTerraformArtifacts({ ...current, versions: { ...current.versions, xcsh: '15.17.9' } }),
  ).toThrow();
});
