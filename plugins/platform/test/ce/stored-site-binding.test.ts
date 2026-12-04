import { expect, test } from 'bun:test';
import type { SiteBinding } from '../../src/ce/runtime';
import { type CeStoredSiteBinding, verifyCeStoredSiteBinding } from '../../src/ce/service';

const binding: SiteBinding = {
  owner: {
    deploymentId: 'ce-one',
    engine: 'terraform',
    provider: 'aws',
    account: 'example-account',
    region: 'example-region',
  },
  siteName: 'ce-one',
  nodes: ['ce-one-1'],
};
function record(): CeStoredSiteBinding {
  return {
    schemaVersion: 2,
    tenantOrigin: 'https://tenant.example',
    contractFingerprint: 'sha256:' + 'a'.repeat(64),
    siteUid: 'example-site-uid',
    binding: structuredClone(binding),
    expectedInterfaces: [
      { node: 'ce-one-1', role: 'slo', mac: '02:00:00:00:00:01', device: 'eth0' },
      { node: 'ce-one-1', role: 'sli', mac: '02:00:00:00:00:02', device: 'eth1' },
    ],
  };
}
test('current stored binding preserves two MAC-bound identities without fabricating generated UIDs', () => {
  const value = record();
  expect(verifyCeStoredSiteBinding(value, binding)).toBe(value);
  expect(value.expectedInterfaces.every((row) => row.interfaceUid === undefined)).toBe(true);
});
test('old schema, foreign owner and malformed envelope cannot qualify retirement', () => {
  for (const mutate of [
    (v: any) => {
      v.schemaVersion = 1;
    },
    (v: any) => {
      v.binding.owner.account = 'example-foreign-account';
    },
    (v: any) => {
      v.binding.siteName = 'foreign';
    },
    (v: any) => {
      v.contractFingerprint = 'unqualified';
    },
    (v: any) => {
      v.siteUid = '';
    },
    (v: any) => {
      v.tenantOrigin = 'http://tenant.example';
    },
    (v: any) => {
      v.tenantOrigin = 'https://user:password@tenant.example';
    },
    (v: any) => {
      v.tenantOrigin = 'https://tenant.example/path';
    },
    (v: any) => {
      v.expectedInterfaces = null;
    },
    (v: any) => {
      v.unexpected = true;
    },
  ]) {
    const value = record();
    mutate(value);
    expect(() => verifyCeStoredSiteBinding(value, binding)).toThrow();
  }
});
test('foreign, malformed and duplicate interface identities remain unqualified', () => {
  for (const mutate of [
    (v: any) => {
      v.expectedInterfaces[0].node = 'foreign';
    },
    (v: any) => {
      v.expectedInterfaces[0].role = 'other';
    },
    (v: any) => {
      v.expectedInterfaces[0].mac = 'invalid';
    },
    (v: any) => {
      v.expectedInterfaces[0].device = 123;
    },
    (v: any) => {
      v.expectedInterfaces.push(structuredClone(v.expectedInterfaces[0]));
    },
    (v: any) => {
      v.expectedInterfaces[0].interfaceUid = '00000000-0000-0000-0000-000000000000';
    },
    (v: any) => {
      for (const row of v.expectedInterfaces) row.interfaceUid = '12345678-1234-1234-1234-123456789abc';
    },
    (v: any) => {
      for (const row of v.expectedInterfaces) row.interfaceName = 'duplicate';
    },
  ]) {
    const value = record();
    mutate(value);
    expect(() => verifyCeStoredSiteBinding(value, binding)).toThrow();
  }
});
