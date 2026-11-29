import { expect, test } from 'bun:test';
import { GCP_SITE_ACCESS_MAPPING, resolveGcpSiteAccessMapping } from '../../src/ce/site-access';

test('first release Site access resolves the current mapping only', () => {
  expect(GCP_SITE_ACCESS_MAPPING.version).toBe('15.17.12');
  expect(resolveGcpSiteAccessMapping('15.17.12')).toBe(GCP_SITE_ACCESS_MAPPING);
  for (const version of ['15.13.0', '15.15.7', '15.16.2', '15.17.3', '15.17.6', '15.17.8', '15.17.9'])
    expect(() => resolveGcpSiteAccessMapping(version)).toThrow();
});
