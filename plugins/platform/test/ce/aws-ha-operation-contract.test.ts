import { expect, test } from 'bun:test';
import { VerifiedCeContract } from '../../src/ce/verified-contract';
import { resolveCeSchemaFixture } from '../fixtures/resolve-schema-fixture';
import baseContract from '../fixtures/smsv2-contract-v7.json';
import schemaCompact from '../fixtures/smsv2-create-schema.json';

const schema = resolveCeSchemaFixture(schemaCompact);
type Operation = 'creation' | 'replacement' | 'lifecycle';

interface HaEntry {
  availability: string;
  operation: string;
  scope: {
    site_count: number;
    node_count: number;
    interface_count: number;
    interface_roles: string[];
    interface_role_cardinality: string;
  };
  qualification: { status: string; profile: string; source_commit: string; evidence_receipt_sha256?: string };
}
interface AwsProviderFixture {
  node_configuration: { availability: string; invariants: { ha: string; node_count: number; interface_count: number } };
  ha_operations: Record<string, HaEntry>;
}
interface ContractFixture extends Record<string, unknown> {
  providers: { aws: AwsProviderFixture };
}
type FixtureConstructor = new (
  commit: string,
  fingerprint: string,
  contract: ContractFixture,
  schemas: Record<string, unknown>,
  networking: undefined,
  publication: 'published-release',
) => VerifiedCeContract;

function data(operations: Operation[] = []) {
  const value = structuredClone(baseContract) as unknown as ContractFixture;
  value.providers.aws.node_configuration = {
    availability: 'evidence_backed',
    invariants: { ha: 'disabled', node_count: 1, interface_count: 2 },
  };
  value.providers.aws.ha_operations = Object.fromEntries(
    operations.map((operation) => [
      operation,
      {
        availability: 'evidence_backed',
        operation,
        scope: {
          site_count: 1,
          node_count: 3,
          interface_count: 6,
          interface_roles: ['slo', 'sli'],
          interface_role_cardinality: 'exactly_one_each_per_node',
        },
        qualification: {
          status: 'qualified',
          profile: `aws-ha-${operation}`,
          source_commit: 'b'.repeat(40),
          evidence_receipt_sha256: 'c'.repeat(64),
        },
      },
    ]),
  );
  return value;
}
function contract(value: ContractFixture) {
  const Constructor = VerifiedCeContract as unknown as FixtureConstructor;
  return new Constructor(
    schema.provenance.commit,
    `sha256:${'f'.repeat(64)}`,
    value,
    schema.schemas,
    undefined,
    'published-release',
  ) as VerifiedCeContract;
}
function requireOperation(value: VerifiedCeContract, operation: Operation) {
  return value.requireAwsHaOperation(operation);
}

