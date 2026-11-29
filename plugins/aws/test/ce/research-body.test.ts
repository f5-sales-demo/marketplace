import { describe, expect, it } from 'bun:test';
import { fingerprintObservation } from '../../src/ce/canonical';
import { discoverAwsCompute } from '../../src/ce/discovery';
import { extractAwsResearchDocument } from '../../src/ce/research-document';
import {
  discoveryFixtureCapabilities as capabilities,
  DiscoveryFixtureApi,
  discoveryFixtureFetch,
} from './discovery-fixture';

const URL = 'https://docs.aws.amazon.com/systems-manager/latest/userguide/parameter-store-public-parameters.html';
const article =
  '<h1>Public parameters</h1><p>' +
  'Use the current public parameter namespace. '.repeat(5) +
  '</p><div><code>/aws/service/marketplace/product/latest</code></div>';
async function observe(material: string, chrome: string, api = new DiscoveryFixtureApi()) {
  const fetcher = (async (input: Parameters<typeof fetch>[0]) =>
    String(input) === URL
      ? new Response(
          '<html><head><script>' +
            chrome +
            '</script></head><body><nav>' +
            chrome +
            '</nav><div id="main-col-body">' +
            material +
            '</div><footer>' +
            chrome +
            '</footer></body></html>',
        )
      : discoveryFixtureFetch(input)) as typeof fetch;
  const result = await discoverAwsCompute(
    {
      accountId: '123456789012',
      partition: 'aws',
      deploymentName: 'fixture',
      requiredEnis: 1,
      nodeCount: 1,
      instanceTypes: ['m6i.2xlarge'],
      brownfieldResourceIds: [],
      egressMode: 'elastic-ip',
      routingProfile: 'direct-eni',
      f5Capabilities: capabilities,
    },
    api,
    fetcher,
  );
  return { result, api };
}
describe('official AWS research material', () => {
  it('keeps the execution fingerprint when only page chrome changes', async () => {
    const first = await observe(article, 'first navigation and script revision');
    const second = await observe(article, 'second navigation and script revision');
    expect(fingerprintObservation(first.result, [])).toBe(fingerprintObservation(second.result, []));
  });
  it('keeps substantive document changes in the execution fingerprint', async () => {
    const first = await observe(article, 'same chrome');
    const second = await observe(article.replace('/latest', '/previous'), 'same chrome');
    expect(fingerprintObservation(first.result, [])).not.toBe(fingerprintObservation(second.result, []));
  });
  it('rejects an incomplete article before making cloud calls', async () => {
    const api = new DiscoveryFixtureApi();
    await expect(observe('<h1>not closed', 'broken', api)).rejects.toThrow();
    expect(api.calls).toHaveLength(0);
  });
});

describe('AWS article boundaries', () => {
  it('keeps nested material and links while ignoring outer attributes', () => {
    const body = '<p><a href="/new-guide">Current guidance</a></p><div data-example=">">Nested material</div>';
    expect(
      extractAwsResearchDocument('<html><div id="main-col-body" class="new-theme">' + body + '</div></html>'),
    ).toBe(body);
  });
  it('does not treat comments or script strings as article boundaries', () => {
    const body = '<p>Actual documentation</p>';
    const ignored = `<!-- <div id="main-col-body">comment</div> --><script>const x='<div id="main-col-body">script</div>';</script>`;
    expect(extractAwsResearchDocument('<html>' + ignored + '<div id="main-col-body">' + body + '</div></html>')).toBe(
      body,
    );
  });
  it('rejects missing, truncated, and duplicate article containers', () => {
    for (const body of [
      '<html><body>No article</body></html>',
      '<html><div id="main-col-body">Unclosed',
      '<html><div id="main-col-body">first</div><div id="main-col-body">second</div></html>',
      '<html><div id="main-col-body"><div id="main-col-body">nested duplicate</div></div></html>',
      'A plain successful response is not an AWS HTML document',
    ])
      expect(() => extractAwsResearchDocument(body)).toThrow();
  });
});

describe('current AWS command reference', () => {
  it('extracts only the explicitly selected agreement operation', () => {
    const body = '<h1>search-agreements</h1><div><p>Agreement operation documentation</p></div>';
    expect(
      extractAwsResearchDocument('<html><div id="search-agreements">' + body + '</div></html>', 'search-agreements'),
    ).toBe(body);
    expect(() => extractAwsResearchDocument('<html><div id="search-agreements">' + body + '</div></html>')).toThrow();
  });
});
