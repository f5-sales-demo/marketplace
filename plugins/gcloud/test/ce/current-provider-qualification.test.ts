import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  isOriginalCreationScopeProfile,
  resolveInstalledGcpVersionProfile,
} from '../../../terraform/src/installed-version-profile';
import { resolveGcpSiteAccessMapping } from '../../src/ce/site-access';
import {
  GCP_OBSERVER_TERRAFORM_ARTIFACTS,
  GCP_PUBLIC_TERRAFORM_ARTIFACTS,
  resolveGcpTerraformArtifacts,
} from '../../src/ce/terraform-public-artifacts';

test('current signed artifacts and Site mapping agree without predecessor compatibility', () => {
  const current = GCP_PUBLIC_TERRAFORM_ARTIFACTS;
  const hash = createHash('sha256').update(current.providerLock).digest('hex');
  expect('sha256:' + hash).toBe(current.expectedLockSha256);
  const profile = resolveInstalledGcpVersionProfile({
    terraformVersion: current.versions.terraform,
    providerLockSha256: hash,
  });
  expect(profile.xcshVersion as string).toBe(current.versions.xcsh);
  expect(profile.googleVersion as string).toBe(current.versions.google);
  expect(isOriginalCreationScopeProfile(profile)).toBe(true);
  expect(isOriginalCreationScopeProfile({ ...profile })).toBe(false);
  expect(resolveGcpSiteAccessMapping(profile.xcshVersion).version).toBe(profile.xcshVersion);
  for (const variant of [current, GCP_OBSERVER_TERRAFORM_ARTIFACTS])
    expect(resolveGcpTerraformArtifacts(variant)).toBe(variant);
});
