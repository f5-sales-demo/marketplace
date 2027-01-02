import { expect, test } from 'bun:test';
import contract from '../../../platform/test/fixtures/smsv2-contract.json';
import { GCP_CE_API_RELEASE, resolveGcpContract } from '../../src/ce/contract';

test('current published GCP contract permits attributed reads while keeping lifecycle admission closed', async () => {
  const bytes = JSON.stringify(contract);
  const base = `https://github.com/${GCP_CE_API_RELEASE.repository}/releases/download/${GCP_CE_API_RELEASE.tag}/`;
  const calls: string[] = [];
  const fetcher = Object.assign(
    async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      calls.push(url);
      return url.includes('/releases/tags/')
        ? Response.json({
            tag_name: 'v12.5.4',
            immutable: true,
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'smsv2-contract.json',
                digest: 'sha256:26b482365c5eb039dbece5caffc5c9fb941c55f46f7289cd670624bf2e4e4d26',
                browser_download_url: `${base}smsv2-contract.json`,
              },
              {
                name: 'openapi.json',
                digest: 'sha256:658c9001c1aa350c3aee11cc759b7048e554b1965e36fe399f02c9da419bd897',
                browser_download_url: `${base}openapi.json`,
              },
            ],
          })
        : new Response(bytes);
    },
    { preconnect: fetch.preconnect },
  );
  const result = await resolveGcpContract(fetcher);
  expect(calls).toHaveLength(2);
  expect(result.fingerprint).toBe(GCP_CE_API_RELEASE.contractDigest);
  expect(result.availability).toBe('unavailable');
  expect(result.reason).toBe('gcp_provider_requires_consumer_qualification');
  expect(result.observations?.health).toBe('/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health');
  expect(result.haObservations?.componentStatus).toBe(
    '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/ves-system/status?cached=false',
  );
  expect(result.haObservations?.serviceInventory).toBe(
    '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/list-service',
  );
  expect(result.operationalHealthContract).toBeUndefined();
  expect(result.terraformHaLifecycle).toBeUndefined();
});
