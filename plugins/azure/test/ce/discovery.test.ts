import { describe, expect, it, spyOn } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Type } from '@sinclair/typebox';
import type { AzExecApi } from '../../src/az/exec';
import { resolveActionArgs } from '../../src/ce/apply';
import type { AzureCeToolContext } from '../../src/ce/artifacts';
import {
  type AzureComputeDiscoveryInput,
  discoverAzureCompute as discoverAzureComputeWithOfficialResearch,
} from '../../src/ce/discovery';
import type { AzureCeIntent, AzureCePlan } from '../../src/ce/types';
import { createAzureCeApplyTool } from '../../src/tools/azure-ce-apply';
import { createAzureCeDiagnoseTool } from '../../src/tools/azure-ce-diagnose';
import { createAzureCePlanTool } from '../../src/tools/azure-ce-plan';
import { createAzureCeStatusTool } from '../../src/tools/azure-ce-status';
import { createAzureComputeDiscoverTool } from '../../src/tools/azure-compute-discover';

const officialFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  const body = url.includes('/automation-contract.txt')
    ? 'contract_id: f5xc-ce-automation\ncontract_version: v1\ncombined: f5xc-ce-automation/v1\n' +
      'provider-neutral guidance '.repeat(12)
    : 'official guidance '.repeat(20);
  return new Response(body, { status: 200 });
}) as typeof fetch;

function discoverAzureCompute(input: AzureComputeDiscoveryInput, azureApi: AzExecApi) {
  return discoverAzureComputeWithOfficialResearch(input, azureApi, officialFetch);
}

function api(fixtures: Record<string, unknown>, calls: string[] = []): AzExecApi {
  return {
    async exec(_command, args) {
      const key = args.filter((arg) => arg !== '--output' && arg !== 'json').join(' ');
      calls.push(key);
      const value = fixtures[key];
      if (value === undefined && key.startsWith('group show '))
        return { stdout: '', stderr: 'ResourceGroupNotFound', exitCode: 1 };
      if (value === undefined && key.startsWith('vm image show ')) return { stdout: '{}', stderr: '', exitCode: 0 };
      if (value === undefined) return { stdout: '', stderr: `missing fixture: ${key}`, exitCode: 1 };
      return { stdout: JSON.stringify(value), stderr: '', exitCode: 0 };
    },
  };
}

