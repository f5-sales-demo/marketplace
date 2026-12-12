import { expect, test } from 'bun:test';
import { qualifiedGcpTerraformHaProfile } from '../../src/ce/terraform-ha-profile';
import { terraformHaProfileFixture } from './terraform-ha-profile.test';

test('current HA scope cannot qualify an older executable tuple', () => {
  const { profile } = terraformHaProfileFixture();
  expect(qualifiedGcpTerraformHaProfile(profile)).toBe(true);
  expect(
    qualifiedGcpTerraformHaProfile({
      ...profile,
      versions: { terraform: '1.16.6', google: '8.7.0', xcsh: '15.13.0' },
    }),
  ).toBe(false);
});
