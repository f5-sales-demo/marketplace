import { expect, test } from 'bun:test';
import { GCP_OPERATIONAL_RELEASE_PIN, resolveGcpOperationalRelease } from '../../src/ce/operational-release';

test('current release has no historical fallback or asset request', async () => {
  let calls = 0;
  const fetcher: typeof fetch = Object.assign(
    async () => {
      calls++;
      throw new Error('Unexpected historical request');
    },
    { preconnect: fetch.preconnect },
  );
  expect(GCP_OPERATIONAL_RELEASE_PIN).toBeUndefined();
  expect(await resolveGcpOperationalRelease(fetcher)).toBeUndefined();
  expect(calls).toBe(0);
});
