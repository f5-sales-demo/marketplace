import { describe, expect, it } from 'bun:test';
import { canonicalSha256 } from '../../src/ce/canonical';
import { discoverAwsCompute, extractF5AwsGuideDocument, isF5Smsv2TgwConnectDocumented } from '../../src/ce/discovery';
import { AWS_CE_SSM_PARAMETER } from '../../src/ce/types';

import { FixtureApi, fetcher } from './fixtures';

const capabilities = {
  smsv2ContractVersion: 'v2' as const,
  supportedProviders: ['aws' as const],
  bootstrapDrivers: ['console' as const],
  providerNetworkingProfiles: { aws: ['direct-eni', 'nlb-ingress', 'tgw-static'] },
  awsSmsv2TgwConnect: { supported: false, schemaVersion: null },
};

describe('discoverAwsCompute', () => {
  it('ignores ancillary HTML references when checking the F5 TGW Connect release gate', () => {
    const compiledSource = `${'Secure Mesh Site v2 AWS guide. '.repeat(8)}No supported TGW Connect schema is documented.`;
    const payload = JSON.stringify({ props: { pageProps: { docData: { compiledSource } } } });
    const html = `<html><body>Transit Gateway Connect GRE BGP legacy navigation<script id="__NEXT_DATA__" type="application/json">${payload}</script></body></html>`;
    const extracted = extractF5AwsGuideDocument(html);
    expect(extracted).toBe(compiledSource);
    expect(isF5Smsv2TgwConnectDocumented(extracted)).toBe(false);
  });

  it('retrieves current sources, authenticates, and ranks every region deterministically', async () => {
    const api = new FixtureApi();
    const observation = await discoverAwsCompute(
      {
        accountId: '123456789012',
        partition: 'aws',
        deploymentName: 'fixture',
        requiredEnis: 8,
        nodeCount: 3,
        instanceTypes: ['m6i.2xlarge'],
        brownfieldResourceIds: [],
        egressMode: 'elastic-ip',
        routingProfile: 'nlb-ingress',
        f5Capabilities: capabilities,
      },
      api,
      fetcher as typeof fetch,
    );
    expect(observation.regions.map((region) => region.name)).toEqual(['us-east-1', 'us-west-2']);
    expect(observation.regions[0].ami?.ssmParameter).toBe(AWS_CE_SSM_PARAMETER);
    expect(observation.regions[0].ami?.ssmVersion).toBe(12);
    expect(observation.regions[0].networkQuotas.length).toBeGreaterThan(0);
    expect(observation.regions[1].reasons).toEqual(['region-disabled']);
    expect(observation.agreement.active).toBe(true);
    expect(observation.f5CapabilitiesSha256).toBe(canonicalSha256(capabilities));
    expect(observation.research.sourceReceipts.length).toBeGreaterThan(6);
    expect(observation.research.f5AwsGuide.tgwConnectDocumented).toBe(false);
    expect(api.calls.filter((args) => args.includes('us-west-2'))).toHaveLength(0);
    expect(api.calls.find((args) => args[0] === 'marketplace-agreement')?.join(' ')).toContain('AgreementType');
  });

  it('includes an eight-ENI instance size in default discovery', async () => {
    const api = new FixtureApi();
    const observation = await discoverAwsCompute(
      {
        accountId: '123456789012',
        partition: 'aws',
        deploymentName: 'fixture',
        requiredEnis: 8,
        nodeCount: 1,
        brownfieldResourceIds: [],
        egressMode: 'elastic-ip',
        routingProfile: 'direct-eni',
        f5Capabilities: capabilities,
      },
      api,
      fetcher as typeof fetch,
    );
    const instanceArgs = api.calls.find((args) => args[0] === 'ec2' && args[1] === 'describe-instance-types');
    expect(instanceArgs).toContain('m6i.4xlarge');
    expect(observation.regions[0].instanceTypes[0]?.name).toBe('m6i.4xlarge');
    expect(observation.regions[0].reasons).toEqual([]);
  });

  it('uses the public Marketplace AMI flag when its seller-owned launchPermission attribute is unreadable', async () => {
    const observation = await discoverAwsCompute(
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
      new FixtureApi(true),
      fetcher as typeof fetch,
    );
    expect(observation.regions[0].ami?.launchPermission).toBe(true);
    expect(observation.regions[0].eligible).toBe(true);
  });

  it('fails before cloud calls when the canonical contract identity is invalid', async () => {
    const api = new FixtureApi();
    const invalid = (() => Promise.resolve(new Response('invalid '.repeat(30), { status: 200 }))) as typeof fetch;
    await expect(
      discoverAwsCompute(
        {
          accountId: '123456789012',
          partition: 'aws',
          deploymentName: 'fixture',
          requiredEnis: 1,
          nodeCount: 1,
          brownfieldResourceIds: [],
          f5Capabilities: capabilities,
        },
        api,
        invalid,
      ),
    ).rejects.toThrow(/f5xc-ce-automation\/v1/);
    expect(api.calls).toHaveLength(0);
  });
});