const subscriptionId = '11111111-1111-4111-8111-111111111111';
const baseFixtures: Record<string, unknown> = {
  'account show --subscription 11111111-1111-4111-8111-111111111111': {
    id: subscriptionId,
    tenantId: '22222222-2222-4222-8222-222222222222',
    environmentName: 'AzureCloud',
  },
  'rest --method get --url https://management.azure.com/subscriptions/11111111-1111-4111-8111-111111111111/locations?api-version=2022-12-01':
    {
      value: [
        { name: 'eastus', metadata: { regionType: 'Physical' } },
        { name: 'canadacentral', metadata: { regionType: 'Physical' } },
      ],
    },
  'vm image list-publishers --location canadacentral --subscription 11111111-1111-4111-8111-111111111111': [
    { name: 'Canonical' },
    { name: 'f5-networks' },
  ],
  'vm image list-offers --location canadacentral --publisher f5-networks --subscription 11111111-1111-4111-8111-111111111111':
    [{ name: 'f5-big-ip-best' }, { name: 'f5xc_customer_edge' }],
  'vm image list-skus --location canadacentral --publisher f5-networks --offer f5xc_customer_edge --subscription 11111111-1111-4111-8111-111111111111':
    [
      { name: 'f5-distributed-cloud-customer-edge-internal' },
      { name: 'f5xc-ce-crt-20250701' },
      { name: 'f5xc-ce-crt-20260201' },
    ],
  'vm image list --location canadacentral --publisher f5-networks --offer f5xc_customer_edge --sku f5xc-ce-crt-20260201 --all --subscription 11111111-1111-4111-8111-111111111111':
    [
      {
        publisher: 'f5-networks',
        offer: 'f5xc_customer_edge',
        sku: 'f5xc-ce-crt-20260201',
        version: '20260201.0177.1',
        urn: 'f5-networks:f5xc_customer_edge:f5xc-ce-crt-20260201:20260201.0177.1',
      },
      {
        publisher: 'f5-networks',
        offer: 'f5xc_customer_edge',
        sku: 'f5xc-ce-crt-20260201',
        version: '20260201.0178.1',
        urn: 'f5-networks:f5xc_customer_edge:f5xc-ce-crt-20260201:20260201.0178.1',
      },
    ],
  'vm image terms show --urn f5-networks:f5xc_customer_edge:f5xc-ce-crt-20260201:20260201.0178.1 --subscription 11111111-1111-4111-8111-111111111111':
    { accepted: true, plan: 'f5xc-ce-crt-20260201' },
  'vm image list --publisher f5-networks --offer f5xc-customer-edge --sku f5xc-ce --all --subscription 11111111-1111-4111-8111-111111111111':
    [
      {
        publisher: 'f5-networks',
        offer: 'f5xc-customer-edge',
        sku: 'f5xc-ce',
        version: '2026.08.14',
        urn: 'f5-networks:f5xc-customer-edge:f5xc-ce:2026.08.14',
      },
      {
        publisher: 'f5-networks',
        offer: 'f5xc-customer-edge',
        sku: 'f5xc-ce',
        version: '2026.08.15',
        urn: 'f5-networks:f5xc-customer-edge:f5xc-ce:2026.08.15',
      },
    ],
  'vm image terms show --urn f5-networks:f5xc-customer-edge:f5xc-ce:2026.08.15 --subscription 11111111-1111-4111-8111-111111111111':
    { accepted: true, plan: 'f5xc-ce' },
  'vm list-skus --all --subscription 11111111-1111-4111-8111-111111111111': [
    {
      name: 'Standard_D8s_v5',
      resourceType: 'virtualMachines',
      restrictions: [],
      capabilities: [
        { name: 'MaxNetworkInterfaces', value: '8' },
        { name: 'vCPUs', value: '8' },
        { name: 'MemoryGB', value: '32' },
      ],
      locationInfo: [
        { location: 'eastus', zones: ['1', '2', '3'] },
        { location: 'canadacentral', zones: ['1', '2', '3'] },
      ],
    },
  ],
  'provider show --namespace Microsoft.Network --subscription 11111111-1111-4111-8111-111111111111': {
    resourceTypes: [{ resourceType: 'virtualHubs', locations: ['East US', 'Canada Central'] }],
  },
  'policy state list --subscription 11111111-1111-4111-8111-111111111111': [],
  'resource list --tag xcsh-deployment-id=ce-demo --subscription 11111111-1111-4111-8111-111111111111': [],
  'vm list-usage --location canadacentral --subscription 11111111-1111-4111-8111-111111111111': [
    { name: { value: 'cores' }, currentValue: 4, limit: 32 },
  ],
  'vm list-usage --location eastus --subscription 11111111-1111-4111-8111-111111111111': [
    { name: { value: 'cores' }, currentValue: 31, limit: 32 },
  ],
};