test('widening only the single-node rebuild invariant never qualifies HA', () => {
  const value = data();
  value.providers.aws.node_configuration.invariants.ha = 'enabled';
  value.providers.aws.node_configuration.invariants.node_count = 3;
  expect(() => requireOperation(contract(value), 'creation')).toThrow();
});
test('separate qualified creation retains the single-node rebuild scope', () => {
  const value = data(['creation']);
  expect(() => requireOperation(contract(value), 'creation')).not.toThrow();
  expect(value.providers.aws.node_configuration.invariants).toEqual({
    ha: 'disabled',
    node_count: 1,
    interface_count: 2,
  });
  for (const operation of ['replacement', 'lifecycle'] as const)
    expect(() => requireOperation(contract(value), operation)).toThrow();
});
test('each HA operation requires its own qualified scope and provenance', () => {
  for (const operation of ['creation', 'replacement', 'lifecycle'] as const) {
    expect(() => requireOperation(contract(data([operation])), operation)).not.toThrow();
    for (const edit of [
      (entry: HaEntry) => {
        entry.availability = 'unavailable';
      },
      (entry: HaEntry) => {
        entry.operation = operation === 'creation' ? 'replacement' : 'creation';
      },
      (entry: HaEntry) => {
        entry.scope.interface_count = 5;
      },
      (entry: HaEntry) => {
        entry.scope.node_count = 1;
      },
      (entry: HaEntry) => {
        entry.scope.interface_roles = ['slo', 'slo'];
      },
      (entry: HaEntry) => {
        entry.qualification.status = 'pending';
      },
      (entry: HaEntry) => {
        delete entry.qualification.evidence_receipt_sha256;
      },
      (entry: HaEntry) => {
        entry.qualification.profile = 'aws-single-node';
      },
    ]) {
      const value = data([operation]);
      edit(value.providers.aws.ha_operations[operation]);
      expect(() => requireOperation(contract(value), operation)).toThrow();
    }
  }
});
test('caller-visible provider objects cannot mutate verified authorization', () => {
  const value = contract(data());
  (value.provider('aws') as unknown as AwsProviderFixture).node_configuration.invariants.node_count = 3;
  expect((value.provider('aws') as unknown as AwsProviderFixture).node_configuration.invariants.node_count).toBe(1);
});
test('retained constructor inputs cannot mutate verified authorization', () => {
  const input = data();
  const value = contract(input);
  input.providers.aws.node_configuration.invariants.node_count = 3;
  expect((value.provider('aws') as unknown as AwsProviderFixture).node_configuration.invariants.node_count).toBe(1);
});
test('qualified HA creation still validates the actual three-node wire request', () => {
  const nodes = [1, 2, 3].map((index) => ({
    hostname: `ce-${index}`,
    interfaces: [
      {
        name: 'slo',
        mtu: 1500,
        ethernet_interface: { device: 'ens5', mac: `02:00:00:00:0${index}:01` },
        network_option: { site_local_network: {} },
        dhcp_client: {},
      },
      {
        name: 'sli',
        mtu: 1500,
        ethernet_interface: { device: 'ens6', mac: `02:00:00:00:0${index}:02` },
        network_option: { site_local_inside_network: {} },
        dhcp_client: {},
      },
    ],
  }));
  const value = contract(data(['creation']));
  const intent = {
    schemaVersion: 2 as const,
    provider: 'aws' as const,
    haMode: 'three-node' as const,
    nodes,
    settings: {},
  };
  expect(value.buildSite(intent)).toHaveProperty('enable_ha');
  expect(() => value.buildSite({ ...intent, nodes: nodes.slice(0, 2) })).toThrow();
});

test('HA creation requires cleanup qualification before requests', async () => {
  const { CeRuntime } = await import('../../src/ce/runtime');
  const binding = {
    owner: {
      deploymentId: 'ha',
      engine: 'native' as const,
      provider: 'aws' as const,
      account: 'demo',
      region: 'us-east-1',
    },
    siteName: 'ha-site',
    nodes: ['ce-1', 'ce-2', 'ce-3'],
  };
  for (const operations of [['creation'], ['lifecycle']] as Operation[][]) {
    let requests = 0;
    const runtime = new CeRuntime(
      contract(data(operations)),
      'native',
      'https://tenant.test',
      'test-credential',
      async () => {
        requests++;
        return new Response('{}', { status: 404 });
      },
    );
    const nodes = binding.nodes.map((hostname, index) => ({
      hostname,
      interfaces: [
        {
          name: 'slo',
          ethernet_interface: { device: 'ens5', mac: `02:00:00:00:0${index + 1}:01` },
          network_option: { site_local_network: {} },
          dhcp_client: {},
        },
        {
          name: 'sli',
          ethernet_interface: { device: 'ens6', mac: `02:00:00:00:0${index + 1}:02` },
          network_option: { site_local_inside_network: {} },
          dhcp_client: {},
        },
      ],
    }));
    await expect(
      runtime.ensureSite(
        binding,
        { schemaVersion: 2, provider: 'aws', haMode: 'three-node', nodes, settings: {} },
        async () => {},
      ),
    ).rejects.toThrow(operations[0] === 'creation' ? 'lifecycle' : 'creation');
    expect(requests).toBe(0);
  }
});
test('HA replacement and lifecycle gates reject before reads or mutation', async () => {
  const { CeRuntime } = await import('../../src/ce/runtime');
  const binding = {
    owner: {
      deploymentId: 'ha',
      engine: 'native' as const,
      provider: 'aws' as const,
      account: 'demo',
      region: 'us-east-1',
    },
    siteName: 'ha-site',
    nodes: ['ce-1', 'ce-2', 'ce-3'],
  };
  let requests = 0;
  const runtime = new CeRuntime(
    contract(data(['creation'])),
    'native',
    'https://tenant.test',
    'test-credential',
    async () => {
      requests++;
      return new Response('{}', { status: 404 });
    },
  );
  await expect(runtime.prepareAwsSiteReplacement(binding, {}, [])).rejects.toThrow('replacement');
  await expect(runtime.deleteSite(binding)).rejects.toThrow('lifecycle');
  expect(requests).toBe(0);
});

