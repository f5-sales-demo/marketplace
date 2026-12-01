import { afterEach } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CeDeploymentStore } from '../../../platform/src/ce/deployment-store';
import type { PlanReceipt } from '../../../terraform/src/runner';
import { fingerprint } from '../../src/ce/discovery';
import { translateGcpTerraformObserverSiteCompute } from '../../src/ce/observer-plan';
import { createGcpTerraformRequestReason } from '../../src/ce/request-reason';
import { publicTerraformContextHash } from '../../src/ce/terraform-context';
import { GCP_OBSERVER_TERRAFORM_ARTIFACTS } from '../../src/ce/terraform-public-artifacts';
import { initialQualificationFixture } from './initial-qualification-fixtures';

export async function initialQualificationPlanFixture() {
  const f = initialQualificationFixture();
  const root = await realpath(await mkdtemp(join(tmpdir(), 'initial-gcp-plan-')));
  // Register in this invocation's test context. A hook registered when a
  // shared fixture module first imports belongs only to that importing file.
  let cleanupPending = true;
  afterEach(async () => {
    if (!cleanupPending) return;
    await rm(root, { recursive: true, force: true });
    cleanupPending = false;
  });
  const store = await CeDeploymentStore.open(root, {
    provider: 'gcp',
    engine: 'terraform',
    account: f.i.project,
    region: f.i.region,
    deploymentId: f.i.deploymentName,
  });
  if (!f.i.observer) throw new Error('Expected observer fixture');
  const reason = createGcpTerraformRequestReason(f.i);
  const configuration = translateGcpTerraformObserverSiteCompute(
    f.i,
    GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    f.i.observer,
    reason,
  );
  const configurationSha256 = createHash('sha256').update(JSON.stringify(configuration.configuration)).digest('hex');
  const inputs = { ...GCP_OBSERVER_TERRAFORM_ARTIFACTS, intent: f.i, requestReason: reason };
  await store.write('gcp-terraform-session-inputs.json', { schemaVersion: 1, inputs });
  await store.write('gcp-terraform-input-identity.json', {
    schemaVersion: 1,
    engine: 'terraform',
    platformContext: f.i.platformContext,
    intentFingerprint: fingerprint(f.i),
    intent: f.i,
    configurationFingerprint: fingerprint(configuration.configuration),
    providerLockSha256: inputs.expectedLockSha256,
    requestReasonFingerprint: fingerprint(reason),
  });
  const environment = { XCSH_API_URL: 'https://example.test/', XCSH_API_TOKEN: 'synthetic-fixture-value' };
  await store.write('gcp-tf-public-platform-context.json', {
    schemaVersion: 1,
    contextHash: publicTerraformContextHash(f.i, environment.XCSH_API_URL),
  });
  const receipt: PlanReceipt = {
    schemaVersion: 1,
    engine: 'terraform',
    deploymentId: f.i.deploymentName,
    backendIdentity: `local:${f.i.deploymentName}`,
    configurationSha256,
    providerLockSha256: inputs.expectedLockSha256.slice(7),
    planSha256: 'a'.repeat(64),
    noChanges: false,
    changes: configuration.inventory.all.map((address) => ({
      address,
      type: address.slice(0, address.indexOf('.')),
      actions: ['create'],
    })),
  };
  const seen = { cloud: 0, platform: 0, plan: 0, apply: 0 };
  const runtime = {
    store,
    environment,
    session: {
      readConfigurationSha256: async () => configurationSha256,
      plan: async () => {
        seen.plan++;
        return structuredClone(receipt);
      },
      apply: async () => {
        seen.apply++;
      },
    },
    api: {
      exec: async () => {
        seen.cloud++;
        return { stdout: '', stderr: 'HTTP404 not found', exitCode: 1 };
      },
    },
    observePlatform: async (siteName: string, tokenName: string) => {
      seen.platform++;
      return { siteName, tokenName, siteAbsent: true, tokenAbsent: true };
    },
  };
  return { ...f, root, store, environment, receipt, seen, runtime, configurationSha256 };
}