describe('discoverAzureCompute', () => {
  it('fails closed when current official guidance cannot be retrieved', async () => {
    const unavailable = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
    const calls: string[] = [];
    await expect(
      discoverAzureComputeWithOfficialResearch(
        {
          subscriptionId,
          deploymentName: 'ce-demo',
          resourceGroup: 'rg-ce-demo',
          requiredNics: 2,
          nodeCount: 1,
          brownfieldResourceIds: [],
        },
        api(baseFixtures, calls),
        unavailable,
      ),
    ).rejects.toThrow(/Official CE research failed/);
    expect(calls).toEqual([]);
  });

  it('researches the live catalog and compatible VM sizes without guessed identifiers', async () => {
    const calls: string[] = [];
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        requiredNics: 8,
        nodeCount: 3,
        brownfieldResourceIds: [],
      },
      api(baseFixtures, calls),
    );

    expect(result.image).toEqual({
      publisher: 'f5-networks',
      offer: 'f5xc_customer_edge',
      plan: 'f5xc-ce-crt-20260201',
      version: '20260201.0178.1',
      urn: 'f5-networks:f5xc_customer_edge:f5xc-ce-crt-20260201:20260201.0178.1',
      termsAccepted: true,
    });
    expect(result.regions[0].vmSizes[0].name).toBe('Standard_D8s_v5');
    expect(result.research.method).toBe('azure-cli-live');
    expect(result.research.officialSourceRetrieval).toBe('live');
    expect(result.schemaVersion).toBe(2);
    expect(result.research.sharedContract).toMatchObject({
      contractId: 'f5xc-ce-automation',
      contractVersion: 'v1',
    });
    expect(result.research.sharedContract.normalizedSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.research.sourceReceipts).toHaveLength(4);
    expect(result.research.catalogRegion).toBe('canadacentral');
    expect(calls).toContain(
      'vm image list-publishers --location canadacentral --subscription 11111111-1111-4111-8111-111111111111',
    );
    expect(calls).toContain(
      'vm image list-offers --location canadacentral --publisher f5-networks --subscription 11111111-1111-4111-8111-111111111111',
    );
    expect(calls).toContain(
      'vm image list-skus --location canadacentral --publisher f5-networks --offer f5xc_customer_edge --subscription 11111111-1111-4111-8111-111111111111',
    );
  });

  it('pins the newest exact non-latest image and ranks every physical region', async () => {
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        vmSize: 'Standard_D8s_v5',
        requiredNics: 8,
        nodeCount: 3,
        brownfieldResourceIds: [],
      },
      api(baseFixtures),
    );
    expect(result.image.version).toBe('20260201.0178.1');
    expect(result.regions.map((region) => region.name).sort()).toEqual(['canadacentral', 'eastus']);
    expect(result.regions.find((region) => region.name === 'canadacentral')?.eligible).toBe(true);
    expect(result.regions.find((region) => region.name === 'eastus')?.eligible).toBe(false);
    expect(result.regions[0].name).toBe('canadacentral');
  });

  it('records terms, policy, NIC, zone, quota, and Route Server restrictions as reasons', async () => {
    const fixtures = structuredClone(baseFixtures);
    fixtures['policy state list --subscription 11111111-1111-4111-8111-111111111111'] = [
      { complianceState: 'NonCompliant', resourceLocation: 'canadacentral', policyDefinitionAction: 'deny' },
    ];
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        vmSize: 'Standard_D8s_v5',
        requiredNics: 8,
        nodeCount: 3,
        requireRouteServer: true,
        brownfieldResourceIds: [],
      },
      api(fixtures),
    );
    expect(result.regions.find((region) => region.name === 'canadacentral')?.reasons).toContain('policy-deny');
  });

  it('selects a live compatible VM candidate instead of a restricted lower-cost size', async () => {
    const fixtures = structuredClone(baseFixtures);
    const skus = fixtures['vm list-skus --all --subscription 11111111-1111-4111-8111-111111111111'] as Array<
      Record<string, unknown>
    >;
    skus[0].restrictions = [{ restrictionInfo: { locations: ['canadacentral'] } }];
    skus.push({
      name: 'Standard_E8s_v5',
      resourceType: 'virtualMachines',
      restrictions: [],
      capabilities: [
        { name: 'MaxNetworkInterfaces', value: '8' },
        { name: 'vCPUs', value: '8' },
        { name: 'MemoryGB', value: '64' },
      ],
      locationInfo: [{ location: 'canadacentral', zones: ['1', '2', '3'] }],
    });
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        requiredNics: 8,
        nodeCount: 1,
        brownfieldResourceIds: [],
      },
      api(fixtures),
    );
    expect(result.regions[0].name).toBe('canadacentral');
    expect(result.regions[0].vmSizes[0].name).toBe('Standard_E8s_v5');
  });

  it('keeps an otherwise valid HA region eligible when zones require a declared fallback', async () => {
    const fixtures = structuredClone(baseFixtures);
    const skus = fixtures['vm list-skus --all --subscription 11111111-1111-4111-8111-111111111111'] as Array<{
      locationInfo: Array<{ zones: string[] }>;
    }>;
    skus[0].locationInfo[1].zones = ['1'];
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        vmSize: 'Standard_D8s_v5',
        requiredNics: 2,
        nodeCount: 3,
        brownfieldResourceIds: [],
      },
      api(fixtures),
    );
    const canada = result.regions.find((region) => region.name === 'canadacentral');
    expect(canada?.eligible).toBe(true);
    expect(canada?.reasons).toContain('fewer-than-three-zones');
  });

  it('selects the matching regional record when Azure repeats a VM size per location', async () => {
    const fixtures = structuredClone(baseFixtures);
    fixtures['vm list-skus --all --subscription 11111111-1111-4111-8111-111111111111'] = [
      {
        name: 'Standard_D8s_v5',
        resourceType: 'virtualMachines',
        restrictions: [],
        capabilities: [
          { name: 'MaxNetworkInterfaces', value: '8' },
          { name: 'vCPUs', value: '8' },
          { name: 'MemoryGB', value: '32' },
        ],
        locationInfo: [{ location: 'eastus', zones: ['1'] }],
      },
      {
        name: 'Standard_D8s_v5',
        resourceType: 'virtualMachines',
        restrictions: [],
        capabilities: [
          { name: 'MaxNetworkInterfaces', value: '8' },
          { name: 'vCPUs', value: '8' },
          { name: 'MemoryGB', value: '32' },
        ],
        locationInfo: [{ location: 'canadacentral', zones: ['1', '2', '3'] }],
      },
    ];
    const result = await discoverAzureCompute(
      {
        subscriptionId,
        deploymentName: 'ce-demo',
        resourceGroup: 'rg-ce-demo',
        vmSize: 'Standard_D8s_v5',
        requiredNics: 2,
        nodeCount: 1,
        brownfieldResourceIds: [],
      },
      api(fixtures),
    );
    expect(result.regions.find((region) => region.name === 'canadacentral')?.eligible).toBe(true);
  });

  it('rejects latest and resource IDs from another subscription before CLI calls', async () => {
    await expect(
      discoverAzureCompute(
        {
          subscriptionId,
          version: 'latest',
          deploymentName: 'ce-demo',
          resourceGroup: 'rg-ce-demo',
          vmSize: 'Standard_D8s_v5',
          requiredNics: 2,
          nodeCount: 1,
          brownfieldResourceIds: [],
        },
        api(baseFixtures),
      ),
    ).rejects.toThrow(/latest/i);

    await expect(
      discoverAzureCompute(
        {
          subscriptionId,
          deploymentName: 'ce-demo',
          resourceGroup: 'rg-ce-demo',
          vmSize: 'Standard_D8s_v5',
          requiredNics: 2,
          nodeCount: 1,
          brownfieldResourceIds: [
            '/subscriptions/33333333-3333-4333-8333-333333333333/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/vnet',
          ],
        },
        api(baseFixtures),
      ),
    ).rejects.toThrow(/subscription/i);
  });
});

