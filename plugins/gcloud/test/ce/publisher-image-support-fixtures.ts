import { fingerprint } from '../../src/ce/discovery';
import { GCP_PUBLISHER_IMAGE_CONTRACT } from '../../src/ce/publisher-image-support';

export function publisherFixture() {
  const profile = structuredClone(GCP_PUBLISHER_IMAGE_CONTRACT);
  const source = {
    id: '456',
    name: 'f5xc-ce-crt-20261001-0155-20261106193142-multi',
    selfLink:
      'https://www.googleapis.com/compute/v1/projects/fixture-publisher/global/images/f5xc-ce-crt-20261001-0155-20261106193142-multi',
    sourceImage:
      'https://www.googleapis.com/compute/v1/projects/fixture-publisher/global/images/f5xc-ce-crt-20261001-0155-20261106193142',
    sourceImageId: '789',
    status: 'READY',
  };
  const image = {
    id: '123',
    name: profile.image.name,
    selfLink: profile.image.selfLink,
    licenses: [
      'https://www.googleapis.com/compute/v1/projects/f5-7626-networks-public/global/licenses/fixture-license',
    ],
    status: 'READY',
    architecture: null,
    sourceImage: source.selfLink,
    sourceImageId: source.id,
  };
  profile.image.id = image.id;
  profile.image.licenses = [...image.licenses];
  profile.sourceImageId = source.id;
  profile.sourceImageSelfLinkSha256 = fingerprint(source.selfLink);
  profile.originalSourceProjectionSha256 = fingerprint(source);
  const document =
    '<html><head><title>Ignored fixture title</title></head><body>' +
    '<header><h1>F5 Documentation</h1></header><main id="content"><article>' +
    '<header><h1>Deploy Secure Mesh Site v2 in GCP (ClickOps)</h1></header>' +
    '<p>This section guides you through the procedure to deploy directly from GCP Marketplace using a public image published by F5. F5 recommends this method to deploy your CE Site nodes.</p>' +
    '<details><p>This procedure uses the default <strong>n2-standard-8</strong> as an example for the CE node VM size.</p></details>' +
    '<p>If you need to download the latest image, use this <a href="' +
    profile.guide.artifactUrl +
    '">download link</a>.</p>' +
    '<p>Ensure you validate the integrity of the file using the MD5 checksum ' +
    profile.guide.publisherDeclaredMd5 +
    '.</p>' +
    '</article></main></body></html>';
  const lastModified = new Date(`${profile.guide.version}T12:00:00.000Z`).toUTCString();
  return { profile, image, source, document, lastModified };
}
