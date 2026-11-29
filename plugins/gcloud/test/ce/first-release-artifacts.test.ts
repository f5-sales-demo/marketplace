import { expect, test } from 'bun:test';
import * as artifacts from '../../src/ce/terraform-public-artifacts';

test('first release exports only the current public and observer artifact contracts', () => {
  expect(Object.keys(artifacts).sort()).toEqual([
    'GCP_OBSERVER_TERRAFORM_ARTIFACTS',
    'GCP_PUBLIC_TERRAFORM_ARTIFACTS',
    'resolveGcpTerraformArtifacts',
  ]);
});
test('current variants share the current signed tuple without historical fallbacks', () => {
  for (const current of [artifacts.GCP_PUBLIC_TERRAFORM_ARTIFACTS, artifacts.GCP_OBSERVER_TERRAFORM_ARTIFACTS]) {
    expect(current.versions).toEqual({ terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.13' });
    expect(artifacts.resolveGcpTerraformArtifacts(current)).toBe(current);
    expect(() =>
      artifacts.resolveGcpTerraformArtifacts({ ...current, versions: { ...current.versions, xcsh: '15.17.9' } }),
    ).toThrow();
    expect(() =>
      artifacts.resolveGcpTerraformArtifacts({ ...current, providerLock: current.providerLock + '# changed' }),
    ).toThrow();
  }
});