function lifecycleFixture(operation: 'deploy' | 'teardown', brownfield?: AzureCeIntent['brownfield']): AzureCeIntent {
  return {
    schemaVersion: 2,
    operation,
    subscriptionId,
    deploymentName: 'ce-demo',
    siteName: 'ce-demo',
    namespace: 'system',
    resourceGroup: 'rg-ce-demo',
    region: 'canadacentral',
    topology: { ha: false },
    nics: [{ name: 'slo', role: 'slo', subnet: { mode: 'greenfield', cidr: '10.20.0.0/24', name: 'slo' } }],
    egress: { mode: 'public-ip' },
    routing: { mode: 'udr', destinationCidrs: [] },
    securityRules: [],
    image: { publisher: 'f5-networks', offer: 'f5xc_customer_edge', plan: 'f5xc-ce-crt-20260201' },
    vm: { size: 'Standard_D8s_v5' },
    brownfield: brownfield ?? { resourceIds: [], routeChanges: [] },
  };
}

async function runLifecycle(
  intent: AzureCeIntent,
  fixture: AzExecApi,
  run: (ctx: AzureCeToolContext, plan: AzureCePlan) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), 'azure-ce-test-'));
  const evidence = spyOn(globalThis, 'fetch').mockImplementation(officialFetch);
  let seq = 0;
  const files = new Map();
  const ctx = {
    cwd: dir,
    hasUI: true,
    ui: { confirm: async () => true },
    sessionManager: {
      getSessionId: () => basename(dir),
      getArtifactsDir: () => dir,
      async saveArtifact(content: string, tool: string) {
        const id = String(++seq);
        const path = join(dir, `${id}.${tool}.log`);
        await writeFile(path, content, { mode: 0o600 });
        files.set(id, path);
        return id;
      },
      getArtifactPath: async (id: string) => files.get(id) ?? null,
    },
  };
  try {
    const discovery = createAzureComputeDiscoverTool(plugin, () => fixture);
    const result = await discovery.execute(
      'discovery',
      {
        ...intent.image,
        subscriptionId,
        deploymentName: intent.deploymentName,
        resourceGroup: intent.resourceGroup,
        requiredNics: intent.nics.length,
        nodeCount: 1,
        vmSize: intent.vm.size,
        brownfieldResourceIds: intent.brownfield.resourceIds,
      },
      undefined,
      undefined,
      ctx,
    );
    if (result.isError) throw new Error(result.content[0].text);
    const artifact = result.details.artifactId;
    if (!artifact) throw new Error('Missing discovery artifact');
    const planResult = await createAzureCePlanTool(plugin).execute(
      'plan',
      {
        discoveryArtifactId: artifact,
        intent,
      },
      undefined,
      undefined,
      ctx,
    );
    if (planResult.isError) throw new Error(planResult.content[0].text);
    if (!planResult.details.plan) throw new Error(planResult.content[0].text);
    await run(ctx, planResult.details.plan);
  } finally {
    evidence.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
}

