import { afterEach, describe, expect, it } from 'bun:test';
import { HttpCeV2Driver } from '../../src/ce/driver';

const originalFetch = globalThis.fetch;
const kvmImageResolution = {
  id: 'site_uid_image_resolution' as const,
  endpoint: '/api/maurice/software_os_version' as const,
  operation: 'ves.io.schema.virtual_appliance.SoftwareVersionOsImageCustomApi.GetImage' as const,
  ownerJoin: {
    namespace: 'system' as const,
    namedConfiguration: 'exactly_one' as const,
    ownerKind: 'securemesh_site_v2' as const,
    cardinality: 'exactly_one' as const,
    uidSource: 'site_object' as const,
  },
  validation: [
    'exact_site_uid_mapping',
    'empty_error_description',
    'https_image_url',
    'md5_checksum',
    'ownership_recheck',
  ] as Array<
    'exact_site_uid_mapping' | 'empty_error_description' | 'https_image_url' | 'md5_checksum' | 'ownership_recheck'
  >,
  publication: {
    repository: 'f5-sales-demo/api-specs-enriched' as const,
    tag: 'v12.5.4' as const,
    commit: '02cd65f02dccbc76f5f7a65097a0d6b84478f8c3' as const,
    asset: 'openapi.json' as const,
    sha256: `sha256:${'a'.repeat(64)}`,
  },
};
const contract = {
  collectionPath: '/api/config/namespaces/{namespace}/securemesh_site_v2s',
  itemPath: '/api/config/namespaces/{namespace}/securemesh_site_v2s/{name}',
  namespace: 'system' as const,
  operations: ['create', 'read', 'replace', 'delete'] as Array<'create' | 'read' | 'replace' | 'delete'>,
  capabilities: {
    awsCeCreate: 'available' as const,
    runtimeStatus: 'available' as const,
    tgwConnect: 'available' as const,
  },
  kvmImageResolution,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function driver() {
  return new HttpCeV2Driver({ XCSH_API_URL: 'https://tenant.example.test' }, async () => contract);
}

describe('SMSv2 AWS CE driver', () => {
  it('uses only the verified typed system-namespace CRUD paths', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET' });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const ce = driver();
    const request = { namespace: 'system', siteName: 'ce-demo' };
    await ce.site('create', request);
    await ce.site('read', request);
    await ce.site('update', request);
    await ce.site('delete', request);
    expect(calls).toEqual([
      { url: 'https://tenant.example.test/api/config/namespaces/system/securemesh_site_v2s', method: 'POST' },
      { url: 'https://tenant.example.test/api/config/namespaces/system/securemesh_site_v2s/ce-demo', method: 'GET' },
      { url: 'https://tenant.example.test/api/config/namespaces/system/securemesh_site_v2s/ce-demo', method: 'PUT' },
      { url: 'https://tenant.example.test/api/config/namespaces/system/securemesh_site_v2s/ce-demo', method: 'DELETE' },
    ]);
  });

  it('rejects non-system AWS CE requests before any tenant request', async () => {
    globalThis.fetch = (async () => {
      throw new Error('tenant request must not occur');
    }) as unknown as typeof fetch;
    const outsideSystemNamespace = ['not', 'system'].join('-');
    await expect(driver().site('create', { namespace: outsideSystemNamespace, siteName: 'ce-demo' })).rejects.toThrow(
      /namespace system/,
    );
  });

  it('rejects headless bootstrap and runtime status without a tenant endpoint', async () => {
    globalThis.fetch = (async () => {
      throw new Error('tenant request must not occur');
    }) as unknown as typeof fetch;
    await expect(
      driver().checkoutBootstrap(
        { namespace: 'system', siteName: 'ce-demo', nodeName: 'ce-1', expiresInSeconds: 60 },
        false,
      ),
    ).rejects.toThrow(/Headless bootstrap/);
    await expect(driver().status({ namespace: 'system', siteName: 'ce-demo' })).rejects.toThrow(
      /runtime status is unavailable/,
    );
  });
});
