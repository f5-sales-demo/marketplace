import byolContract from '../../skills/gcp-ce/references/byol-vm-contract.json';
import publisherContract from '../../skills/gcp-ce/references/publisher-image-contract.json';
import { fingerprint } from './discovery';

export const GCP_PUBLISHER_IMAGE_CONTRACT = {
  ...publisherContract,
  image: {
    id: byolContract.evidence.imageId,
    name: byolContract.evidence.imageVersion,
    selfLink: `https://www.googleapis.com/compute/v1/projects/${byolContract.publisherProject}/global/images/${byolContract.evidence.imageVersion}`,
    licenses: [byolContract.evidence.licenseSelfLink],
    status: 'READY',
  },
};
export type GcpPublisherImageContract = typeof GCP_PUBLISHER_IMAGE_CONTRACT;
type Row = Record<string, unknown>;
export interface GcpPublisherGuideFacts {
  url: string;
  title: string;
  version: string;
  artifactUrl: string;
  publisherDeclaredMd5: string;
  softwareVersion: string;
  osVersion: string;
  buildId: string;
  architecture: 'X86_64';
  recommendedDeployment: 'marketplace';
  machineType: 'n2-standard-8';
}
export interface GcpPublisherGuideDocument {
  readonly bytes: Uint8Array;
  readonly lastModified: string;
}
const LEGACY_PUBLISHER_GUIDE_URL =
  'https://docs.cloud.f5.com/docs-v2/multi-cloud-network-connect/how-to/site-management/deploy-sms-gcp-clickops';