const plugin = { typebox: { Type } };
const ok = (stdout: unknown = {}) => ({ stdout: JSON.stringify(stdout), stderr: '', exitCode: 0 });
const notFound = { stdout: '', stderr: '(ResourceNotFound) Resource was not found', exitCode: 1 };

it.each(['command_failed', 'cancelled'] as const)(
  'reconciles a confirmed create after %s and reports only durably checkpointed actions',
  async (failure) => {
    const controller = new AbortController();
    const configured = api(baseFixtures);
    const resources = new Map<string, Record<string, unknown>>();
    const mutations: string[] = [];
    let plan: AzureCePlan | undefined;
    const fixture: AzExecApi = {
      async exec(command, args, options) {
        const isRead = (args[0] === 'group' && args[1] === 'show') || (args[0] === 'resource' && args[1] === 'show');
        if (plan && isRead) {
          const resourceId =
            args[0] === 'group'
              ? plan.actions.find((action) => action.kind === 'resource-group-create')?.resourceId
              : args[args.indexOf('--ids') + 1];
          const resource = resources.get(resourceId ?? '');
          return resource ? ok(resource) : notFound;
        }
        const action = plan?.actions.find(
          (candidate) =>
            candidate.args &&
            JSON.stringify(resolveActionArgs(candidate.args, plan?.planSha256 ?? '')) === JSON.stringify(args),
        );
        if (!action || !plan) return configured.exec(command, args, options);
        mutations.push(action.id);
        if (action.resourceId)
          resources.set(action.resourceId, {
            id: action.resourceId,
            tags: {
              'xcsh-managed-by': 'azure-ce',
              'xcsh-deployment-id': plan.deploymentName,
              'xcsh-plan-sha256': plan.planSha256,
            },
            properties: { provisioningState: 'Succeeded' },
          });
        if (action.kind === 'vnet-create') {
          if (failure === 'cancelled') {
            expect(options?.signal).toBe(controller.signal);
            controller.abort();
            return ok();
          }
          return { stdout: '', stderr: 'private diagnostic fixture', exitCode: 1 };
        }
        return ok();
      },
    };
    await runLifecycle(lifecycleFixture('deploy'), fixture, async (ctx, compiled) => {
      plan = compiled;
      const tool = createAzureCeApplyTool(plugin, () => fixture);
      const input = { planId: plan.planId, planSha256: plan.planSha256 };
      const first = await tool.execute('apply', input, controller.signal, undefined, ctx);
      expect(first.isError).toBe(true);
      expect(first.details.checkpoint).toMatchObject({
        state: 'partial',
        completedActionIds: [plan.actions[0].id],
        inFlightActionId: plan.actions[1].id,
      });
      expect(first.details.failure).toMatchObject({ kind: failure });
      expect(JSON.stringify(first)).not.toContain('private diagnostic fixture');

      const resumed = await tool.execute('resume', input, undefined, undefined, ctx);
      expect(resumed.isError).toBe(true);
      expect(resumed.content[0].text).toContain('just-in-time bootstrap reference');
      expect(resumed.details.checkpoint?.completedActionIds).toContain(plan.actions[1].id);
      expect(mutations.filter((id) => id === plan?.actions[1].id)).toHaveLength(1);
      expect(resumed.details.checkpoint?.inFlightActionId).toBeNull();
    });
  },
);

