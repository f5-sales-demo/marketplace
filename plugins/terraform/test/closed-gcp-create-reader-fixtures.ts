/** Actual shared storage and runner preparation; synthetic closed-reader/credential effects only. */
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { createInstalledReaderInputRetention } from '../src/installed-reader-input-retention';
import { readOwnedInstalledInput } from '../src/installed-runtime';
import { type PlanReceipt, TerraformRunner } from '../src/runner';

const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function closedCreateReaderFixture() {
  const root = await mkdtemp(join(tmpdir(), 'closed-create-readers-'));
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: 'example-project',
    region: 'us-central1',
    deploymentId: 'example',
  } as const;
  const store = await CeDeploymentStore.open(join(root, 'store'), owner);
  const deployment = {
    schemaVersion: 1 as const,
    deploymentId: owner.deploymentId,
    engine: 'terraform' as const,
    scope: { cloud: 'gcp' as const, account: owner.account, region: owner.region },
    terraformVersion: '1.17.3',
    configuration: '{}',
    providerLock: '# synthetic lock',
    backendIdentity: 'local:example',
  };
  await new TerraformRunner(store.directory, async () => {
    throw new Error('Unexpected executor');
  }).prepare(deployment);
  const directory = join(store.directory, owner.deploymentId),
    binary = Buffer.from('synthetic-original-create');
  const receipt: PlanReceipt = {
    schemaVersion: 1,
    engine: 'terraform',
    deploymentId: owner.deploymentId,
    backendIdentity: deployment.backendIdentity,
    configurationSha256: hash(deployment.configuration),
    providerLockSha256: hash(deployment.providerLock),
    planSha256: hash(binary),
    noChanges: false,
    changes: [{ address: 'google_compute_instance.original', type: 'google_compute_instance', actions: ['create'] }],
  };
  await writeFile(join(directory, 'saved.tfplan'), binary, { mode: 0o600 });
  await writeFile(join(directory, 'plan-receipt.json'), JSON.stringify({ state: 'applied', receipt }), { mode: 0o600 });
  const source = join(root, 'reader.json');
  await writeFile(source, '{"original":true}', { mode: 0o400 });
  const readerInputs = { source: (await readOwnedInstalledInput(source)).binding };
  const retention = createInstalledReaderInputRetention({
    store,
    owner,
    executionDirectory: directory,
    readInputs: async () => readerInputs,
    createReceipt: () => receipt,
    executionGroups: () => [],
  });
  await retention.retain();
  let closed = true,
    reads = 0;
  const input = {
    store,
    owner,
    deployment,
    receipt,
    capture: {
      assertIndependentClosure: async () => {
        if (!closed) throw new Error('Original reader still live');
      },
      readReference: async () => {
        reads++;
        return retention.readReference();
      },
    },
  };
  return {
    root,
    directory,
    store,
    owner,
    deployment,
    receipt,
    retention,
    input,
    reads: () => reads,
    live: () => {
      closed = false;
    },
  };
}
