import { expect, test } from 'bun:test';
import type { CePlatformService } from '../../../platform/src/ce/service';
import type { GCP_CE_API_RELEASE } from '../../src/ce/contract';
import { collectGcpDeploymentPrerequisites } from '../../src/ce/deployment-review';
import { fingerprint } from '../../src/ce/discovery';
import {
  assertInitialGcpQualificationScope,
  collectInitialGcpQualificationPrerequisites,
} from '../../src/ce/initial-qualification';
import type { intent } from './fixtures';
import { initialQualificationFixture as fixture } from './initial-qualification-fixtures';

test('initial qualification scope retains exactly18 CE plus3 observer resources without claiming executable support', () => {
  const f = fixture(),
    before = JSON.stringify(f.i);
  const scope = assertInitialGcpQualificationScope(f.i);
  expect(scope.kind).toBe('initial-gcp-terraform-ha-qualification');
  expect(scope.inventory.ce).toHaveLength(18);
  expect(scope.inventory.observer).toHaveLength(3);
  expect(scope.inventory.all).toHaveLength(21);
  expect(scope.executionAuthorized).toBe(false);
  expect(scope.originalOperationMs).toBe(7200000);
  expect(scope.finalReserveMs).toBe(300000);
  expect(JSON.stringify(f.i)).toBe(before);
});
test('facts can be collected for initial qualification while the same public HA deployment remains refused', async () => {
  const f = fixture();
  await expect(
    collectGcpDeploymentPrerequisites({} as CePlatformService, f.i, f.sources, undefined, false, 'terraform'),
  ).rejects.toThrow('Qualified immutable Terraform HA');
  expect(f.seen.calls).toBe(0);
  const result = await collectInitialGcpQualificationPrerequisites(f.i, f.sources);
  expect(result.executionAuthorized).toBe(false);
  expect(result.publicationQualified).toBe(false);
  expect(result.prerequisites.byol.authorizationHash).toBe(fingerprint('byol'));
  expect(f.seen.calls).toBe(1);
  expect(f.boundary.operationalHealthContract).toBeUndefined();
});
test('wrong engine, schema, operation, topology, sizing and networking refuse before discovery', async () => {
  for (const mutate of [
    (i: ReturnType<typeof intent>) => {
      i.engine = 'native';
    },
    (i: ReturnType<typeof intent>) => {
      i.schemaVersion = 1;
      delete i.observer;
    },
    (i: ReturnType<typeof intent>) => {
      i.operation = 'teardown';
    },
    (i: ReturnType<typeof intent>) => {
      i.sites[0].nodes.length = 1;
    },
    (i: ReturnType<typeof intent>) => {
      i.diskGiB = 79;
    },
    (i: ReturnType<typeof intent>) => {
      i.machineType = 'e2-micro';
    },
    (i: ReturnType<typeof intent>) => {
      i.egress.mode = 'cloud-nat';
    },
    (i: ReturnType<typeof intent>) => {
      i.routing.destinationCidrs = ['10.3.0.0/24'];
    },
    (i: ReturnType<typeof intent>) => {
      i.sites[0].nodes[2].zone = 'northamerica-northeast1-a';
    },
    (i: ReturnType<typeof intent>) => {
      i.sites[0].nodes[2].interfaces[0].vrf = 'other';
    },
  ]) {
    const f = fixture();
    mutate(f.i);
    await expect(collectInitialGcpQualificationPrerequisites(f.i, f.sources)).rejects.toThrow();
    expect(f.seen.calls).toBe(0);
  }
});
test('unverified bootstrap/observation mapping cannot become initial qualification authority', async () => {
  for (const field of ['singleNodeLifecycle', 'observations', 'haObservations'] as const) {
    const f = fixture();
    delete f.boundary[field];
    await expect(collectInitialGcpQualificationPrerequisites(f.i, f.sources)).rejects.toThrow('mapping');
    expect(f.seen.calls).toBe(0);
  }
});
test('initial qualification retains IAM, quota, organization, image and machine checks', async () => {
  for (const field of ['iam', 'quota', 'organizationPolicy', 'image', 'machineNicLimit', 'zone'] as const) {
    const f = fixture();
    f.preflight.checks[field] = 'unavailable';
    await expect(collectInitialGcpQualificationPrerequisites(f.i, f.sources)).rejects.toThrow('prerequisites');
  }
});
test('stale policy or source evidence and unbound BYOL authorization refuse qualification', async () => {
  for (const change of ['policy', 'preflight', 'byol'] as const) {
    const f = fixture();
    if (change === 'policy') f.policy.observedAt = new Date(Date.now() - 600000).toISOString();
    if (change === 'preflight') f.preflight.observedAt = new Date(Date.now() - 600000).toISOString();
    if (change === 'byol') f.sources.byol = async () => ({ authorizationHash: 'unknown' });
    await expect(collectInitialGcpQualificationPrerequisites(f.i, f.sources)).rejects.toThrow();
  }
});

test('initial qualification refuses altered immutable release or observation wire paths', async () => {
  for (const change of [
    'release',
    'configuration',
    'registrations',
    'health',
    'component',
    'inventory',
    'lifecycle',
  ] as const) {
    const f = fixture();
    const observations = f.boundary.observations;
    const ha = f.boundary.haObservations;
    if (!observations || !ha) throw new Error('Expected fixture mappings');
    if (change === 'release')
      f.boundary.release = { ...f.boundary.release, tag: 'unqualified' } as unknown as typeof GCP_CE_API_RELEASE;
    if (change === 'configuration') observations.configuration = '/unqualified' as never;
    if (change === 'registrations') observations.registrations = '/unqualified' as never;
    if (change === 'health') observations.health = '/unqualified' as never;
    if (change === 'component') ha.componentStatus = '/unqualified' as never;
    if (change === 'inventory') ha.serviceInventory = '/unqualified' as never;
    if (change === 'lifecycle') f.boundary.singleNodeLifecycle = { availability: 'unqualified' };
    await expect(collectInitialGcpQualificationPrerequisites(f.i, f.sources)).rejects.toThrow('mapping');
    expect(f.seen.calls).toBe(0);
  }
});