it('surfaces an in-flight unconfirmed child operation through status and passive diagnosis', async () => {
  const configured = api(baseFixtures);
  const controller = new AbortController();
  const mutations: string[] = [];
  let plan: AzureCePlan | undefined;
  const fixture: AzExecApi = {
    async exec(command, args, options) {
      if (args[0] === 'resource' && args[1] === 'show') return notFound;
      if (args[0] === 'resource' && args[1] === 'list' && args.includes('--resource-group')) return ok([]);
      if (args[0] === 'vm' && args[1] === 'list') return ok([]);
      if (args[0] === 'vm' && ['get-instance-view', 'boot-diagnostics'].includes(args[1])) return ok({});
      if (
        args[0] === 'network' &&
        args[1] === 'nic' &&
        ['list-effective-nsg', 'show-effective-route-table'].includes(args[2])
      )
        return ok([]);
      const action = plan?.actions.find(
        (candidate) =>
          candidate.args &&
          JSON.stringify(resolveActionArgs(candidate.args, plan?.planSha256 ?? '')) === JSON.stringify(args),
      );
      if (!action) return configured.exec(command, args, options);
      mutations.push(action.id);
      if (action.kind === 'subnet-create') controller.abort();
      return ok();
    },
  };
  await runLifecycle(lifecycleFixture('deploy'), fixture, async (ctx, compiled) => {
    plan = compiled;
    const tool = createAzureCeApplyTool(plugin, () => fixture);
    const input = { planId: plan.planId, planSha256: plan.planSha256 };
    const interrupted = await tool.execute('apply', input, controller.signal, undefined, ctx);
    const actionId = interrupted.details.checkpoint?.inFlightActionId;
    expect(actionId).toBe(plan.actions.find((action) => action.kind === 'subnet-create')?.id);

    const resume = await tool.execute('resume', input, undefined, undefined, ctx);
    expect(resume.details.failure).toMatchObject({ kind: 'ambiguous', nextStep: 'diagnose' });
    expect(mutations.filter((id) => id === actionId)).toHaveLength(1);
    const status = await createAzureCeStatusTool(plugin, () => fixture).execute(
      'status',
      input,
      undefined,
      undefined,
      ctx,
    );
    expect(status.details.evidence?.checkpoint).toMatchObject({ inFlightActionId: actionId, state: 'partial' });
    const diagnosis = await createAzureCeDiagnoseTool(plugin, () => fixture).execute(
      'diagnose',
      { ...input, mode: 'passive' },
      undefined,
      undefined,
      ctx,
    );
    expect(diagnosis.details.checkpoint).toMatchObject({ inFlightActionId: actionId });
    expect(diagnosis.details.diagnostics).toHaveLength(4);
  });
});

