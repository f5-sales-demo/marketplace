import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { qualifySalesforceLifecycle } from '../scripts/qualify-salesforce-lifecycle';

test('qualification exercises readiness, reviewed login, and explicit Salesforce pipeline results', async () => {
  const runtime =
    process.env.SALESFORCE_QUALIFICATION_RUNTIME ??
    resolve(import.meta.dir, '../plugins/salesforce/node_modules/@f5-sales-demo/xcsh');
  const receipt = await qualifySalesforceLifecycle(runtime, resolve(import.meta.dir, '../plugins/salesforce'));
  expect(receipt.passed).toBe(true);
  expect(receipt.scenarios).toEqual(
    expect.arrayContaining([
      'cli-missing',
      'expired',
      'permission-denied',
      'network',
      'rate-limited',
      'not-authenticated',
      'invalid-response',
      'ready',
      'ready-setup-zero-effects',
      'unauthenticated-reviewed-browser-login',
      'no-automatic-identity-hints',
      'legacy-hints-removed',
      'no-automatic-identity-reads',
      'explicit-pipeline-result',
      'human-profile',
      'service-profile',
      'unknown-profile',
      'session-theme-and-shutdown',
    ]),
  );
  expect(receipt.setupExecuted).toBe(false);
  expect(receipt.simulatedSetupEffects).toEqual([
    ['sf', 'org', 'login', 'web', '--set-default', '--instance-url', 'https://example.my.salesforce.com'],
  ]);
  expect(receipt.serviceProbed).toBe(false);
  expect(receipt.tools).toHaveLength(8);
});
