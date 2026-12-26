import { expect, test } from 'bun:test';
import { gcpTeardownResourceObservationArgs } from '../../src/ce/deployment-teardown';
import { validateGcpResourceIdentity } from '../../src/ce/ownership';
import { publicTerraformCloudScope } from '../../src/ce/terraform-public-ownership';
import { intent } from './fixtures';

test('pre-creation cloud scope carries selectors without fabricated numeric identities', () => {
  const i = intent();
  i.engine = 'terraform';
  i.routing.destinationCidrs = [];
  const scope = publicTerraformCloudScope(i);
  expect(scope.length).toBeGreaterThan(0);
  for (const resource of scope) expect(Object.hasOwn(resource, 'id')).toBe(false);
});
test('name-based observation accepts a selector while ownership still requires a real ID', () => {
  const i = intent();
  const selector = {
    kind: 'network' as const,
    project: i.project,
    deploymentName: i.deploymentName,
    engine: 'terraform' as const,
    selfLink: `https://www.googleapis.com/compute/v1/projects/${i.project}/global/networks/outside`,
  };
  expect(gcpTeardownResourceObservationArgs(selector)).toContain(`--project=${i.project}`);
  expect(() =>
    validateGcpResourceIdentity(selector as unknown as import('../../src/ce/ownership').GcpResourceIdentity),
  ).toThrow();
  expect(() => gcpTeardownResourceObservationArgs({ ...selector, id: '0' })).toThrow();
});

import { observeGcpTeardownResource } from '../../src/ce/deployment-teardown';

test.each([123, '18446744073709551616'])(
  'an observed cloud identity cannot be coerced or exceed uint64: %s',
  async (id) => {
    const i = intent();
    const selector = {
      kind: 'network' as const,
      project: i.project,
      deploymentName: i.deploymentName,
      engine: 'terraform' as const,
      selfLink: `https://www.googleapis.com/compute/v1/projects/${i.project}/global/networks/outside`,
    };
    await expect(
      observeGcpTeardownResource(
        {
          exec: async () => ({
            stdout: JSON.stringify({ id, selfLink: selector.selfLink }),
            stderr: '',
            exitCode: 0,
          }),
        },
        selector,
      ),
    ).rejects.toThrow();
  },
);
