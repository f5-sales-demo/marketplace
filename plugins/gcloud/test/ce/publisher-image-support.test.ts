import { expect, test } from 'bun:test';
import { fingerprint } from '../../src/ce/discovery';
import {
  assertGcpPublisherImageSupportStructure,
  fetchGcpPublisherGuide,
  qualifyGcpPublisherImageSupport,
  readGcpPublisherGuideFacts,
  verifyGcpPublisherImageSupport,
} from '../../src/ce/publisher-image-support';

import { publisherFixture } from './publisher-image-support-fixtures';

test('publisher support binds exact original image ancestry and documented x86 artifact without changing absent metadata', async () => {
  const f = publisherFixture();
  const before = fingerprint(f.image);
  const support = await qualifyGcpPublisherImageSupport(
    f.image,
    f.source,
    { bytes: Buffer.from(f.document), lastModified: f.lastModified },
    f.profile,
  );
  expect(support.reportedArchitecture).toBeNull();
  expect(support.supportedArchitecture).toBe('X86_64');
  expect(support.supportedMachineTypes).toEqual(['n2-standard-8']);
  expect(support.imageId).toBe(f.image.id);
  expect(support.sourceImageId).toBe(f.source.id);
  expect(support.byteEquivalenceVerified).toBe(false);
  expect(support.executionAuthorized).toBe(false);
  expect(fingerprint(f.image)).toBe(before);
  expect(() => verifyGcpPublisherImageSupport(support, f.image, f.profile)).not.toThrow();
});
for (const fault of [
  'image-id',
  'source-id',
  'source-link',
  'source-arm',
  'parent-id',
  'arm',
  'title',
  'version',
  'artifact-build',
  'checksum',
  'ambiguous-artifact',
] as const) {
  test(`publisher image support refuses changed or ambiguous ${fault}`, async () => {
    const f = publisherFixture();
    if (fault === 'image-id') f.image.id = '124';
    if (fault === 'source-id') f.source.id = '457';
    if (fault === 'source-link')
      f.image.sourceImage = f.image.sourceImage.replace('fixture-publisher', 'foreign-publisher');
    if (fault === 'source-arm') Object.assign(f.source, { architecture: 'ARM64' });
    if (fault === 'parent-id') f.source.sourceImageId = '790';
    if (fault === 'arm') (f.image as { architecture: string | null }).architecture = 'ARM64';
    if (fault === 'title') f.document = f.document.replaceAll(f.profile.guide.title, 'Unrelated guide');
    if (fault === 'version') f.lastModified = 'not-a-revision';
    if (fault === 'artifact-build')
      f.document = f.document.replace('20261106193142-multi.tar.gz', '20261107193142-multi.tar.gz');
    if (fault === 'checksum') f.document = f.document.replace(f.profile.guide.publisherDeclaredMd5, '0'.repeat(32));
    if (fault === 'ambiguous-artifact')
      f.document = f.document.replace(
        '</article>',
        '<a href="' +
          f.profile.guide.artifactUrl.replace('20261106193142', '20261107193142') +
          '">another image</a></article>',
      );
    await expect(
      qualifyGcpPublisherImageSupport(
        f.image,
        f.source,
        { bytes: Buffer.from(f.document), lastModified: f.lastModified },
        f.profile,
      ),
    ).rejects.toThrow();
  });
}
test('source metadata omission stays distinct from a conflicting explicit architecture', async () => {
  const f = publisherFixture();
  for (const reported of [undefined, null, 'ARCHITECTURE_UNSPECIFIED']) {
    const image = { ...f.image, architecture: reported };
    const support = await qualifyGcpPublisherImageSupport(
      image,
      f.source,
      { bytes: Buffer.from(f.document), lastModified: f.lastModified },
      f.profile,
    );
    expect(support.reportedArchitecture).toBe(reported ?? null);
    expect(image.architecture).toBe(reported);
  }
});
test('guidance parser reads rendered links and current metadata while excluding scripts and refusing malformed UTF8', async () => {
  const f = publisherFixture();
  const facts = await readGcpPublisherGuideFacts({ bytes: Buffer.from(f.document), lastModified: f.lastModified });
  expect(facts.artifactUrl).toBe(f.profile.guide.artifactUrl);
  expect(facts.softwareVersion).toBe('crt-20261001-0155');
  expect(facts.osVersion).toBe('9.2026.27');
  expect(facts.buildId).toBe('20261106193142');
  expect(facts.version).toBe(f.profile.guide.version);
  await expect(
    readGcpPublisherGuideFacts({ bytes: Buffer.from([0xff, 0xfe]), lastModified: f.lastModified }),
  ).rejects.toThrow();
  await expect(
    readGcpPublisherGuideFacts({ bytes: Buffer.from(`<script>${f.document}</script>`), lastModified: f.lastModified }),
  ).rejects.toThrow();
});
test('stored publisher support rejects replacement, unknown fields and a different exact image', async () => {
  const f = publisherFixture();
  const support = await qualifyGcpPublisherImageSupport(
    f.image,
    f.source,
    { bytes: Buffer.from(f.document), lastModified: f.lastModified },
    f.profile,
  );
  for (const changed of [
    { ...support, imageId: '999' },
    { ...support, originalSourceProjectionSha256: fingerprint('foreign') },
    { ...support, unexpected: true },
  ]) {
    expect(() => verifyGcpPublisherImageSupport(changed, f.image, f.profile)).toThrow();
  }
  expect(() => verifyGcpPublisherImageSupport(support, { ...f.image, id: '999' }, f.profile)).toThrow();
});

