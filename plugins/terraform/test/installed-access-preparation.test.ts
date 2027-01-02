import { expect, test } from 'bun:test';
import { prepareInstalledGcpCaptureAccess } from '../src/installed-access-preparation';

const owner = {
  provider: 'gcp' as const,
  engine: 'terraform' as const,
  account: 'example-project',
  region: 'northamerica-northeast1',
  deploymentId: 'example-campaign',
};
const request = { platformContext: 'example-context', sshSourceCidr: '192.0.2.4/32' };
for (const failed of ['runtime', 'ssh-clients', 'platform-service', 'storage', 'keys'] as const) {
  test(`installed preparation reports original failure stage ${failed} without skipping a check`, async () => {
    const calls: string[] = [];
    const step = async (name: string) => {
      calls.push(name);
      if (name === failed) throw new Error('private-source-marker');
    };
    let captured: unknown;
    try {
      await prepareInstalledGcpCaptureAccess(owner, request, {
        assertRuntime: () => step('runtime'),
        assertSshClients: () => step('ssh-clients'),
        platform: async () => {
          await step('platform-service');
          return {
            storage: async () => {
              await step('storage');
              return { directory: '/tmp/example-private', owner, verify: async () => {} };
            },
          };
        },
        prepare: async () => {
          await step('keys');
          return { schemaVersion: 1, cePublicKey: 'example-public', observerPublicKey: 'example-observer' };
        },
      });
    } catch (error) {
      captured = error;
    }
    expect(captured).toMatchObject({ code: 'gcp_capture_access_preparation_unavailable', stage: failed });
    expect(JSON.stringify(captured)).not.toContain('private-source-marker');
    expect(calls).toEqual(
      ['runtime', 'ssh-clients', 'platform-service', 'storage', 'keys'].slice(
        0,
        ['runtime', 'ssh-clients', 'platform-service', 'storage', 'keys'].indexOf(failed) + 1,
      ),
    );
  });
}
test('installed preparation returns only the original public result after every ordered prerequisite', async () => {
  const calls: string[] = [];
  const result = { schemaVersion: 1 as const, cePublicKey: 'example-public', observerPublicKey: 'example-observer' };
  const prepared = await prepareInstalledGcpCaptureAccess(owner, request, {
    assertRuntime: async () => {
      calls.push('runtime');
    },
    assertSshClients: async () => {
      calls.push('ssh-clients');
    },
    platform: async () => {
      calls.push('platform-service');
      return {
        storage: async () => {
          calls.push('storage');
          return { directory: '/tmp/example-private', owner, verify: async () => {} };
        },
      };
    },
    prepare: async () => {
      calls.push('keys');
      return result;
    },
  });
  expect(prepared).toBe(result);
  expect(calls).toEqual(['runtime', 'ssh-clients', 'platform-service', 'storage', 'keys']);
});
