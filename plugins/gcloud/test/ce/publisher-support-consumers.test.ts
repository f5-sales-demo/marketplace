import { expect, test } from 'bun:test';
import { discoverGcp, fingerprint, selectF5Images } from '../../src/ce/discovery';
import { inspectGcpCeIntentInput } from '../../src/ce/intent-input';
import { collectGcpLaunchPreflight, GCP_CREATE_PERMISSIONS, type GcpPreflightPort } from '../../src/ce/preflight';
import { createGcpPreflightPort } from '../../src/ce/preflight-port';
import { qualifyGcpPublisherImageSupport } from '../../src/ce/publisher-image-support';
import { validateImage, validateIntent } from '../../src/ce/validation';
import { intent } from './fixtures';
import { publisherFixture } from './publisher-image-support-fixtures';

async function fixture() {
  const f = publisherFixture();
  const support = await qualifyGcpPublisherImageSupport(
    f.image,
    f.source,
    { bytes: Buffer.from(f.document), lastModified: f.lastModified },
    f.profile,
  );
  const image = {
    id: f.image.id,
    name: f.image.name,
    selfLink: f.image.selfLink,
    status: f.image.status,
    licenses: [...f.image.licenses],
    architecture: null,
    publisherSupport: support,
  };
  const i = intent();
  i.routing.destinationCidrs = [];
  i.image = image;
  let supportReads = 0;
  const port: GcpPreflightPort = {
    query: async (path) => {
      if (path.endsWith(':testIamPermissions')) return { permissions: [...GCP_CREATE_PERMISSIONS] };
      if (path.includes('/machineTypes/')) return { name: i.machineType, guestCpus: 8, memoryMb: 32768 };
      if (path.endsWith('/zones/northamerica-northeast1-a')) return { name: i.sites[0].nodes[0].zone, status: 'UP' };
      if (path.endsWith('/regions/northamerica-northeast1'))
        return {
          quotas: [
            { metric: 'N2_CPUS', limit: 100, usage: 0 },
            { metric: 'SSD_TOTAL_GB', limit: 1000, usage: 0 },
            { metric: 'IN_USE_ADDRESSES', limit: 10, usage: 0 },
          ],
        };
      if (path.endsWith('/projects/test-project')) return { quotas: [{ metric: 'NETWORKS', limit: 10, usage: 0 }] };
      if (path.includes('/licenses/')) return { chargesUseFee: false };
      if (path.endsWith(`/images/${i.image.name}`)) return f.image;
      throw new Error('Unexpected synthetic request');
    },
    policy: async (_project, constraint) => ({
      spec: {
        rules: [
          constraint === 'compute.requireShieldedVm'
            ? { enforce: false }
            : constraint === 'compute.disableSerialPortAccess'
              ? { enforce: true }
              : { allowAll: true },
        ],
      },
    }),
    publisherSupport: async () => {
      supportReads++;
      return qualifyGcpPublisherImageSupport(
        f.image,
        f.source,
        { bytes: Buffer.from(f.document), lastModified: f.lastModified },
        f.profile,
      );
    },
  };
  return { ...f, support, image, i, port, supportReads: () => supportReads };
}
test('current image support preserves null metadata and valid intents while current selection verifies its contract', async () => {
  const f = await fixture();
  expect(() => validateImage(f.image)).not.toThrow();
  expect(() => validateIntent(f.i)).not.toThrow();
  expect(inspectGcpCeIntentInput(f.i).issues).toEqual([]);
  expect(selectF5Images([f.image], f.profile)).toEqual([f.image]);
  expect(selectF5Images([{ ...f.image, publisherSupport: undefined }], f.profile)).toEqual([]);
});
test('current preflight requalifies original publisher sources independently of stored support', async () => {
  const f = await fixture();
  const result = await collectGcpLaunchPreflight(f.i, f.port, undefined, f.profile);
  expect(result.checks.image).toBe('verified');
  expect(f.supportReads()).toBe(1);
  expect(f.i.image.architecture).toBeNull();
  expect(result.receipts.some((r) => r.source === 'publisher-image-support')).toBe(true);
});
test('stored evidence alone cannot pass preflight without fresh supported source capability', async () => {
  const f = await fixture();
  delete f.port.publisherSupport;
  expect((await collectGcpLaunchPreflight(f.i, f.port, undefined, f.profile)).checks.image).toBe('unavailable');
});
test('changed documents or original identities retain the image gate while license observations remain separate', async () => {
  for (const fault of ['source', 'document']) {
    const f = await fixture();
    if (fault === 'source') f.source.sourceImageId = '790';
    else
      f.port.publisherSupport = async (raw) =>
        qualifyGcpPublisherImageSupport(
          raw,
          f.source,
          {
            bytes: Buffer.from(f.document.replace(f.profile.guide.publisherDeclaredMd5, '0'.repeat(32))),
            lastModified: f.lastModified,
          },
          f.profile,
        );
    const result = await collectGcpLaunchPreflight(f.i, f.port, undefined, f.profile);
    expect(result.checks.image).toBe('unavailable');
    expect(result.checks.licenseUseFee).toBe('none');
  }
});
test('stored original intent remains structurally readable while a different current contract refuses new admission', async () => {
  const f = await fixture();
  const current = structuredClone(f.profile);
  current.guide.version = '2099-01-01';
  expect(() => validateIntent(f.i)).not.toThrow();
  expect(selectF5Images([f.image], current)).toEqual([]);
  expect((await collectGcpLaunchPreflight(f.i, f.port, undefined, current)).checks.image).toBe('unavailable');
});
test('source reader accepts only its original public observation and never sends Google authorization to the publisher guide', async () => {
  const f = publisherFixture();
  let auth = 0;
  const requests: Array<{ url: string; authorization: string | null }> = [];
  const port = createGcpPreflightPort(
    {
      exec: async () => {
        auth++;
        return { stdout: 'synthetic-token', stderr: '', exitCode: 0 };
      },
    },
    'test-project',
    Object.assign(
      async (url: string | URL | Request, init?: RequestInit) => {
        const text = String(url);
        requests.push({ url: text, authorization: new Headers(init?.headers).get('Authorization') });
        if (text === f.profile.guide.url)
          return new Response(f.document, {
            headers: { 'Content-Type': 'text/html', 'Last-Modified': f.lastModified },
          });
        if (text.endsWith(`/images/${f.image.name}`)) return Response.json(f.image);
        if (text.endsWith(`/images/${f.source.name}`)) return Response.json(f.source);
        throw new Error('Unexpected source URL');
      },
      { preconnect: () => {} },
    ) as typeof fetch,
    f.profile,
  );
  await expect(port.publisherSupport?.(f.image)).rejects.toThrow();
  expect(auth).toBe(0);
  const raw = await port.query(f.image.selfLink.replace('https://www.googleapis.com', ''));
  await expect(port.publisherSupport?.(structuredClone(raw))).rejects.toThrow();
  const support = await port.publisherSupport?.(raw);
  expect(support?.sourceImageId).toBe(f.source.id);
  expect(auth).toBe(1);
  expect(requests.find((x) => x.url === f.profile.guide.url)?.authorization).toBeNull();
  expect(requests.some((x) => x.url.endsWith('/images/f5xc-ce-crt-20261001-0155-20261106193142'))).toBe(false);
  expect(fingerprint(f.image.sourceImage)).toBe(f.profile.sourceImageSelfLinkSha256);
});
test('current discovery admits independently qualified support and refuses an older mapping when a newer BYOL image exists', async () => {
  const f = await fixture();
  let opens = 0;
  let newer = false;
  const api = {
    exec: async (_command: string, args: string[]) => ({
      exitCode: 0,
      stderr: '',
      stdout: JSON.stringify(
        args[1] === 'images'
          ? [
              { ...f.image, publisherSupport: undefined, creationTimestamp: '2026-11-10T00:00:00Z' },
              ...(newer ? [{ ...f.image, id: '124', creationTimestamp: '2026-12-01T00:00:00Z' }] : []),
            ]
          : args[0] === 'billing'
            ? { billingEnabled: false }
            : args[0] === 'services'
              ? []
              : args[1] === 'regions'
                ? { quotas: [], zones: ['northamerica-northeast1-a'] }
                : [],
      ),
    }),
  };
  const factory = () => {
    opens++;
    return f.port;
  };
  const result = await discoverGcp(api, 'test-project', 'northamerica-northeast1', undefined, factory, f.profile);
  expect(result.images).toHaveLength(1);
  expect(result.images[0].publisherSupport?.supportHash).toBe(f.support.supportHash);
  expect(result.images[0].architecture).toBeNull();
  expect(opens).toBe(1);
  newer = true;
  const later = await discoverGcp(api, 'test-project', 'northamerica-northeast1', undefined, factory, f.profile);
  expect(later.images).toEqual([]);
  expect(later.imageSupportUnavailable?.some((r) => r.reason === 'publisher_profile_not_current')).toBe(true);
  expect(opens).toBe(1);
});
