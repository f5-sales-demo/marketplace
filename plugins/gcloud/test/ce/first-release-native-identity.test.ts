import { expect, test } from 'bun:test';
import { translateGcpNativeCompute } from '../../src/ce/compute-plan';
import { fingerprint } from '../../src/ce/discovery';
import { applyGcpNativeCreation, type GcpNativeCreateDriver } from '../../src/ce/native-create';
import { createGcpNativeCreationDriver } from '../../src/ce/native-create-driver';
import { readGcpOperationTarget } from '../../src/ce/native-operation';
import { intent } from './fixtures';

test('a driver without original created-identity verification refuses before storage or cloud', async () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  const plan = translateGcpNativeCompute(i);
  let storage = 0,
    cloud = 0;
  const store = {
    read: async () => {
      storage++;
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    write: async () => {
      storage++;
    },
    exclusive: async <T>(fn: () => Promise<T>) => {
      storage++;
      return fn();
    },
  };
  const driver = {
    observe: async () => {
      cloud++;
      return null;
    },
    submit: async () => {
      cloud++;
      throw new Error('unexpected submission');
    },
    reconcile: async () => 'pending' as const,
  } as unknown as GcpNativeCreateDriver;
  await expect(applyGcpNativeCreation(store, i, plan.sha256, driver)).rejects.toThrow('identity');
  expect(storage).toBe(0);
  expect(cloud).toBe(0);
});

test('unversioned completion cannot observe a replacement or be promoted into owned capture', async () => {
  const i = intent();
  i.routing.destinationCidrs = [];
  const action = translateGcpNativeCompute(i).actions[0];
  const execution = `create-${'a'.repeat(40)}`;
  const receipt = { actionFingerprint: fingerprint(action), completed: true };
  let cloud = 0,
    writes = 0;
  const store = {
    read: async () => receipt,
    write: async () => {
      writes++;
    },
    exclusive: async <T>(fn: () => Promise<T>) => fn(),
  };
  const d = createGcpNativeCreationDriver(
    {
      exec: async () => {
        cloud++;
        return {
          stdout: JSON.stringify({
            id: '123',
            name: 'outside',
            selfLink: `https://www.googleapis.com/compute/v1/projects/${i.project}/global/networks/outside`,
          }),
          stderr: '',
          exitCode: 0,
        };
      },
    },
    store,
    '/private/tmp',
    i,
  );
  await expect(d.reconcile(action, execution, {})).rejects.toThrow('receipt');
  expect(cloud).toBe(0);
  expect(writes).toBe(0);
});

test('target-less operation receipts are refused without synthesizing current identities', async () => {
  const i = intent();
  const binding = {
    project: i.project,
    deploymentName: i.deploymentName,
    engine: 'native' as const,
    actionId: 'operation-test',
    zone: i.sites[0].nodes[0].zone,
  };
  const receipt = { schemaVersion: 1, binding, operationName: 'operation-123', state: 'done', errorCodes: [] };
  let writes = 0;
  await expect(
    readGcpOperationTarget(
      {
        read: async () => receipt,
        write: async () => {
          writes++;
        },
      },
      binding,
    ),
  ).rejects.toThrow();
  expect(writes).toBe(0);
});

import { recordGcpOperation } from '../../src/ce/native-operation';
import { validateGcpResourceIdentity } from '../../src/ce/ownership';

test('current regional and global operations retain exact targets using the existing ownership mappings', async () => {
  const i = intent();
  for (const scope of [{ region: i.region }, { global: true as const }]) {
    const binding = {
      project: i.project,
      deploymentName: i.deploymentName,
      engine: 'native' as const,
      actionId: 'network-create',
      ...scope,
    };
    const path = 'region' in scope ? `regions/${scope.region}` : 'global';
    const collection = 'region' in scope ? 'subnetworks' : 'networks';
    const target = {
      id: '123',
      selfLink: `https://www.googleapis.com/compute/v1/projects/${i.project}/${path}/${collection}/outside`,
    };
    let value: unknown;
    const store = {
      read: async () => value,
      write: async (_name: string, row: unknown) => {
        value = row;
      },
    };
    const checkpoint = await recordGcpOperation(
      store,
      binding,
      {
        name: 'operation-123',
        status: 'RUNNING',
        selfLink: target.selfLink.replace(`${collection}/outside`, 'operations/operation-123'),
        targetId: target.id,
        targetLink: target.selfLink,
      },
      target,
    );
    expect(checkpoint).toMatchObject({ schemaVersion: 2, target });
  }
});

test.each(['0', '0123', '18446744073709551616'])(
  'native resource IDs reject a noncanonical or out-of-range uint64: %s',
  (id) => {
    const i = intent();
    expect(() =>
      validateGcpResourceIdentity({
        id,
        kind: 'network',
        project: i.project,
        deploymentName: i.deploymentName,
        engine: 'native',
        selfLink: `https://www.googleapis.com/compute/v1/projects/${i.project}/global/networks/outside`,
      }),
    ).toThrow();
  },
);