test('public HA site planning qualifies each action independently on both engines', async () => {
  const { Type } = await import('@sinclair/typebox');
  const { CeRuntime } = await import('../../src/ce/runtime');
  const { createF5xcCeV2SiteTool } = await import('../../src/tools/f5xc-ce-v2-site');
  type Service = import('../../src/ce/service').CePlatformService;
  type ToolApi = import('../../src/types').PlatformToolApi;
  type Intent = import('../../src/ce/wire-site').WireSiteIntent;
  for (const engine of ['native', 'terraform'] as const)
    for (const qualified of ['creation', 'lifecycle'] as const)
      for (const action of ['create', 'update'] as const) {
        const binding = {
          owner: { deploymentId: 'ha-public', engine, provider: 'aws' as const, account: 'demo', region: 'us-east-1' },
          siteName: 'ha-public',
          nodes: ['ce-1', 'ce-2', 'ce-3'],
        };
        const config: Intent = {
          schemaVersion: 2,
          provider: 'aws',
          haMode: 'three-node',
          settings: {},
          nodes: binding.nodes.map((hostname, index) => ({
            hostname,
            interfaces: [
              {
                name: 'slo',
                ethernet_interface: { device: 'ens5', mac: `02:00:00:00:0${index + 1}:01` },
                network_option: { site_local_network: {} },
                dhcp_client: {},
              },
              {
                name: 'sli',
                ethernet_interface: { device: 'ens6', mac: `02:00:00:00:0${index + 1}:02` },
                network_option: { site_local_inside_network: {} },
                dhcp_client: {},
              },
            ],
          })),
        };
        let requests = 0;
        const runtime = new CeRuntime(
          contract(data([qualified])),
          engine,
          'https://tenant.test',
          'test-credential',
          async () => {
            requests++;
            throw Error('Planning cannot request site mutation');
          },
        );
        const service = {
          capabilities: async () => ({ tenantOrigin: 'https://tenant.test' }),
          runtime: async () => runtime,
        } as unknown as Service;
        const saved: string[] = [];
        const tool = createF5xcCeV2SiteTool({ typebox: { Type } } as unknown as ToolApi, () => service);
        const result = await tool.execute(
          'public-ha-action',
          {
            action,
            namespace: 'system',
            siteName: binding.siteName,
            binding,
            config,
            ...(action === 'update'
              ? { expectedUid: 'fixture-site-uid', expectedResourceVersion: 'fixture-version' }
              : {}),
          },
          undefined,
          undefined,
          {
            hasUI: false,
            ui: { confirm: async () => false },
            sessionManager: {
              getSessionId: () => 'fixture-public-ha-session',
              saveArtifact: async (content) => {
                saved.push(content);
                return 'fixture-plan-artifact';
              },
            },
          },
        );
        const eligible = qualified === (action === 'create' ? 'creation' : 'lifecycle');
        expect(result.isError === true).toBe(!eligible);
        expect(saved).toHaveLength(eligible ? 1 : 0);
        if (!eligible)
          expect(JSON.stringify(result.content)).toContain(
            `Published AWS HA ${action === 'create' ? 'creation' : 'lifecycle'} qualification is unavailable`,
          );
        if (eligible) {
          expect(JSON.parse(saved[0]).plan.action).toBe(action);
          expect(JSON.parse(saved[0]).plan.binding.owner.engine).toBe(engine);
        }
        expect(requests).toBe(0);
      }
});
