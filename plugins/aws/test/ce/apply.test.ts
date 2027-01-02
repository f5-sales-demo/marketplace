import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Type } from '@sinclair/typebox';
import type { AwsExecApi } from '../../src/aws/exec';
import { assertAwsApplyAllowed, assertAwsObservationFresh, executeAwsCeApply } from '../../src/ce/apply';
import type { AwsCeSessionManager, AwsCeToolContext } from '../../src/ce/artifacts';
import { loadAwsCheckpoint, saveAwsPlan } from '../../src/ce/artifacts';
import { canonicalSha256 } from '../../src/ce/canonical';
import { discoverAwsCompute } from '../../src/ce/discovery';
import { compileAwsCePlan } from '../../src/ce/planner';
import type { AwsCeIntent, AwsCeObservation } from '../../src/ce/types';
import {
  AWS_CE_F5_GUIDE_URL,
  AWS_CE_MARKETPLACE_PRODUCT_ID,
  AWS_CE_MIN_UPGRADE_SAFE_ROOT_VOLUME_GIB,
  AWS_CE_SHARED_CONTRACT_URL,
  AWS_CE_SSM_PARAMETER,
} from '../../src/ce/types';
import { createAwsCeDiagnoseTool } from '../../src/tools/aws-ce-diagnose';
import { createAwsCeStatusTool } from '../../src/tools/aws-ce-status';
import { FixtureApi, fetcher } from './fixtures';

const intent: AwsCeIntent = {
  schemaVersion: 1,
  operation: 'deploy',
  accountId: '123456789012',
  partition: 'aws',
  region: 'us-east-1',
  deploymentName: 'ce-demo',
  siteName: 'ce-demo',
  namespace: 'system',
  topology: { nodeCount: 1 },
  vpc: { mode: 'greenfield', cidr: '10.0.0.0/16' },
  interfaces: [
    {
      index: 0,
      role: 'slo',
      vrf: 'default',
      subnets: [{ availabilityZone: 'us-east-1a', cidr: '10.0.0.0/24' }],
      addressing: { mode: 'dhcp' },
    },
  ],
  egress: { mode: 'elastic-ip' },
  routing: { profile: 'direct-eni', destinationCidrs: [], associations: [], propagations: [] },
  image: { productId: AWS_CE_MARKETPLACE_PRODUCT_ID, amiId: 'ami-0123456789abcdef0' },
  instance: { type: 'm6i.2xlarge', diskGiB: AWS_CE_MIN_UPGRADE_SAFE_ROOT_VOLUME_GIB },
  securityGroups: [],
  routes: [],
  brownfield: { resourceIds: [], routeTableIds: [], transitGatewayRouteTableIds: [] },
};
const capabilities = {
  smsv2ContractVersion: 'v2' as const,
  supportedProviders: ['aws' as const],
  bootstrapDrivers: ['console' as const],
  providerNetworkingProfiles: { aws: ['direct-eni'] },
  awsSmsv2TgwConnect: { supported: false, schemaVersion: null },
};
const observation: AwsCeObservation = {
  schemaVersion: 1,
  identity: { accountId: '123456789012', partition: 'aws', arn: 'arn:aws:iam::123456789012:role/example' },
  agreement: { productId: AWS_CE_MARKETPLACE_PRODUCT_ID, active: true, agreementIds: ['agreement'] },
  resources: [],
  ownershipPlanSha256s: [],
  f5Capabilities: capabilities,
  f5CapabilitiesSha256: canonicalSha256(capabilities),
  regions: [
    {
      name: 'us-east-1',
      optInStatus: 'opt-in-not-required',
      enabled: true,
      rank: 1,
      eligible: true,
      reasons: [],
      ami: {
        id: 'ami-0123456789abcdef0',
        ssmParameter: AWS_CE_SSM_PARAMETER,
        ssmVersion: 1,
        ownerAlias: 'aws-marketplace',
        ownerId: '679593333241',
        productCodes: ['code'],
        architecture: 'x86_64',
        creationDate: '2026-08-01',
        state: 'available',
        rootDeviceName: '/dev/sda1',
        rootVolumeGiB: 80,
        launchPermission: true,
        allowedByPolicy: true,
      },
      instanceTypes: [
        {
          name: 'm6i.2xlarge',
          vCpus: 8,
          memoryMiB: 32768,
          maxEnis: 8,
          ipv4PerEni: 30,
          availabilityZones: ['us-east-1a'],
          supported: true,
          reasons: [],
        },
      ],
      vcpuQuota: 64,
      networkQuotas: [],
      transitGatewaySupported: true,
      brownfieldProximity: 0,
    },
  ],
  research: {
    method: 'aws-cli-live',
    officialSourceRetrieval: 'live',
    commands: [
      'aws sts get-caller-identity',
      'aws ec2 describe-regions --all-regions',
      `aws ssm get-parameter --name ${AWS_CE_SSM_PARAMETER}`,
      'aws ec2 describe-images',
      'aws ec2 describe-image-attribute',
      'aws ec2 get-allowed-images-settings',
      'aws ec2 describe-instance-types',
      'aws ec2 describe-instance-type-offerings',
      'aws service-quotas get-service-quota',
      'aws service-quotas list-service-quotas',
      'aws marketplace-agreement search-agreements',
    ],
    officialSources: [AWS_CE_F5_GUIDE_URL],
    sourceReceipts: [
      { url: AWS_CE_SHARED_CONTRACT_URL, normalizedSha256: '1'.repeat(64) },
      { url: AWS_CE_F5_GUIDE_URL, normalizedSha256: '2'.repeat(64) },
    ],
    sharedContract: {
      url: AWS_CE_SHARED_CONTRACT_URL,
      contractId: 'f5xc-ce-automation',
      contractVersion: 'v1',
      normalizedSha256: '1'.repeat(64),
    },
    f5AwsGuide: { url: AWS_CE_F5_GUIDE_URL, normalizedSha256: '2'.repeat(64), tgwConnectDocumented: false },
  },
};

