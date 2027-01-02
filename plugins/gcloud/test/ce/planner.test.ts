import { describe, expect, it } from 'bun:test';
import * as typebox from '@sinclair/typebox';
import { discoverGcp, fingerprint, selectF5Images } from '../../src/ce/discovery';
import { planGcpCe } from '../../src/ce/planner';
import type { GcpCeDiscovery, GcpCeIntent } from '../../src/ce/types';
import { createGcpCeTools } from '../../src/tools/gcp-ce';

const image = {
  id: '123',
  name: 'f5xc-cecrt-test',
  selfLink: 'https://www.googleapis.com/compute/v1/projects/f5-7626-networks-public/global/images/f5xc-cecrt-test',
  licenses: ['https://www.googleapis.com/compute/v1/projects/f5-7626-networks-public/global/licenses/ce-test'],
  architecture: 'X86_64',
  status: 'READY',
};
function intent(): GcpCeIntent {
  return {
    schemaVersion: 1,
    project: 'test-project',
    region: 'northamerica-northeast1',
    deploymentName: 'ce-test',
    platformContext: 'lab',
    engine: 'native',
    operation: 'deploy',
    sites: [
      {
        name: 'ce-site',
        nodes: [
          {
            name: 'node-a',
            zone: 'northamerica-northeast1-a',
            interfaces: [
              { index: 0, role: 'slo', vrf: 'outside', network: 'outside', subnet: 'outside', cidr: '10.1.0.0/24' },
              { index: 1, role: 'sli', vrf: 'inside', network: 'inside', subnet: 'inside', cidr: '10.2.0.0/24' },
            ],
          },
        ],
      },
    ],
    machineType: 'n2-standard-8',
    diskGiB: 80,
    image,
    ipForwarding: true,
    egress: { mode: 'external-ip' },
    ingress: { profile: 'none' },
    routing: { profile: 'static-insertion', destinationCidrs: ['10.3.0.0/24'] },
  };
}
function discovery(): GcpCeDiscovery {
  return {
    schemaVersion: 1,
    project: 'test-project',
    region: 'northamerica-northeast1',
    observedAt: new Date().toISOString(),
    receipts: [],
    images: [image],
    machineTypes: [{ name: 'n2-standard-8', zone: 'northamerica-northeast1-a', guestCpus: 8, memoryMb: 32768 }],
    billingEnabled: true,
    enabledApis: ['compute.googleapis.com', 'serviceusage.googleapis.com'],
    quotas: [],
    checks: {
      iam: 'unknown',
      organizationPolicy: 'unknown',
      zoneCapacity: 'unknown',
      machineNicLimit: 'unknown',
      licenseAcceptance: 'unknown',
    },
  };
}
describe('GCP readiness boundary', () => {
  it('never creates actions or requests mutation approval and hashes owning engine', () => {
    const i = intent(),
      d = discovery();
    const native = planGcpCe(i, d);
    expect(native.executable).toBe(false);
    expect(native.actions).toEqual([]);
    expect(native.approval).toBe('not-requested');
    i.engine = 'terraform';
    const tf = planGcpCe(i, d);
    expect(tf.unavailable).toContain('shared_terraform_gcp_runner_not_available');
    expect(tf.planHash).not.toBe(native.planHash);
  });
  it('binds the F5 login selector without changing the original intent hash representation', () => {
    const current = intent();
    const observed = discovery();
    const planned = planGcpCe(current, observed);
    const { platformContext, ...publicIntent } = current;
    expect(planGcpCe({ ...publicIntent, loginProfile: platformContext }, observed).planHash).toBe(planned.planHash);
    const selector = 'lab@00000000-0000-4000-8000-000000000001';
    const updated = planGcpCe({ ...publicIntent, loginProfile: selector }, observed);
    expect(updated.intent.platformContext).toBe(selector);
    expect(updated.planHash).not.toBe(planned.planHash);
    expect(() => planGcpCe({ ...current, loginProfile: selector }, observed)).toThrow(
      'F5 login profile and persisted context selector differ',
    );
  });
  it('rejects overlap, shared VPC and non-boundary CIDRs', () => {
    for (const mutation of [
      (i: GcpCeIntent) => {
        i.sites[0].nodes[0].interfaces[1].cidr = '10.1.0.128/25';
      },
      (i: GcpCeIntent) => {
        i.sites[0].nodes[0].interfaces[1].network = 'outside';
      },
      (i: GcpCeIntent) => {
        i.sites[0].nodes[0].interfaces[1].cidr = '10.2.0.1/24';
      },
    ]) {
      const i = intent();
      mutation(i);
      expect(() => planGcpCe(i, discovery())).toThrow();
    }
  });
  it('rejects stale/mismatched discovery, changed license, undersizing and unknown machine', () => {
    for (const mutation of [
      (d: GcpCeDiscovery) => {
        d.observedAt = '2020-01-01';
      },
      (d: GcpCeDiscovery) => {
        d.project = 'other-project';
      },
      (d: GcpCeDiscovery) => {
        d.images = [{ ...image, licenses: [] }];
      },
      (d: GcpCeDiscovery) => {
        d.machineTypes[0].memoryMb = 16384;
      },
      (d: GcpCeDiscovery) => {
        d.machineTypes = [];
      },
    ]) {
      const d = discovery();
      mutation(d);
      expect(() => planGcpCe(intent(), d)).toThrow();
    }
  });
  it('enforces three-node homogeneous HA and globally unique node names', () => {
    const i = intent();
    const node = i.sites[0].nodes[0];
    i.sites[0].nodes.push({ ...structuredClone(node), name: 'node-b' }, { ...structuredClone(node), name: 'node-c' });
    expect(planGcpCe(i, discovery()).executable).toBe(false);
    i.sites[0].nodes[1].interfaces[1].vrf = 'changed';
    expect(() => planGcpCe(i, discovery())).toThrow('homogeneous');
  });
  it('accepts identical HA interfaces regardless of JSON field order but binds actual topology changes', () => {
    const i = intent();
    const node = i.sites[0].nodes[0];
    i.sites[0].nodes.push({ ...structuredClone(node), name: 'node-b' }, { ...structuredClone(node), name: 'node-c' });
    const d = discovery();
    const original = planGcpCe(i, d).planHash;
    i.sites[0].nodes[1].interfaces = node.interfaces.map((nic) => ({
      cidr: nic.cidr,
      subnet: nic.subnet,
      network: nic.network,
      vrf: nic.vrf,
      role: nic.role,
      index: nic.index,
    }));
    expect(planGcpCe(i, d).planHash).toBe(original);
    for (const field of ['network', 'subnet', 'vrf'] as const) {
      const changed = structuredClone(i);
      changed.sites[0].nodes[1].interfaces[1][field] = 'changed';
      expect(() => planGcpCe(changed, discovery())).toThrow('homogeneous');
    }
  });
  it('discovers current CE CRT image names as well as legacy CECRT names', () => {
    const current = {
      ...image,
      name: 'f5xc-ce-crt-20260801-0205-byol',
      selfLink: image.selfLink.replace(image.name, 'f5xc-ce-crt-20260801-0205-byol'),
    };
    expect(selectF5Images([current, image])).toHaveLength(2);
  });

  it('does not infer x86 identity from missing, null or unspecified publisher architecture', () => {
    for (const architecture of [undefined, null, 'ARCHITECTURE_UNSPECIFIED', 'ARM64']) {
      expect(Reflect.apply(selectF5Images, undefined, [[{ ...image, architecture }]])).toEqual([]);
    }
    expect(selectF5Images([image])).toEqual([image]);
  });

  it('rejects standard OS images, mutable alias identities and missing license', () => {
    expect(
      selectF5Images([
        image,
        { ...image, selfLink: image.selfLink.replace('f5-7626-networks-public', 'debian-cloud') },
        { ...image, licenses: [] },
        { ...image, id: 'latest' },
      ]),
    ).toEqual([image]);
  });
  it('rejects unrecognized secret fields before retaining intent', () => {
    const i = { ...intent(), bootstrap: 'SECRET' };
    expect(() => planGcpCe(i, discovery())).toThrow('Unsupported intent field');
  });
  it('canonicalizes object keys for fingerprints', () => {
    expect(fingerprint({ a: 1, b: 2 })).toBe(fingerprint({ b: 2, a: 1 }));
  });
  it('discovers without list limits or public OS images and forwards cancellation', async () => {
    const calls: string[][] = [];
    const signal = new AbortController().signal;
    const api = {
      async exec(_cmd: string, args: string[], opts?: { signal?: AbortSignal }) {
        calls.push(args);
        expect(opts?.signal).toBe(signal);
        const value =
          args[0] === 'billing'
            ? { billingEnabled: true }
            : args[0] === 'services'
              ? []
              : args[1] === 'regions'
                ? {
                    quotas: [],
                    zones: [
                      'https://www.googleapis.com/compute/v1/projects/test-project/zones/northamerica-northeast1-a',
                    ],
                  }
                : args[1] === 'images'
                  ? [image]
                  : [];
        return { stdout: JSON.stringify(value), stderr: '', exitCode: 0 };
      },
    };
    const d = await discoverGcp(api, 'test-project', 'northamerica-northeast1', signal);
    expect(calls[0]).toContain('--no-standard-images');
    expect(calls.every((args) => args.includes('--billing-project=test-project'))).toBe(true);
    expect(d.receipts.map((receipt) => receipt.argv)).toEqual(calls);
    expect(calls.flat().some((a) => a.startsWith('--limit'))).toBe(false);
    expect(calls.at(-1)).toContain('--zones=northamerica-northeast1-a');
    expect(d.receipts).toHaveLength(5);
    expect(d.checks.iam).toBe('unknown');
  });
  it('returns no partial success on permissions or asynchronous read failure', async () => {
    await expect(
      discoverGcp(
        { exec: async () => ({ stdout: '', stderr: 'private token', exitCode: 1 }) },
        'test-project',
        'northamerica-northeast1',
      ),
    ).rejects.toThrow('query failed');
  });
});
const boundary = async () => ({
  release: {} as never,
  fingerprint: 'test',
  availability: 'unavailable' as const,
  reason: 'gcp_provider_not_published' as const,
});
describe('GCP typed tools', () => {
  it('collects HA readiness preflight without admitting deployment or requesting approval', async () => {
    const i = intent();
    const node = i.sites[0].nodes[0];
    i.sites[0].nodes.push({ ...structuredClone(node), name: 'node-b' }, { ...structuredClone(node), name: 'node-c' });
    let collections = 0;
    const tools = createGcpCeTools(
      { typebox },
      () => ({
        exec: async (_command, args) => {
          const value =
            args[0] === 'billing'
              ? { billingEnabled: true }
              : args[0] === 'services'
                ? [{ config: { name: 'compute.googleapis.com' } }, { config: { name: 'serviceusage.googleapis.com' } }]
                : args[1] === 'regions'
                  ? { quotas: [], zones: [node.zone] }
                  : args[1] === 'images'
                    ? [image]
                    : discovery().machineTypes;
          return { stdout: JSON.stringify(value), stderr: '', exitCode: 0 };
        },
      }),
      boundary,
      async () => {
        throw new Error('must not open a mutation runtime');
      },
      async (observed) => {
        collections++;
        expect(fingerprint(observed)).toBe(fingerprint(i));
        return {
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
      },
      async () => ({
        identity: 'f5xc-ce-automation-policy/v2',
        url: 'https://example.test/policy',
        normalizedSha256: fingerprint('policy'),
        observedAt: new Date().toISOString(),
      }),
      undefined,
      async () => {
        throw new Error('funding unavailable');
      },
    );
    const tool = tools.find((t) => t.name === 'gcp_ce_plan');
    if (!tool) throw new Error('missing plan tool');
    const result = await tool.execute('id', { project: i.project, region: i.region, intent: i }, undefined, null, {
      cwd: '/tmp',
    });
    expect(collections).toBe(1);
    expect(result.isError).not.toBe(true);
    expect(result.details.plan).toMatchObject({
      executable: false,
      approval: 'not-requested',
      actions: [],
      preflight: { intentFingerprint: fingerprint(i) },
    });
    expect(result.details.mutationAttempted).not.toBe(true);
  });
  it('rejects every mutation before any cloud command', async () => {
    let calls = 0;
    const tools = createGcpCeTools(
      { typebox },
      () => ({
        exec: async () => {
          calls++;
          throw new Error('must not run');
        },
      }),
      boundary,
    );
    for (const tool of tools.filter((t) => /apply|upgrade|failover|teardown/.test(t.name))) {
      for (const engine of ['native', 'terraform'] as const) {
        const r = await tool.execute('id', { project: 'test-project', engine }, undefined, null, { cwd: '/tmp' });
        expect(r.isError).toBe(true);
        expect(r.details.mutationAttempted).toBe(false);
      }
    }
    expect(calls).toBe(0);
  });
  it('rejects wrong engine before discovery', async () => {
    let calls = 0;
    const t = createGcpCeTools(
      { typebox },
      () => ({
        exec: async () => {
          calls++;
          throw new Error('private');
        },
      }),
      boundary,
    ).find((t) => t.name === 'gcp_ce_plan');
    if (!t) throw new Error('Missing plan tool');
    const r = await t.execute(
      'id',
      { project: 'test-project', region: 'northamerica-northeast1', engine: 'terraform', intent: intent() },
      undefined,
      null,
      { cwd: '/tmp' },
    );
    expect(r.isError).toBe(true);
    expect(calls).toBe(0);
  });
  it('allowlists inventory and keeps label ownership and health unknown', async () => {
    const t = createGcpCeTools(
      { typebox },
      () => ({
        exec: async () => ({
          stdout: JSON.stringify([
            {
              id: '1',
              name: 'ce',
              status: 'RUNNING',
              labels: { 'xcsh-deployment': 'ce-test' },
              metadata: { token: 'SECRET' },
              networkInterfaces: [{ private: 'SECRET' }],
            },
          ]),
          stderr: '',
          exitCode: 0,
        }),
      }),
      boundary,
    ).find((t) => t.name === 'gcp_ce_inventory');
    if (!t) throw new Error('Missing inventory tool');
    const r = await t.execute('id', { project: 'test-project', deploymentName: 'ce-test' }, undefined, null, {
      cwd: '/tmp',
    });
    expect(JSON.stringify(r)).not.toContain('SECRET');
    expect(r.details.platformHealth).toBe('unknown');
    expect(r.details.absence).toBe('not-established');
  });
});

it('binds current policy receipt into the readiness plan hash', () => {
  const i = intent(),
    d = discovery();
  const receipt = {
    identity: 'f5xc-ce-automation-policy/v2' as const,
    url: 'https://example.com/policy',
    observedAt: d.observedAt,
    normalizedSha256: `sha256:${'a'.repeat(64)}`,
  };
  const withPolicy = planGcpCe(i, d, Date.now(), receipt);
  expect(withPolicy.unavailable).not.toContain('current_policy_release_not_bound');
  expect(withPolicy.planHash).not.toBe(planGcpCe(i, d).planHash);
});

for (const requestedEngine of [undefined, 'native', 'terraform'] as const)
  it(`reports exact owning-engine mismatch before any cloud adapter: ${requestedEngine ?? 'native-default'}`, async () => {
    let adapters = 0;
    let reads = 0;
    const tool = createGcpCeTools(
      { typebox },
      () => {
        adapters++;
        return {
          exec: async () => {
            reads++;
            throw new Error('unexpected cloud read');
          },
        };
      },
      boundary,
    ).find((candidate) => candidate.name === 'gcp_ce_plan');
    if (!tool) throw new Error('Missing plan tool');
    const declared = intent();
    declared.engine = requestedEngine === 'terraform' ? 'native' : 'terraform';
    const result = await tool.execute(
      'id',
      {
        project: declared.project,
        region: declared.region,
        ...(requestedEngine === undefined ? {} : { engine: requestedEngine }),
        intent: declared,
      },
      undefined,
      null,
      { cwd: '/tmp' },
    );
    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({
      reason: 'owning_engine_mismatch',
      requestedEngine: requestedEngine ?? 'native',
      owningEngine: declared.engine,
      cloudReadAttempted: false,
      mutationAttempted: false,
    });
    expect(adapters).toBe(0);
    expect(reads).toBe(0);
  });

it('an invalid owning-engine value is refused without echoing its untrusted input', async () => {
  let reads = 0;
  const tool = createGcpCeTools(
    { typebox },
    () => ({
      exec: async () => {
        reads++;
        throw new Error('unexpected cloud read');
      },
    }),
    boundary,
  ).find((candidate) => candidate.name === 'gcp_ce_plan');
  if (!tool) throw new Error('Missing plan tool');
  const declared = intent();
  declared.engine = 'private-invalid-engine-canary' as never;
  const result = await tool.execute(
    'id',
    { project: declared.project, region: declared.region, engine: 'terraform', intent: declared },
    undefined,
    null,
    { cwd: '/tmp' },
  );
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain('private-invalid-engine-canary');
  expect(reads).toBe(0);
});

it('qualifies explicit project identity and region-scoped status and diagnosis', async () => {
  const calls: string[][] = [];
  const tools = createGcpCeTools(
    { typebox },
    () => ({
      async exec(_command, args) {
        calls.push(args);
        const value =
          args[0] === 'projects'
            ? { projectId: 'test-project', projectNumber: '123456789012', lifecycleState: 'ACTIVE' }
            : [
                { id: '1', name: 'selected-instance', labels: { 'xcsh-deployment': 'ce-test' }, zone: 'us-central1-a' },
                { id: '2', name: 'foreign-instance', labels: { 'xcsh-deployment': 'ce-test' }, zone: 'us-east1-a' },
              ];
        return { stdout: JSON.stringify(value), stderr: '', exitCode: 0 };
      },
    }),
    boundary,
  );
  for (const name of ['gcp_project_identity', 'gcp_ce_status', 'gcp_ce_diagnose']) {
    const tool = tools.find((entry) => entry.name === name);
    if (!tool) throw new Error('Missing GCP tool');
    const outcome = await tool.execute(
      'id',
      { project: 'test-project', region: 'us-central1', deploymentName: 'ce-test' },
      undefined,
      undefined,
      { cwd: '/tmp' },
    );
    expect(outcome.isError).toBeUndefined();
    expect(calls.at(-1)).toContain('--project=test-project');
    expect(outcome.details.project).toBe('test-project');
    if (name !== 'gcp_project_identity') {
      expect(calls.at(-1)).toContain('--filter=labels.xcsh-deployment=ce-test AND zone:(us-central1-)');
      expect(outcome.details.region).toBe('us-central1');
      expect(outcome.details.platformHealth).toBe('unknown');
      expect(outcome.details.instances).toMatchObject([{ name: 'selected-instance' }]);
    }
  }
});

it('replays discovery and a non-executable readiness plan in the explicit scope', async () => {
  const input = intent();
  const seen: string[][] = [];
  const controller = new AbortController();
  const tools = createGcpCeTools(
    { typebox },
    () => ({
      async exec(_command, args, options) {
        seen.push(args);
        expect(options?.signal).toBe(controller.signal);
        const value =
          args[1] === 'images'
            ? [image]
            : args[0] === 'billing'
              ? { billingEnabled: true }
              : args[1] === 'regions'
                ? { quotas: discovery().quotas, zones: [`${input.region}-a`] }
                : args[1] === 'machine-types'
                  ? discovery().machineTypes
                  : [{ config: { name: 'compute.googleapis.com' } }];
        return { stdout: JSON.stringify(value), stderr: '', exitCode: 0 };
      },
    }),
    async (_fetcher, signal) => {
      expect(signal).toBe(controller.signal);
      return boundary();
    },
    undefined,
    undefined,
    async (_fetcher, signal) => {
      expect(signal).toBe(controller.signal);
      return {
        identity: 'f5xc-ce-automation-policy/v2',
        url: 'https://example.com/policy',
        observedAt: new Date().toISOString(),
        normalizedSha256: `sha256:${'a'.repeat(64)}`,
      };
    },
  );
  for (const name of ['gcp_compute_discover', 'gcp_ce_plan']) {
    const tool = tools.find((entry) => entry.name === name);
    if (!tool) throw new Error('Missing GCP tool');
    const output = await tool.execute(
      'id',
      { project: input.project, region: input.region, intent: input },
      controller.signal,
      undefined,
      { cwd: '/tmp' },
    );
    expect(output.isError).toBeUndefined();
    if (name === 'gcp_compute_discover') {
      expect(output.details.discovery).toMatchObject({ project: input.project, region: input.region });
    } else {
      expect(output.details).toMatchObject({ availability: 'unavailable', plan: { executable: false } });
    }
  }
  const discoveryCalls = seen.slice(0, 10);
  expect(discoveryCalls).toHaveLength(10);
  expect(
    discoveryCalls.filter((args) => args[1] !== 'images').every((args) => args.includes(`--project=${input.project}`)),
  ).toBe(true);
});