test('a current document revision is preserved while identical artifact and ancestry facts remain pinned', async () => {
  const f = publisherFixture();
  const document = { bytes: Buffer.from(f.document), lastModified: 'Thu, 10 Dec 2026 08:35:00 GMT' };
  const support = await qualifyGcpPublisherImageSupport(f.image, f.source, document, f.profile);
  expect(support.guide.version).toBe('2026-12-10');
  expect(support.guide.artifactUrl).toBe(f.profile.guide.artifactUrl);
  expect(support.guide.publisherDeclaredMd5).toBe(f.profile.guide.publisherDeclaredMd5);
  expect(support.contractSha256).toBe(fingerprint(f.profile));
  expect(support.reportedArchitecture).toBeNull();
  expect(support.executionAuthorized).toBe(false);
  expect(() => verifyGcpPublisherImageSupport(support, f.image, f.profile)).not.toThrow();
  expect(() =>
    verifyGcpPublisherImageSupport(
      {
        ...support,
        guide: { ...support.guide, version: '2026-12-03' },
      },
      f.image,
      f.profile,
    ),
  ).toThrow();
});

test('migrated publisher guide binds revision to the verified HTTPS response', async () => {
  const f = publisherFixture();
  const canonicalUrl = 'https://docs.f5.com/distributed-cloud/how-to/site-management/deploy-sms-gcp-clickops';
  const fetcher = Object.assign(
    async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe(canonicalUrl);
      expect(init?.redirect).toBe('manual');
      expect(init?.credentials).toBe('omit');
      return new Response(f.document, {
        headers: { 'Content-Type': 'text/html', 'Last-Modified': 'Wed, 09 Dec 2026 17:53:49 GMT' },
      });
    },
    { preconnect: () => {} },
  ) as typeof fetch;
  const facts = await readGcpPublisherGuideFacts(await fetchGcpPublisherGuide(fetcher));
  expect(facts.url).toBe(canonicalUrl);
  expect(facts.version).toBe('2026-12-09');
  expect(facts.artifactUrl).toBe(f.profile.guide.artifactUrl);
  expect(facts.publisherDeclaredMd5).toBe(f.profile.guide.publisherDeclaredMd5);
});

test('publisher guide accepts the documented URL with a permanent trailing-slash redirect', async () => {
  const f = publisherFixture();
  const original = f.profile.guide.url;
  const canonical = `${original}/`;
  for (const location of [canonical, new URL(canonical).pathname]) {
    let requests = 0;
    const fetcher = Object.assign(
      async (url: string | URL | Request, init?: RequestInit) => {
        expect(init?.credentials).toBe('omit');
        if (requests++ === 0) {
          expect(String(url)).toBe(original);
          expect(init?.redirect).toBe('manual');
          return new Response(null, { status: 301, headers: { Location: location } });
        }
        expect(String(url)).toBe(canonical);
        expect(init?.redirect).toBe('error');
        return new Response(f.document, {
          headers: { 'Content-Type': 'text/html', 'Last-Modified': f.lastModified },
        });
      },
      { preconnect: () => {} },
    ) as typeof fetch;
    const facts = await readGcpPublisherGuideFacts(await fetchGcpPublisherGuide(fetcher));
    expect(facts.url).toBe(original);
    expect(facts.artifactUrl).toBe(f.profile.guide.artifactUrl);
    expect(requests).toBe(2);
  }
});

test('migrated guide rejects redirected responses and missing or malformed revision headers', async () => {
  const f = publisherFixture();
  for (const response of [
    new Response(null, { status: 301, headers: { Location: 'https://example.test/guide' } }),
    new Response(null, { status: 301, headers: { Location: `${f.profile.guide.url}/?other=true` } }),
    new Response(null, { status: 302, headers: { Location: `${f.profile.guide.url}/` } }),
    new Response(f.document, { headers: { 'Content-Type': 'text/html' } }),
  ]) {
    const fetcher = Object.assign(async () => response, { preconnect: () => {} }) as typeof fetch;
    await expect(fetchGcpPublisherGuide(fetcher)).rejects.toThrow('source unavailable');
  }
  await expect(
    readGcpPublisherGuideFacts({
      bytes: Buffer.from(f.document),
      lastModified: 'Mon, 09 Dec 2026 17:53:49 GMT',
    }),
  ).rejects.toThrow('Last-Modified');
});

test('original legacy guide receipts remain structurally valid for owned recovery', async () => {
  const f = publisherFixture();
  const support = await qualifyGcpPublisherImageSupport(
    f.image,
    f.source,
    { bytes: Buffer.from(f.document), lastModified: f.lastModified },
    f.profile,
  );
  const { supportHash: _currentHash, ...body } = support;
  const legacyBody = {
    ...body,
    guide: {
      ...body.guide,
      url: 'https://docs.cloud.f5.com/docs-v2/multi-cloud-network-connect/how-to/site-management/deploy-sms-gcp-clickops',
    },
  };
  const legacy = { ...legacyBody, supportHash: fingerprint(legacyBody) };
  expect(() => assertGcpPublisherImageSupportStructure(legacy, f.image)).not.toThrow();
  expect(() => verifyGcpPublisherImageSupport(legacy, f.image, f.profile)).toThrow();
});