it('plans teardown from the original deployment and verifies brownfield restoration before deleting owned resources', async () => {
  const scope = `/subscriptions/${subscriptionId}/resourceGroups/rg-workload/providers/Microsoft.Network`;
  const routeTableId = `${scope}/routeTables/workload-rt`.toLowerCase();
  const subnetId = `${scope}/virtualNetworks/workload/subnets/subnet`.toLowerCase();
  const brownfield = {
    resourceIds: [routeTableId, subnetId],
    routeChanges: [{ routeTableId, subnetId, routeName: 'to-ce', destinationCidr: '10.30.0.0/16' }],
  };
  const deploy = lifecycleFixture('deploy', brownfield);
  const configured = api(baseFixtures);
  const existingRoute = { name: 'keep', properties: { addressPrefix: '10.40.0.0/16', nextHopType: 'VnetLocal' } };
  const ceRoute = {
    name: 'to-ce',
    properties: { addressPrefix: '10.30.0.0/16', nextHopType: 'VirtualAppliance', nextHopIpAddress: '192.0.2.12' },
  };
  const owned =
    `/subscriptions/${subscriptionId}/resourceGroups/rg-ce-demo/providers/Microsoft.Network/publicIPAddresses/ce-demo-1-pip`.toLowerCase();
  let routes = [existingRoute];
  let attached: { id: string } | null = null;
  let deployed: AzureCePlan | undefined;
  let ownedDeleted = false;
  const mutations: string[] = [];
  const fixture: AzExecApi = {
    async exec(command, args, options) {
      if (args[0] === 'resource' && args[1] === 'show') {
        const id = args[args.indexOf('--ids') + 1];
        if (id === routeTableId) return ok({ id, type: 'Microsoft.Network/routeTables', properties: { routes } });
        if (id === subnetId)
          return ok({ id, type: 'Microsoft.Network/virtualNetworks/subnets', properties: { routeTable: attached } });
        if (id === owned && deployed && !ownedDeleted) return ok(ownedResource(deployed));
        return notFound;
      }
      if (args[0] === 'resource' && args[1] === 'list' && deployed)
        return ok(ownedDeleted ? [] : [ownedResource(deployed)]);
      if (args.slice(0, 4).join(' ') === 'network route-table route delete') {
        routes = routes.filter((route) => route.name !== 'to-ce');
        mutations.push('route');
        return ok();
      }
      if (args.slice(0, 4).join(' ') === 'network vnet subnet update') {
        expect(args).toContain('--remove');
        attached = null;
        mutations.push('subnet');
        return ok();
      }
      if (args[0] === 'resource' && args[1] === 'delete') {
        expect(args).toContain(owned);
        expect(routes).toEqual([existingRoute]);
        expect(attached).toBeNull();
        ownedDeleted = true;
        mutations.push('owned');
        return ok();
      }
      return configured.exec(command, args, options);
    },
  };
  function ownedResource(plan: AzureCePlan) {
    return {
      id: owned,
      tags: {
        'xcsh-managed-by': 'azure-ce',
        'xcsh-deployment-id': plan.deploymentName,
        'xcsh-plan-sha256': plan.planSha256,
      },
      properties: { provisioningState: 'Succeeded' },
    };
  }

  await runLifecycle(deploy, fixture, async (ctx, plan) => {
    deployed = plan;
    routes = [...routes, ceRoute];
    attached = { id: routeTableId };
    const discovery = await createAzureComputeDiscoverTool(plugin, () => fixture).execute(
      'observe',
      {
        ...deploy.image,
        subscriptionId,
        deploymentName: deploy.deploymentName,
        resourceGroup: deploy.resourceGroup,
        requiredNics: 1,
        nodeCount: 1,
        brownfieldResourceIds: brownfield.resourceIds,
        vmSize: deploy.vm.size,
      },
      undefined,
      undefined,
      ctx,
    );
    const discoveryArtifactId = discovery.details.artifactId;
    if (!discoveryArtifactId) throw new Error(discovery.content[0].text);
    const teardown = await createAzureCePlanTool(plugin).execute(
      'plan',
      {
        discoveryArtifactId,
        intent: lifecycleFixture('teardown', brownfield),
      },
      undefined,
      undefined,
      ctx,
    );
    const compiled = teardown.details.plan;
    if (!compiled) throw new Error(teardown.content[0].text);
    expect(compiled.rollback).toEqual(plan.rollback);
    const applied = await createAzureCeApplyTool(plugin, () => fixture).execute(
      'teardown',
      {
        planId: compiled.planId,
        planSha256: compiled.planSha256,
      },
      undefined,
      undefined,
      ctx,
    );
    if (applied.isError) throw new Error(applied.content[0].text);
    expect(applied.details.checkpoint?.state).toBe('complete');
    expect(mutations).toEqual(['route', 'subnet', 'owned']);
  });
});
