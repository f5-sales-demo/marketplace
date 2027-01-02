/** Source qualification: real shared storage/session with synthetic cloud and Terraform effects. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CePlatformService } from '../../../platform/src/ce/service';
import { readOwnedInstalledInput } from '../../../terraform/src/installed-runtime';
import {
  type CaptureCleanupInspection,
  type CaptureCleanupRecovery,
  type Executor,
  TerraformRunner,
} from '../../../terraform/src/runner';
import { createCeTerraformService } from '../../../terraform/src/service';
import { applyInitialGcpQualification } from '../../src/ce/initial-qualification-apply';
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

export async function initialCleanupSourceFixture(successful = false) {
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
  const deployment = {
    schemaVersion: 1,
    deploymentId: f.i.deploymentName,
    engine: 'terraform',
    scope: { cloud: 'gcp', account: f.i.project, region: f.i.region },
    terraformVersion: '1.17.3',
    configuration: JSON.stringify(configuration.configuration),
    providerLock: saved.inputs.providerLock,
    backendIdentity: f.receipt.backendIdentity,
  } as const;
  await runner.prepare(deployment);
  const directory = join(f.store.directory, f.i.deploymentName);
  const state = {
    version: 4,
    terraform_version: '1.17.3',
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
  await writeFile(
    join(directory, 'plan-receipt.json'),
    JSON.stringify({ state: successful ? 'applied' : 'applying', receipt: f.receipt }),
    {
      mode: 0o600,
    },
  );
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
    if (!successful || name !== 'capture-unresolved.json')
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
  for (const name of successful
    ? ['claim.json', 'lifetime.json']
    : ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
    inputs[`lock:${name}`] = (await readOwnedInstalledInput(join(lock, name))).binding;
  // Successful shared reads may normally retire an absent executor claim.
  // Capture-reader attribution has its own durable input outside that lock.
  const readerPath = join(f.store.directory, 'original-reader.json');
  if (successful)
    await writeFile(readerPath, JSON.stringify({ schemaVersion: 1, kind: 'synthetic-original-reader', claim }), {
      mode: 0o400,
    });
  const successfulReaders = successful ? { reader: (await readOwnedInstalledInput(readerPath)).binding } : undefined;
  let closed = true,
    credential = f.environment.XCSH_API_TOKEN,
    endpoint = f.environment.XCSH_API_URL;
  const commands: string[][] = [];
  const plans = new Map<string, Record<string, unknown>>();
  let interruptCleanup = false;
  const execute = async (request: { args: string[] }) => {
    commands.push(request.args);
    if (request.args[0] === 'version') return { code: 0, stdout: JSON.stringify({ terraform_version: '1.17.3' }) };
    if (request.args[0] === 'plan') {
      const output = request.args.find((arg) => arg.startsWith('-out='))?.slice(5);
      if (!output) throw new Error('Terraform plan fixture requires an output path');
      const planned = {
        format_version: '1.2',
        terraform_version: '1.17.3',
        errored: false,
        complete: true,
        [['apply', 'able'].join('')]: true,
        resource_changes: state.resources.map((row) => ({
          address: `${row.type}.${row.name}`,
          type: row.type,
          mode: row.mode,
          change: { actions: ['delete'], before: row.instances[0].attributes, after: null, before_sensitive: {} },
        })),
        output_changes: {},
      };
      await writeFile(join(directory, output), Buffer.from(JSON.stringify(planned)), { mode: 0o600 });
      plans.set(output, planned);
      return { code: 0, stdout: '' };
    }
    if (request.args[0] === 'apply') {
      const partial = interruptCleanup;
      interruptCleanup = false;
      if (partial) {
        const removed = state.resources[0];
        const address = `${removed.type}.${removed.name}`;
        const fields = cloud.fields[address];
        if (!fields) throw new Error('Original partial cleanup fixture required');
        cloud.live.delete(String(fields.self_link));
        cloud.fields[address] = null;
        state.resources = state.resources.slice(1);
      } else {
        state.resources = [];
        cloud.live.clear();
        for (const address of cloud.addresses) cloud.fields[address] = null;
      }
      state.serial++;
      await writeFile(join(directory, 'terraform.tfstate'), JSON.stringify(state), { mode: 0o600 });
      return { code: partial ? 1 : 0, stdout: '' };
    }
    const planned = plans.get(request.args[2]);
    if (request.args[0] === 'show' && planned) return { code: 0, stdout: JSON.stringify(planned) };
    if (request.args[0] === 'show')
      return {
        code: 0,
        stdout: JSON.stringify({
          format_version: '1.0',
          terraform_version: '1.17.3',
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
  const execution = Object.freeze({
    execute: execute as Executor,
    openSession: async (recovery?: CaptureCleanupRecovery) => {
      const service = createCeTerraformService(async () => platform, {
        execute: execute as Executor,
        planSource: 'gcp-resource-plan-v1',
        assertApplyReady: inspection.assertIndependentClosure,
        ...(recovery ? { captureCleanup: recovery } : {}),
      });
      return service.open(f.store.owner, deployment, true);
    },
  });
  const args = {
    intent: f.i,
    platform,
    review: plan.record,
    approvedPlanHash: plan.review.planHash,
    inspection,
    api: cloud.runtime.api,
    execute: execute as never,
    execution,
    readerInputs:
      successfulReaders ??
      Object.fromEntries(
        (successful ? ['claim.json', 'lifetime.json'] : ['claim.json', 'lifetime.json', 'capture-unresolved.json']).map(
          (name) => [`lock:${name}`, inputs[`lock:${name}`]],
        ),
      ),
  };
  return {
    ...f,
    cloud,
    lock,
    args,
    commands,
    interruptCleanup: () => {
      interruptCleanup = true;
    },
    change: (mode: string) => {
      if (mode === 'closure') closed = false;
      if (mode === 'credential') credential = 'synthetic-renewed';
      if (mode === 'endpoint') endpoint = 'https://foreign.example.test/';
    },
  };
}
