/** Source qualification: real shared storage/session with synthetic cloud and Terraform effects. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CePlatformService } from '../../../platform/src/ce/service';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import { type CaptureCleanupInspection, TerraformRunner } from '../../../terraform/src/runner';
import { applyInitialGcpQualification } from '../../src/ce/initial-qualification-apply';
import { openInitialGcpCapturedCleanupRuntime } from '../../src/ce/initial-qualification-captured-cleanup';
import { readInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';
import { planInitialGcpQualification } from '../../src/ce/initial-qualification-plan';
import type { GcpTerraformRequestReason } from '../../src/ce/request-reason';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';
import { observerOwnershipFixture } from './observer-ownership-fixtures';

function fieldsToValues(fields: Record<string, unknown>) {
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(fields).sort(([a], [b]) => a.split('.').length - b.split('.').length)) {
    const keys = field.split('.');
    let cursor = result;
    for (let n = 0; n < keys.length - 1; n++) {
      const key = keys[n],
        next = keys[n + 1];
      if (!cursor[key]) cursor[key] = /^\d+$/.test(next) || next === 'length' ? [] : {};
      cursor = cursor[key] as Record<string, unknown>;
    }
    const last = keys.at(-1);
    if (!last) throw new Error('Synthetic field path required');
    if (last === 'length') {
      if (!Array.isArray(cursor)) throw new Error('Synthetic array field required');
      while (cursor.length < Number(value)) cursor.push({});
    } else cursor[last] = value;
  }
  return result;
}

async function fixture() {
  const f = await initialQualificationPlanFixture(),
    cloud = observerOwnershipFixture(f.i);
  const binary = Buffer.from('synthetic-original-initial-create-plan');
  f.receipt.planSha256 = createHash('sha256').update(binary).digest('hex');
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: async () => ({ schemaVersion: 1, planSha256: f.receipt.planSha256, state: 'applying' }),
  });
  const plan = await planInitialGcpQualification(f.runtime as never, f.i, f.sources);
  await applyInitialGcpQualification(f.runtime as never, f.i, plan.record, plan.review.planHash, f.sources);
  const saved = (await f.store.read('gcp-terraform-session-inputs.json')) as {
    inputs: { providerLock: string; requestReason: GcpTerraformRequestReason };
  };
  const observer = f.i.observer;
  if (!observer) throw new Error('Synthetic original observer scope required');
  const configuration = (await import('../../src/ce/observer-plan')).translateGcpTerraformObserverSiteCompute(
    f.i,
    (await import('../../src/ce/terraform-public-artifacts')).GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    observer,
    saved.inputs.requestReason,
  );
  const runner = new TerraformRunner(f.store.directory, async () => ({ code: 0, stdout: '' }));
  await runner.prepare({
    schemaVersion: 1,
    deploymentId: f.i.deploymentName,
    engine: 'terraform',
    scope: { cloud: 'gcp', account: f.i.project, region: f.i.region },
    terraformVersion: '1.17.2',
    configuration: JSON.stringify(configuration.configuration),
    providerLock: saved.inputs.providerLock,
    backendIdentity: f.receipt.backendIdentity,
  });
  const directory = join(f.store.directory, f.i.deploymentName);
  const state = {
    version: 4,
    terraform_version: '1.17.2',
    lineage: 'original-initial-fixture',
    serial: 1,
    outputs: {},
    resources: cloud.addresses.map((address, n) => {
      const [type, name] = address.split('.'),
        fields = cloud.fields[address];
      if (!fields) throw new Error('Synthetic original fields required');
      return {
        mode: 'managed',
        type,
        name,
        instances: [{ attributes: { ...fieldsToValues(fields), id: `original-${n}` } }],
      };
    }),
  };
  await writeFile(join(directory, 'terraform.tfstate'), JSON.stringify(state), { mode: 0o600 });
  await writeFile(join(directory, 'saved.tfplan'), binary, { mode: 0o600 });
  await writeFile(join(directory, 'plan-receipt.json'), JSON.stringify({ state: 'applying', receipt: f.receipt }), {
    mode: 0o600,
  });
  const lock = join(directory, '.terraform-executor-lock');
  await mkdir(lock, { mode: 0o700 });
  const claim = {
    schemaVersion: 2,
    token: '11111111-1111-1111-1111-111111111111',
    pid: 999999999,
    group: 999999999,
    bootId: (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim(),
    processStartTicks: '1',
  };
  for (const [name, mode, value] of [
    ['claim.json', 0o600, claim],
    ['lifetime.json', 0o400, claim],
    ['capture-unresolved.json', 0o400, { schemaVersion: 1 }],
  ] as const)
    await writeFile(join(lock, name), JSON.stringify(value), { mode });
  const inputs = Object.fromEntries(
    await Promise.all(
      [
        'deployment.json',
        'main.tf.json',
        '.terraform.lock.hcl',
        'deployment.tfrc',
        'terraform.tfstate',
        'plan-receipt.json',
        'saved.tfplan',
      ].map(async (name) => [name, (await readOwnedInstalledInput(join(directory, name))).binding]),
    ),
  );
  for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
    inputs[`lock:${name}`] = (await readOwnedInstalledInput(join(lock, name))).binding;
  let closed = true,
    credential = f.environment.XCSH_API_TOKEN,
    endpoint = f.environment.XCSH_API_URL;
  const commands: string[][] = [];
  const execute = async (request: { args: string[] }) => {
    commands.push(request.args);
    if (request.args[0] === 'version') return { code: 0, stdout: JSON.stringify({ terraform_version: '1.17.2' }) };
    if (request.args[0] === 'show')
      return {
        code: 0,
        stdout: JSON.stringify({
          format_version: '1.0',
          terraform_version: '1.17.2',
          values: {
            root_module: {
              resources: state.resources.map((r) => ({
                address: `${r.type}.${r.name}`,
                mode: r.mode,
                type: r.type,
                values: r.instances[0].attributes,
                sensitive_values: {},
              })),
            },
          },
        }),
      };
    return { code: 0, stdout: '' };
  };
  const inspection: CaptureCleanupInspection = {
    directory,
    inputs,
    receipt: f.receipt,
    selections: {},
    environment: f.environment,
    execute: execute as never,
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('Original reader still live');
    },
  };
  const platform = {
    storage: async () => f.store,
    gcpObservations: async () => ({
      teardown: cloud.runtime.observePlatform,
      terraformEnvironment: async () => ({ XCSH_API_URL: endpoint, XCSH_API_TOKEN: credential }),
    }),
  } as unknown as CePlatformService;
  const args = {
    intent: f.i,
    platform,
    review: plan.record,
    approvedPlanHash: plan.review.planHash,
    inspection,
    api: cloud.runtime.api,
    execute: execute as never,
  };
  return {
    ...f,
    cloud,
    lock,
    args,
    commands,
    change: (mode: string) => {
      if (mode === 'closure') closed = false;
      if (mode === 'credential') credential = 'synthetic-renewed';
      if (mode === 'endpoint') endpoint = 'https://foreign.example.test/';
    },
  };
}
test('initial captured cleanup opens the actual shared runner, retains original failed locks and refuses create replay', async () => {
  const f = await fixture(),
    opened = await openInitialGcpCapturedCleanupRuntime(f.args);
  try {
    const proof = await readInitialGcpCleanupOrigin(opened.origin, f.i);
    expect(proof.owned.addresses).toHaveLength(21);
    expect((await opened.runtime.session.readStateIdentity?.())?.lineage).toBe('original-initial-fixture');
    await expect(opened.runtime.session.apply(f.receipt, opened.runtime.environment)).rejects.toThrow();
    expect(f.commands.some((c) => c[0] === 'apply')).toBe(false);
    expect(await Bun.file(join(f.lock, 'capture-unresolved.json')).exists()).toBe(true);
    expect(await Bun.file(join(f.store.directory, 'gcp-tf-public-deployment.json')).exists()).toBe(false);
    f.change('credential');
    await readInitialGcpCleanupOrigin(opened.origin, f.i);
    f.change('endpoint');
    await expect(readInitialGcpCleanupOrigin(opened.origin, f.i)).rejects.toThrow();
  } finally {
    opened.close();
  }
});
test('initial captured cleanup refuses original reader closure before any shared runner command', async () => {
  const f = await fixture();
  f.change('closure');
  await expect(openInitialGcpCapturedCleanupRuntime(f.args)).rejects.toThrow();
  expect(f.commands).toHaveLength(0);
});