export interface GcpPublisherImageSupport {
  schemaVersion: 1;
  kind: 'gcp-ce-publisher-image-support';
  contractSha256: string;
  imageId: string;
  imageIdentitySha256: string;
  sourceImageId: string;
  sourceImageSelfLinkSha256: string;
  originalSourceProjectionSha256: string;
  reportedArchitecture: string | null;
  reportedArchitecturePresence: 'absent' | 'null' | 'reported';
  supportedArchitecture: 'X86_64';
  supportedMachineTypes: string[];
  guide: GcpPublisherGuideFacts;
  byteEquivalenceVerified: false;
  executionAuthorized: false;
  publicationQualified: false;
  supportHash: string;
}
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Publisher image source malformed');
  return value as Row;
}
function numericId(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value) || BigInt(value) > 18446744073709551615n)
    throw new Error('Exact original publisher image uint64 required');
  return value;
}
function imageIdentity(image: Row, profile: GcpPublisherImageContract) {
  const expected = profile.image;
  if (
    numericId(image.id) !== expected.id ||
    image.name !== expected.name ||
    image.selfLink !== expected.selfLink ||
    image.status !== expected.status ||
    fingerprint(image.licenses) !== fingerprint(expected.licenses) ||
    ![undefined, null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(image.architecture as string | null | undefined)
  )
    throw new Error('Original publisher image identity or architecture differs');
  return {
    id: image.id,
    name: image.name,
    selfLink: image.selfLink,
    licenses: image.licenses,
    status: image.status,
    reportedArchitecture: image.architecture ?? null,
  };
}
/** Only rendered publisher statements and the exact current document metadata qualify. */
export async function readGcpPublisherGuideFacts(document: GcpPublisherGuideDocument): Promise<GcpPublisherGuideFacts> {
  const { bytes, lastModified } = document;
  const revision = new Date(lastModified);
  if (!Number.isFinite(revision.getTime()) || revision.toUTCString() !== lastModified)
    throw new Error('Current publisher guidance Last-Modified header malformed');
  if (bytes.length > 4 * 1024 * 1024) throw new Error('Publisher guidance exceeds size limit');
  let html: string;
  try {
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Publisher guidance encoding malformed');
  }
  const cleaned = await new HTMLRewriter()
    .on('script,style,nav,footer,aside', {
      element(element) {
        element.remove();
      },
    })
    .on('p,h1,h2,h3,h4,li,pre,tr,td', {
      element(element) {
        element.after(' ');
      },
    })
    .transform(new Response(html))
    .text();
  const text: string[] = [],
    titles: string[] = [],
    links: string[] = [];
  const article = 'main#content article';
  let articles = 0;
  await new HTMLRewriter()
    .on(article, {
      element() {
        articles++;
      },
      text(chunk) {
        text.push(chunk.text);
      },
    })
    .on(`${article} h1`, {
      text(chunk) {
        titles.push(chunk.text);
      },
    })
    .on(`${article} a[href]`, {
      element(element) {
        const href = element.getAttribute('href');
        if (href?.startsWith('https://downloads.volterra.io/')) links.push(href);
      },
    })
    .transform(new Response(cleaned))
    .text();
  const content = text.join('').replace(/\s+/g, ' ').trim(),
    title = titles.join('').trim();
  const expectedTitle = GCP_PUBLISHER_IMAGE_CONTRACT.guide.title;
  if (
    articles !== 1 ||
    title !== expectedTitle ||
    !content.includes('F5 recommends this method to deploy your CE Site nodes.') ||
    !content.includes('uses the default n2-standard-8 as an example')
  )
    throw new Error('Supported current GCP publisher guidance unavailable');
  const artifacts = [...new Set(links)];
  if (artifacts.length !== 1) throw new Error('Current publisher artifact is missing or ambiguous');
  const artifactUrl = artifacts[0];
  const match =
    /^https:\/\/downloads\.volterra\.io\/releases\/rhel\/9\/x86_64\/images\/securemeshV2\/gcp\/f5xc-ce-(crt-[0-9]{8}-[0-9]{4})-([0-9]+\.[0-9]{4}\.[0-9]+)-([0-9]{14})-multi\.tar\.gz$/.exec(
      artifactUrl,
    );
  const checksums = [
    ...content.matchAll(/validate the integrity of the file using the MD5 checksum ([a-f0-9]{32})\b/g),
  ];
  if (!match || checksums.length !== 1) throw new Error('Exact documented publisher artifact/checksum unavailable');
  return {
    url: GCP_PUBLISHER_IMAGE_CONTRACT.guide.url,
    title,
    version: revision.toISOString().slice(0, 10),
    artifactUrl,
    publisherDeclaredMd5: checksums[0][1],
    softwareVersion: match[1],
    osVersion: match[2],
    buildId: match[3],
    architecture: 'X86_64',
    recommendedDeployment: 'marketplace',
    machineType: 'n2-standard-8',
  };
}
/** The revision is a bound source observation; artifact compatibility remains exact. */
function assertPinnedPublisherGuideFacts(
  value: unknown,
  profile: GcpPublisherImageContract,
): asserts value is GcpPublisherGuideFacts {
  const facts = row(value);
  if (
    typeof facts.version !== 'string' ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(facts.version) ||
    fingerprint({ ...facts, version: profile.guide.version }) !== fingerprint(profile.guide)
  )
    throw new Error('Current documented artifact and original source build differ');
}
function supportBody(
  image: Row,
  profile: GcpPublisherImageContract,
  presence: GcpPublisherImageSupport['reportedArchitecturePresence'],
  guide: GcpPublisherGuideFacts,
) {
  const identity = imageIdentity(image, profile);
  if (!['absent', 'null', 'reported'].includes(presence))
    throw new Error('Original reported architecture presence malformed');
  if ((presence === 'reported') !== (identity.reportedArchitecture !== null))
    throw new Error('Original reported architecture evidence differs');
  return {
    schemaVersion: 1 as const,
    kind: 'gcp-ce-publisher-image-support' as const,
    contractSha256: fingerprint(profile),
    imageId: numericId(image.id),
    imageIdentitySha256: fingerprint(identity),
    sourceImageId: profile.sourceImageId,
    sourceImageSelfLinkSha256: profile.sourceImageSelfLinkSha256,
    originalSourceProjectionSha256: profile.originalSourceProjectionSha256,
    reportedArchitecture: identity.reportedArchitecture as string | null,
    reportedArchitecturePresence: presence,
    supportedArchitecture: 'X86_64' as const,
    supportedMachineTypes: [...profile.supportedMachineTypes],
    guide: structuredClone(guide),
    byteEquivalenceVerified: false as const,
    executionAuthorized: false as const,
    publicationQualified: false as const,
  };
}
/** Source qualification only. This evidence does not submit resources or claim guest/byte acceptance. */
export async function qualifyGcpPublisherImageSupport(
  imageValue: unknown,
  originalSourceValue: unknown,
  document: GcpPublisherGuideDocument,
  profile: GcpPublisherImageContract = GCP_PUBLISHER_IMAGE_CONTRACT,
): Promise<GcpPublisherImageSupport> {
  const image = row(imageValue),
    original = row(originalSourceValue);
  imageIdentity(image, profile);
  if (
    numericId(image.sourceImageId) !== profile.sourceImageId ||
    fingerprint(image.sourceImage) !== profile.sourceImageSelfLinkSha256 ||
    numericId(original.id) !== profile.sourceImageId ||
    original.selfLink !== image.sourceImage ||
    original.status !== 'READY' ||
    ![undefined, null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(
      original.architecture as string | null | undefined,
    )
  )
    throw new Error('Original publisher source image join differs');
  numericId(original.sourceImageId);
  const projection = Object.fromEntries(
    ['id', 'name', 'selfLink', 'sourceImage', 'sourceImageId', 'status'].map((key) => [key, original[key]]),
  );
  if (fingerprint(projection) !== profile.originalSourceProjectionSha256)
    throw new Error('Original publisher source ancestry differs');
  const facts = await readGcpPublisherGuideFacts(document);
  assertPinnedPublisherGuideFacts(facts, profile);
  if (
    original.name !== `f5xc-ce-${facts.softwareVersion}-${facts.buildId}-multi` ||
    typeof original.sourceImage !== 'string' ||
    !original.sourceImage.endsWith(`/images/f5xc-ce-${facts.softwareVersion}-${facts.buildId}`)
  )
    throw new Error('Current documented artifact and original source build differ');
  const presence = image.architecture === undefined ? 'absent' : image.architecture === null ? 'null' : 'reported';
  const body = supportBody(image, profile, presence, facts);
  return { ...body, supportHash: fingerprint(body) };
}
export function verifyGcpPublisherImageSupport(
  value: unknown,
  imageValue: unknown,
  profile: GcpPublisherImageContract = GCP_PUBLISHER_IMAGE_CONTRACT,
): asserts value is GcpPublisherImageSupport {
  const support = row(value),
    image = row(imageValue);
  const guide = support.guide;
  assertPinnedPublisherGuideFacts(guide, profile);
  const body = supportBody(
    image,
    profile,
    support.reportedArchitecturePresence as GcpPublisherImageSupport['reportedArchitecturePresence'],
    guide,
  );
  const expected = { ...body, supportHash: fingerprint(body) };
  if (fingerprint(support) !== fingerprint(expected)) throw new Error('Original publisher support proof differs');
}

/** Stored original intents keep their own evidence. Fresh admission separately
 * verifies the current publisher contract and re-reads the original sources. */
export function assertGcpPublisherImageSupportStructure(
  value: unknown,
  imageValue: unknown,
): asserts value is GcpPublisherImageSupport {
  const support = row(value),
    image = row(imageValue);
  const keys = [
    'schemaVersion',
    'kind',
    'contractSha256',
    'imageId',
    'imageIdentitySha256',
    'sourceImageId',
    'sourceImageSelfLinkSha256',
    'originalSourceProjectionSha256',
    'reportedArchitecture',
    'reportedArchitecturePresence',
    'supportedArchitecture',
    'supportedMachineTypes',
    'guide',
    'byteEquivalenceVerified',
    'executionAuthorized',
    'publicationQualified',
    'supportHash',
  ];
  if (Object.keys(support).length !== keys.length || Object.keys(support).some((key) => !keys.includes(key)))
    throw new Error('Stored publisher support shape differs');
  const { supportHash, ...body } = support;
  const identity = {
    id: image.id,
    name: image.name,
    selfLink: image.selfLink,
    licenses: image.licenses,
    status: image.status,
    reportedArchitecture: image.architecture ?? null,
  };
  const guide = row(support.guide);
  const guideKeys = [
    'url',
    'title',
    'version',
    'artifactUrl',
    'publisherDeclaredMd5',
    'softwareVersion',
    'osVersion',
    'buildId',
    'architecture',
    'recommendedDeployment',
    'machineType',
  ];
  const artifact =
    /^https:\/\/downloads\.volterra\.io\/releases\/rhel\/9\/x86_64\/images\/securemeshV2\/gcp\/f5xc-ce-(crt-[0-9]{8}-[0-9]{4})-([0-9]+\.[0-9]{4}\.[0-9]+)-([0-9]{14})-multi\.tar\.gz$/.exec(
      String(guide.artifactUrl),
    );
  if (
    support.schemaVersion !== 1 ||
    support.kind !== 'gcp-ce-publisher-image-support' ||
    numericId(support.imageId) !== numericId(image.id) ||
    numericId(support.sourceImageId) === support.imageId ||
    support.imageIdentitySha256 !== fingerprint(identity) ||
    support.reportedArchitecture !== identity.reportedArchitecture ||
    !['absent', 'null', 'reported'].includes(String(support.reportedArchitecturePresence)) ||
    (support.reportedArchitecturePresence === 'reported') !== (identity.reportedArchitecture !== null) ||
    ![null, 'ARCHITECTURE_UNSPECIFIED', 'X86_64'].includes(identity.reportedArchitecture as string | null) ||
    support.supportedArchitecture !== 'X86_64' ||
    fingerprint(support.supportedMachineTypes) !== fingerprint(['n2-standard-8']) ||
    support.byteEquivalenceVerified !== false ||
    support.executionAuthorized !== false ||
    support.publicationQualified !== false ||
    [
      'contractSha256',
      'imageIdentitySha256',
      'sourceImageSelfLinkSha256',
      'originalSourceProjectionSha256',
      'supportHash',
    ].some((key) => !/^sha256:[a-f0-9]{64}$/.test(String(support[key]))) ||
    Object.keys(guide).length !== guideKeys.length ||
    Object.keys(guide).some((key) => !guideKeys.includes(key)) ||
    (guide.url !== GCP_PUBLISHER_IMAGE_CONTRACT.guide.url && guide.url !== LEGACY_PUBLISHER_GUIDE_URL) ||
    guide.title !== GCP_PUBLISHER_IMAGE_CONTRACT.guide.title ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(guide.version)) ||
    !/^[a-f0-9]{32}$/.test(String(guide.publisherDeclaredMd5)) ||
    !artifact ||
    artifact[1] !== guide.softwareVersion ||
    artifact[2] !== guide.osVersion ||
    artifact[3] !== guide.buildId ||
    image.name !== `f5xc-ce-${guide.softwareVersion}-multi-byol` ||
    guide.architecture !== 'X86_64' ||
    guide.machineType !== 'n2-standard-8' ||
    guide.recommendedDeployment !== 'marketplace' ||
    supportHash !== fingerprint(body)
  )
    throw new Error('Stored original publisher support differs');
}
export async function fetchGcpPublisherGuide(
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<GcpPublisherGuideDocument> {
  const bounded = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
  bounded.throwIfAborted();
  let url = GCP_PUBLISHER_IMAGE_CONTRACT.guide.url;
  const request = { credentials: 'omit', signal: bounded, headers: { Accept: 'text/html' } } as const;
  let response = await fetcher(url, { ...request, redirect: 'manual' });
  const canonical = `${url}/`;
  const location = response.headers.get('location');
  if (
    response.status === 301 &&
    !response.redirected &&
    (!response.url || response.url === url) &&
    (location === canonical || location === new URL(canonical).pathname)
  ) {
    await response.body?.cancel();
    url = canonical;
    response = await fetcher(url, { ...request, redirect: 'error' });
  }
  const lastModified = response.headers.get('last-modified');
  if (
    !response.ok ||
    response.redirected ||
    !lastModified ||
    !response.body ||
    response.headers.get('content-type')?.split(';')[0].trim() !== 'text/html' ||
    (response.url && response.url !== url)
  ) {
    await response.body?.cancel();
    throw new Error('Current publisher guidance source unavailable');
  }
  const reader = response.body.getReader(),
    parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      bounded.throwIfAborted();
      const { done, value } = await reader.read();
      bounded.throwIfAborted();
      if (done) break;
      size += value.length;
      if (size > 4 * 1024 * 1024) throw new Error('Publisher guidance exceeds size limit');
      parts.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return { bytes: Buffer.concat(parts), lastModified };
}
