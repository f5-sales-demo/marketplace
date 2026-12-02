import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  GCP_OBSERVER_TERRAFORM_ARTIFACTS,
  GCP_PUBLIC_TERRAFORM_ARTIFACTS,
  resolveGcpTerraformArtifacts,
} from '../../src/ce/terraform-public-artifacts';

test('new deployments use the current verified Terraform/provider tuple', () => {
  expect(GCP_PUBLIC_TERRAFORM_ARTIFACTS.versions).toEqual({ terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.14' });
});
test('current variants bind exact immutable lock bytes', () => {
  for (const current of [GCP_PUBLIC_TERRAFORM_ARTIFACTS, GCP_OBSERVER_TERRAFORM_ARTIFACTS]) {
    expect('sha256:' + createHash('sha256').update(current.providerLock).digest('hex')).toBe(
      current.expectedLockSha256,
    );
    expect(resolveGcpTerraformArtifacts(structuredClone(current))).toBe(current);
    expect(Object.isFrozen(current.versions)).toBe(true);
    for (const changed of [
      { ...current, providerLock: current.providerLock + ' ' },
      { ...current, versions: { ...current.versions, google: '8.11.0' } },
      { ...current, expectedLockSha256: 'sha256:' + '0'.repeat(64) },
    ])
      expect(() => resolveGcpTerraformArtifacts(changed)).toThrow();
  }
});