describe('AWS CE apply protections', () => {
  const plan = compileAwsCePlan(intent, observation);
  it('rejects changed source/capability observations before mutation', () => {
    const changed = structuredClone(observation);
    changed.research.sharedContract.normalizedSha256 = '3'.repeat(64);
    expect(() => assertAwsObservationFresh(plan, changed)).toThrow(/stale/i);
  });
  it('requires exact identity and provider-neutral headless gates', () => {
    expect(() =>
      assertAwsApplyAllowed(plan, { planId: plan.planId, planSha256: '0'.repeat(64), hasUI: true, env: {} }),
    ).toThrow(/hash/i);
    expect(() =>
      assertAwsApplyAllowed(plan, { planId: plan.planId, planSha256: plan.planSha256, hasUI: false, env: {} }),
    ).toThrow(/XCSH_CE_HEADLESS/);
  });
});

async function withPersistentFixture(testCase: (ctx: AwsCeToolContext) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'aws-ce-apply-test-'));
  let artifactId = 8;
  const session: AwsCeSessionManager = {
    getSessionId: () => directory,
    getArtifactsDir: () => directory,
    async saveArtifact(content, type) {
      const id = String(artifactId++);
      await writeFile(join(directory, `${id}.${type}.log`), content);
      return id;
    },
    async getArtifactPath() {
      return null;
    },
  };
  try {
    await testCase({ cwd: directory, hasUI: true, ui: { confirm: async () => true }, sessionManager: session });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it('an interrupted, tagged VPC is recovered through a fresh read without replaying creation', async () => {
  await withPersistentFixture(async (ctx) => {
    const session = ctx.sessionManager;
    const fixture = new FixtureApi();
    const api: AwsExecApi = {
      async exec(command, args, options) {
        const operation = args.slice(0, 2).join(' ');
        if (operation === 'ec2 create-vpc') {
          vpc = {
            VpcId: 'vpc-0123456789abcdef0',
            OwnerId: '123456789012',
            CidrBlock: '10.0.0.0/16',
            State: 'available',
            Tags: Object.entries({
              'xcsh-managed-by': 'aws-ce',
              'xcsh-deployment-id': 'ce-demo',
              'xcsh-plan-sha256': plan.planSha256,
            }).map(([Key, Value]) => ({ Key, Value })),
          };
          effects.push(operation);
          expect(options?.signal).toBe(first.signal);
          first.abort(reason);
          return { stdout: '', stderr: '', exitCode: 143 };
        }
        if (operation === 'ec2 create-subnet') {
          expect(args).toContain(vpc?.VpcId);
          effects.push(operation);
          return { stdout: '', stderr: 'AccessDenied', exitCode: 1 };
        }
        if (operation === 'ec2 describe-vpcs')
          return { stdout: JSON.stringify({ Vpcs: vpc ? [vpc] : [] }), stderr: '', exitCode: 0 };
        if (
          [
            'ec2 describe-instances',
            'ec2 describe-network-interfaces',
            'ec2 describe-instance-status',
            'ec2 describe-route-tables',
          ].includes(operation)
        )
          return { stdout: '{}', stderr: '', exitCode: 0 };
        return fixture.exec(command, args);
      },
    };
    let vpc:
      | { VpcId: string; OwnerId: string; CidrBlock: string; State: string; Tags: { Key: string; Value: string }[] }
      | undefined;
    const effects: string[] = [];
    const first = new AbortController();
    const reason = new Error('fixture user cancellation');
    const observed = await discoverAwsCompute(
      {
        accountId: intent.accountId,
        partition: intent.partition,
        deploymentName: intent.deploymentName,
        requiredEnis: 1,
        nodeCount: 1,
        instanceTypes: [intent.instance.type],
        brownfieldResourceIds: [],
        resourceRegion: intent.region,
        egressMode: intent.egress.mode,
        routingProfile: intent.routing.profile,
        f5Capabilities: capabilities,
      },
      api,
      fetcher as typeof fetch,
    );
    const plan = compileAwsCePlan(intent, observed);
    const input = { planId: plan.planId, planSha256: plan.planSha256, f5Capabilities: capabilities };
    await saveAwsPlan(session, plan, observed);
    await expect(executeAwsCeApply(input, ctx, api, fetcher as typeof fetch, first.signal)).rejects.toBe(reason);
    expect(await loadAwsCheckpoint(session, plan.planId, plan.planSha256)).toMatchObject({
      state: 'partial',
      pendingActionId: plan.actions[0].id,
      completedActionIds: [],
    });
    const pi = { typebox: { Type } };
    const status = await createAwsCeStatusTool(pi, () => api).execute('fixture', input, undefined, undefined, ctx);
    const diagnose = await createAwsCeDiagnoseTool(pi, () => api).execute(
      'fixture',
      { ...input, mode: 'passive' },
      undefined,
      undefined,
      ctx,
    );
    expect(status.isError).not.toBe(true);
    expect(diagnose.isError).not.toBe(true);
    expect(effects).toEqual(['ec2 create-vpc']);
    await expect(executeAwsCeApply(input, ctx, api, fetcher as typeof fetch)).rejects.toThrow('AccessDenied');
    expect(effects).toEqual(['ec2 create-vpc', 'ec2 create-subnet']);
    expect(await loadAwsCheckpoint(session, plan.planId, plan.planSha256)).toMatchObject({
      state: 'partial',
      pendingActionId: plan.actions[1].id,
      completedActionIds: [plan.actions[0].id],
      resolvedValues: { __VPC_ID__: vpc?.VpcId },
    });
  });
});

it('checkpoints an acknowledged brownfield restore after cancellation and deletes only the owned fixture on resume', async () => {
  await withPersistentFixture(async (ctx) => {
    const instance = 'i-0123456789abcdef0';
    const routeTable = 'rtb-0123456789abcdef0';
    const destination = '10.200.0.0/16';
    const previousTarget = 'nat-0123456789abcdef0';
    const ownerDigest = 'f'.repeat(64);
    const restore = { DestinationCidrBlock: destination, NatGatewayId: previousTarget };
    const unrelated = { DestinationCidrBlock: '10.0.0.0/16', GatewayId: 'local' };
    let route = { DestinationCidrBlock: destination, NetworkInterfaceId: 'eni-0123456789abcdef0' } as
      | typeof restore
      | { DestinationCidrBlock: string; NetworkInterfaceId: string };
    let instanceExists = true;
    const cancelled = new AbortController();
    const reason = new Error('fixture cancelled after acknowledged restore');
    const effects: string[] = [];
    const fixture = new FixtureApi();
    const success = (value: unknown) => ({ stdout: JSON.stringify(value), stderr: '', exitCode: 0 });
    const api: AwsExecApi = {
      async exec(command, args, options) {
        const operation = args.slice(0, 2).join(' ');
        switch (operation) {
          case 'ec2 describe-route-tables':
            return success({ RouteTables: [{ RouteTableId: routeTable, Routes: [unrelated, route] }] });
          case 'ec2 describe-instances':
            if (!instanceExists) return { stdout: '', stderr: 'InvalidInstanceID.NotFound', exitCode: 1 };
            return success({
              Reservations: [
                {
                  Instances: [
                    {
                      InstanceId: instance,
                      Tags: [
                        { Key: 'xcsh-managed-by', Value: 'aws-ce' },
                        { Key: 'xcsh-deployment-id', Value: intent.deploymentName },
                        { Key: 'xcsh-plan-sha256', Value: ownerDigest },
                        { Key: 'xcsh-node-index', Value: '1' },
                      ],
                    },
                  ],
                },
              ],
            });
          case 'ec2 replace-route':
            expect(args).toEqual(expect.arrayContaining([routeTable, destination, '--nat-gateway-id', previousTarget]));
            expect(options?.signal).toBe(cancelled.signal);
            effects.push(operation);
            route = restore;
            cancelled.abort(reason);
            return success({});
          case 'ec2 terminate-instances':
            expect(args).toEqual(expect.arrayContaining(['--instance-ids', instance, '--region', intent.region]));
            effects.push(operation);
            instanceExists = false;
            return success({});
          default:
            return fixture.exec(command, args);
        }
      },
    };
    const initial = await discoverAwsCompute(
      {
        accountId: intent.accountId,
        partition: intent.partition,
        deploymentName: intent.deploymentName,
        requiredEnis: 1,
        nodeCount: 1,
        instanceTypes: [intent.instance.type],
        brownfieldResourceIds: [routeTable],
        observedOwnedResourceIds: [instance],
        ownedPlanSha256s: [ownerDigest],
        resourceRegion: intent.region,
        egressMode: intent.egress.mode,
        routingProfile: intent.routing.profile,
        f5Capabilities: capabilities,
      },
      api,
      fetcher as typeof fetch,
    );
    const teardown = compileAwsCePlan(
      {
        ...intent,
        operation: 'teardown',
        routes: [{ routeTableId: routeTable, destinationCidr: destination }],
        brownfield: { ...intent.brownfield, routeTableIds: [routeTable] },
      },
      initial,
      [{ id: routeTable, before: { RouteTables: [{ Routes: [unrelated, restore] }] } }],
    );
    const input = { planId: teardown.planId, planSha256: teardown.planSha256, f5Capabilities: capabilities };
    await saveAwsPlan(ctx.sessionManager, teardown, initial);
    await expect(executeAwsCeApply(input, ctx, api, fetcher as typeof fetch, cancelled.signal)).rejects.toBe(reason);
    expect(effects).toEqual(['ec2 replace-route']);
    expect(await loadAwsCheckpoint(ctx.sessionManager, teardown.planId, teardown.planSha256)).toMatchObject({
      state: 'partial',
      completedActionIds: [teardown.actions[0].id],
    });
    const resumed = await executeAwsCeApply(input, ctx, api, fetcher as typeof fetch);
    expect(effects).toEqual(['ec2 replace-route', 'ec2 terminate-instances']);
    expect(route).toEqual(restore);
    expect(instanceExists).toBe(false);
    expect(resumed.checkpoint.state).toBe('complete');
  });
});
