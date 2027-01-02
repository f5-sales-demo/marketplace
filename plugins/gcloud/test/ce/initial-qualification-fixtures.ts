import { GCP_CE_API_RELEASE, type GcpCeContractBoundary } from '../../src/ce/contract';
import type { GcpDeploymentSources } from '../../src/ce/deployment-review';
import { fingerprint } from '../../src/ce/discovery';
import type { GcpLaunchPreflight } from '../../src/ce/preflight';
import { discovery, intent } from './fixtures';
export function initialQualificationFixture() {
  const i = intent();
  i.schemaVersion = 2;
  i.engine = 'terraform';
  i.routing.destinationCidrs = [];
  i.image = { ...i.image, name: `${i.image.name}-byol`, selfLink: `${i.image.selfLink}-byol` };
  const key = (value: number) =>
    'ssh-ed25519 ' +
    Buffer.concat([Buffer.from('0000000b7373682d6564323535313900000020', 'hex'), Buffer.alloc(32, value)]).toString(
      'base64',
    );
  i.initialAccess = { schemaVersion: 1, profile: 'site-ssh-sli', publicKey: key(1) };
  i.observer = { schemaVersion: 1, profile: 'original-ha-observer', publicKey: key(2), sshSourceCidr: '192.0.2.4/32' };
  i.sites[0].nodes = ['a', 'b', 'c'].map((suffix) => ({
    ...structuredClone(i.sites[0].nodes[0]),
    name: `node-${suffix}`,
    zone: `northamerica-northeast1-${suffix}`,
  }));
  const boundary: GcpCeContractBoundary = {
    release: GCP_CE_API_RELEASE,
    fingerprint: fingerprint('contract'),
    availability: 'unavailable',
    reason: 'gcp_provider_requires_consumer_qualification',
    singleNodeLifecycle: {
      availability: 'evidence_backed_single_node',
      node_count: 1,
      interface_count: 2,
      consumer_runtime_qualification_required: true,
    },
    observations: {
      configuration: '/api/config/namespaces/system/securemesh_site_v2s/{site}',
      registrations: '/api/register/namespaces/system/registrations_by_site/{site}',
      health: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health',
    },
    haObservations: {
      componentStatus: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/ves-system/status?cached=false',
      serviceInventory: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/list-service',
    },
  };
  const policy = {
    identity: 'f5xc-ce-automation-policy/v2' as const,
    url: 'https://example.test/policy',
    observedAt: new Date().toISOString(),
    normalizedSha256: fingerprint('policy'),
  };
  const funding = {
    schemaVersion: 1 as const,
    project: i.project,
    accountDomain: 'example.com',
    organizationDomain: 'example.com',
    billingAccountName: 'billingAccounts/000000-000000-000000',
    billingEnabled: true as const,
    policySha256: fingerprint('funding'),
    observedAt: new Date().toISOString(),
    sourceReceipts: Array.from({ length: 4 }, (_, n) => ({ source: String(n), sha256: fingerprint(n) })),
  };
  const seen = { calls: 0 };
  const preflight: GcpLaunchPreflight = {
    schemaVersion: 1,
    project: i.project,
    region: i.region,
    intentFingerprint: fingerprint(i),
    observedAt: new Date().toISOString(),
    receipts: [],
    checks: {
      iam: 'verified',
      quota: 'verified',
      organizationPolicy: 'verified',
      image: 'verified',
      machineNicLimit: 'verified',
      zone: 'verified',
      licenseUseFee: 'none',
      legalAcceptance: 'unknown',
      zoneCapacity: 'not-reserved',
    },
  };
  const sources: GcpDeploymentSources = {
    contract: async () => boundary,
    policy: async () => policy,
    discovery: async () => {
      seen.calls++;
      return {
        ...discovery(),
        images: [i.image],
        machineTypes: i.sites[0].nodes.map((node) => ({
          name: i.machineType,
          zone: node.zone,
          guestCpus: 8,
          memoryMb: 32768,
        })),
      };
    },
    preflight: async () => preflight,
    funding: async () => funding,
    byol: async () => ({ authorizationHash: fingerprint('byol') }),
  };
  return { i, boundary, policy, preflight, funding, sources, seen };
}
