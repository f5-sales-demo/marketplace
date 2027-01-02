import { expect, test } from 'bun:test';
import { CeRuntime, type SiteBinding } from '../../src/ce/runtime';
import type { VerifiedCeContract } from '../../src/ce/verified-contract';

interface RoutingResource {
  metadata: { name: string; namespace: string; labels: Record<string, string> };
  system_metadata: { uid: string };
  resource_version: string;
  spec: {
    rules?: Array<{
      match: { ip_prefixes: { prefixes: Array<{ ip_prefixes: string; equal_or_longer_than: object }> } };
      action: { deny: object };
    }>;
    peers?: Array<{ peer_address: string; routing_policies?: unknown }>;
  };
}

const binding: SiteBinding = {
  owner: { deploymentId: 'ce-test', engine: 'native', provider: 'aws', account: 'demo', region: 'us-east-1' },
  siteName: 'ce-one',
  nodes: ['node-one'],
};
const labels = {
  'xcsh-ce-deployment': 'ce-test',
  'xcsh-ce-engine': 'native',
  'xcsh-ce-provider': 'aws',
  'xcsh-ce-account': 'demo',
  'xcsh-ce-region': 'us-east-1',
  'xcsh-ce-site': 'ce-one',
  'xcsh-ce-site-uid': 'site-uid',
};

test.each(['export-policy', 'peer-policies'])(
  'removed %s mapping refuses without automatic PUT or migration checkpoints',
  async (mode) => {
    const routing = {
      connectors: [],
      exportPolicy: {
        name: 'ce-one-tgw-export-policy',
        spec: {
          rules: [
            {
              match: { ip_prefixes: { prefixes: [{ ip_prefixes: '10.0.0.0/8', equal_or_longer_than: {} }] } },
              action: { deny: {} },
            },
          ],
        },
      },
      bgp: { name: 'ce-one-tgw-bgp', spec: { peers: [{ peer_address: '192.0.2.1' }] } },
    };
    const objects = new Map<string, RoutingResource>();
    for (const [kind, resource] of [
      ['bgp_routing_policy', routing.exportPolicy],
      ['bgp', routing.bgp],
    ] as const)
      objects.set(`/api/config/namespaces/system/${kind}s/${resource.name}`, {
        metadata: { name: resource.name, namespace: 'system', labels },
        system_metadata: { uid: `uid-${kind}` },
        resource_version: '1',
        spec: structuredClone(resource.spec),
      });
    const policyPath = `/api/config/namespaces/system/bgp_routing_policys/${routing.exportPolicy.name}`;
    const bgpPath = `/api/config/namespaces/system/bgps/${routing.bgp.name}`;
    const resourceAt = (path: string) => {
      const resource = objects.get(path);
      if (!resource) throw new Error('Missing routing fixture resource');
      return resource;
    };
    if (mode === 'export-policy') {
      const rules = resourceAt(policyPath).spec.rules;
      if (!rules) throw new Error('Missing routing fixture rules');
      rules[0].match.ip_prefixes.prefixes[0].ip_prefixes = '0.0.0.0/0';
    } else {
      const peers = resourceAt(bgpPath).spec.peers;
      if (!peers) throw new Error('Missing routing fixture peers');
      peers[0].routing_policies = {
        route_policy: [
          { all_nodes: {}, outbound: {}, object_refs: [{ name: routing.exportPolicy.name, namespace: 'system' }] },
        ],
      };
    }
    const original = structuredClone(objects.get(mode === 'export-policy' ? policyPath : bgpPath));
    const contract = {
      fingerprint: `sha256:${'f'.repeat(64)}`,
      buildAwsRouting: () => structuredClone(routing),
      validateRouting: () => {},
      routingReplaceRequest: (
        _kind: unknown,
        snapshot: Pick<RoutingResource, 'metadata' | 'resource_version'>,
        spec: unknown,
      ) => ({
        metadata: snapshot.metadata,
        spec,
        resource_version: snapshot.resource_version,
      }),
    } as unknown as VerifiedCeContract;
    let mutations = 0;
    const checkpoints: Record<string, unknown>[] = [];
    const runtime = new CeRuntime(
      contract,
      'native',
      'https://tenant.test',
      'fixture-credential',
      async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.includes('/securemesh_site_v2s/'))
          return Response.json({
            metadata: { name: binding.siteName, namespace: 'system', labels },
            system_metadata: { uid: 'site-uid' },
          });
        if (init?.method === 'PUT') {
          mutations++;
          const request = JSON.parse(String(init.body)) as Pick<
            RoutingResource,
            'metadata' | 'spec' | 'resource_version'
          >;
          objects.set(path, { ...resourceAt(path), ...request });
          return Response.json({});
        }
        return objects.has(path) ? Response.json(objects.get(path)) : Response.json({}, { status: 404 });
      },
    );
    await expect(
      runtime.ensureAwsRouting(binding, 64512, 64513, [], ['10.0.0.0/8'], async (value) => {
        checkpoints.push(value);
      }),
    ).rejects.toThrow('replan');
    expect(mutations).toBe(0);
    expect(checkpoints.some((value) => String(value.phase).includes('migration'))).toBe(false);
    expect(objects.get(mode === 'export-policy' ? policyPath : bgpPath)).toEqual(original);
  },
);
