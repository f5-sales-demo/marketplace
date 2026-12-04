/** Actual owning runner/storage with synthetic provider and capture effects only. */
import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { createInstalledReaderInputRetention } from '../src/installed-reader-input-retention';
import { persistOriginalReaderGroupSet } from '../src/original-reader-group-closure';
import { type Deployment, type Invocation, readOriginalTerraformPlanSource, TerraformRunner } from '../src/runner';
import { createCeTerraformService } from '../src/service';
import { createInstalledGcpCreateSubmission } from '../src/unsubmitted-gcp-create';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function fixture(native = false, copied = false, concurrent = false) {
  const root = await mkdtemp(join(tmpdir(), 'unsubmitted-gcp-create-'));
  roots.push(root);
  const owner = {
    provider: 'gcp' as const,
    engine: 'terraform' as const,
    account: 'example-project',
    region: 'us-central1',
    deploymentId: 'example',
  };
  const store = await CeDeploymentStore.open(join(root, 'store'), owner);
  const directory = join(store.directory, owner.deploymentId);
  const deployment: Deployment = {
    schemaVersion: 1,
    engine: 'terraform',
    deploymentId: owner.deploymentId,
    scope: { cloud: 'gcp', account: owner.account, region: owner.region },
    terraformVersion: '1.17.3',
    backendIdentity: 'local:example',
    configuration: '{"terraform":{"required_version":"= 1.17.3"}}',
    providerLock: '# synthetic locked provider',
  };
  const producer = createInstalledGcpCreateSubmission({ store, owner, deployment });
  let nativeCalls = 0;
  const execute = async (invocation: Invocation) => {
    const command = invocation.args[0];
    if (command === 'plan')
      await writeFile(join(directory, 'saved.tfplan'), 'original-synthetic-plan', { mode: 0o600 });
    if (command === 'apply') {
      const projection = await readOriginalTerraformPlanSource(invocation.originalPlanSource, {
        directory,
        engine: 'terraform',
        deploymentId: owner.deploymentId,
        scope: deployment.scope,
        terraformVersion: deployment.terraformVersion,
        backendIdentity: deployment.backendIdentity,
      });
      await producer.admit(copied ? structuredClone(projection) : projection);
      if (native) {
        const original = producer.invokeNative(async () => {
          nativeCalls++;
          throw new Error('synthetic native invocation failure');
        });
        if (concurrent) {
          const outcomes = await Promise.allSettled([
            original,
            producer.invokeNative(async () => {
              nativeCalls++;
            }),
            producer.retireAndRetain({
              assertIndependentClosure: async () => {
                throw new Error('must not inspect in-flight sources');
              },
              readReference: async () => {
                throw new Error('must not read in-flight sources');
              },
            }),
          ]);
          expect(outcomes[1].status).toBe('rejected');
          expect(outcomes[2].status).toBe('rejected');
          if (outcomes[2].status !== 'rejected') throw new Error('Closure must refuse');
          expect(outcomes[2].reason.message).toContain('in flight');
          if (outcomes[0].status === 'rejected') throw outcomes[0].reason;
        }
        await original;
      }
      throw new Error('synthetic capture preparation failure');
    }
    return {
      code: 0,
      stdout:
        command === 'version'
          ? JSON.stringify({ terraform_version: deployment.terraformVersion })
          : command === 'show'
            ? JSON.stringify({
                format_version: '1.2',
                terraform_version: deployment.terraformVersion,
                complete: true,
                errored: false,
                applyable: true, // codespell:ignore applyable
                resource_changes: [
                  {
                    address: 'google_compute_instance.original',
                    type: 'google_compute_instance',
                    mode: 'managed',
                    change: {
                      actions: ['create'],
                      after: { name: 'original', project: owner.account, zone: 'us-central1-a' },
                      after_unknown: {},
                      after_sensitive: {},
                    },
                  },
                ],
                output_changes: {},
              })
            : '',
    };
  };
  const runner = new TerraformRunner(store.directory, execute, undefined, 'gcp-resource-plan-v1');
  await runner.prepare(deployment);
  const receipt = await runner.plan({});
  await expect(runner.apply(receipt, {})).rejects.toThrow(
    copied
      ? 'unavailable or retired'
      : native
        ? 'synthetic native invocation failure'
        : 'synthetic capture preparation failure',
  );
  const readerInputs = await persistOriginalReaderGroupSet({
    store,
    owner,
    requiredSources: ['factory-preparation'],
    sources: [{ name: 'factory-preparation', attemptCount: 0, witnesses: [] }],
  });
  const retain = createInstalledReaderInputRetention({
    store,
    owner,
    executionDirectory: directory,
    readInputs: async () => readerInputs,
    createReceipt: () => receipt,
    executionGroups: () => [],
  });
  await retain.retain();
  let closed = true;
  const capture = {
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('original reader is still live');
    },
    readReference: () => retain.readReference(),
  };
  return {
    root,
    store,
    directory,
    owner,
    deployment,
    receipt,
    producer,
    capture,
    nativeCalls: () => nativeCalls,
    liveReader: () => {
      closed = false;
    },
  };
}
test('source-issued no-submission proof preserves the real applying checkpoint and absent state', async () => {
  const f = await fixture();
  const reference = await f.producer.retireAndRetain(f.capture);
  expect(reference).toBeDefined();
  if (!reference) throw new Error('Original unsubmitted source missing');
  const record = JSON.parse((await f.store.readImmutableBytes(reference)).toString());
  expect(record.kind).toBe('original-installed-gcp-unsubmitted-create');
  expect(record.nativeExecutorInvoked).toBe(false);
  expect(record.state.presence).toBe('absent');
  expect(record.createReceipt).toEqual(f.receipt);
  expect(Object.keys(record.snapshots)).toHaveLength(6);
  expect(JSON.parse(await readFile(join(f.directory, 'plan-receipt.json'), 'utf8')).state).toBe('applying');
  expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
  expect(await Bun.file(join(f.directory, '.terraform-executor-lock/capture-unresolved.json')).exists()).toBe(false);
  expect(f.nativeCalls()).toBe(0);
  expect(await f.producer.readReference()).toEqual(reference);
});
for (const fault of ['native-invoked', 'copied-source', 'state-present'] as const)
  test(`no-submission proof refuses an unproven outcome: ${fault}`, async () => {
    const f = await fixture(fault === 'native-invoked', fault === 'copied-source');
    if (fault === 'state-present')
      await writeFile(join(f.directory, 'terraform.tfstate'), '{"resources":[]}', { mode: 0o600 });
    expect(await f.producer.retireAndRetain(f.capture)).toBeUndefined();
    await expect(f.producer.readReference()).rejects.toThrow();
    expect((await readdir(f.store.directory)).filter((n) => n.startsWith('immutable-gcp-unsubmitted-'))).toHaveLength(
      0,
    );
  });
for (const fault of ['live-reader', 'replaced-input', 'state-after-publication', 'replaced-proof'] as const)
  test(`original no-submission input guard refuses ${fault}`, async () => {
    const f = await fixture();
    if (fault === 'live-reader') f.liveReader();
    if (fault === 'replaced-input') {
      const path = join(f.directory, 'main.tf.json'),
        raw = await readFile(path);
      await rename(path, `${path}.original`);
      await writeFile(path, raw, { mode: 0o600 });
    }
    if (fault === 'live-reader' || fault === 'replaced-input') {
      await expect(f.producer.retireAndRetain(f.capture)).rejects.toThrow();
      return;
    }
    const ref = await f.producer.retireAndRetain(f.capture);
    if (!ref) throw new Error('Original unsubmitted source missing');
    if (fault === 'state-after-publication')
      await writeFile(join(f.directory, 'terraform.tfstate'), '{"resources":[]}', { mode: 0o600 });
    else {
      const raw = await readFile(ref.binding.path);
      await rename(ref.binding.path, `${ref.binding.path}.original`);
      await writeFile(ref.binding.path, raw, { mode: 0o400 });
    }
    await expect(f.producer.readReference()).rejects.toThrow();
  });
test('concurrent source closure and repeated reads publish one original proof without any native invocation', async () => {
  const f = await fixture();
  const [first, second] = await Promise.all([
    f.producer.retireAndRetain(f.capture),
    f.producer.retireAndRetain(f.capture),
  ]);
  if (!first) throw new Error('Original no-submission proof missing');
  expect(second).toEqual(first);
  const before = (await readdir(f.store.directory)).sort();
  for (let n = 0; n < 2; n++) expect(await f.producer.readReference()).toEqual(first);
  expect((await readdir(f.store.directory)).sort()).toEqual(before);
  await expect(
    f.producer.invokeNative(async () => {
      throw new Error('must not invoke');
    }),
  ).rejects.toThrow('retired');
  expect(f.nativeCalls()).toBe(0);
});

test('retired owning plan leases cannot invoke an original native executor', async () => {
  const f = await fixture();
  let invoked = 0;
  await expect(
    f.producer.invokeNative(async () => {
      invoked++;
    }),
  ).rejects.toThrow();
  expect(invoked).toBe(0);
  await f.producer.retireAndRetain(f.capture);
});
test('concurrent invocation and closure cannot enter a second executor or issue no-submission proof', async () => {
  const f = await fixture(true, false, true);
  expect(f.nativeCalls()).toBe(1);
  expect(await f.producer.retireAndRetain(f.capture)).toBeUndefined();
});

test('the owning service exposes original no-submission evidence only after retirement and refuses a foreign receipt', async () => {
  const f = await fixture();
  let closed = false,
    calls = 0;
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const capture = {
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('Original factory is not closed');
      await f.capture.assertIndependentClosure();
    },
    readReference: f.capture.readReference,
    readUnsubmittedReference: () => f.producer.readReference(),
  };
  const policy = {
    accountSha256: digest('synthetic-principal'),
    audienceSha256: digest('synthetic-client'),
    qualificationSha256: digest('synthetic-qualification'),
    acquire: async () => {
      const bytes = JSON.stringify({
        type: 'authorized_user',
        client_id: 'synthetic-client',
        client_secret: 'synthetic-secret',
        refresh_token: 'synthetic-refresh',
      });
      const path = join(f.store.directory, 'synthetic-adc.json');
      await writeFile(path, bytes, { mode: 0o400 });
      const verifiedAt = Date.now();
      return {
        schemaVersion: 1,
        kind: 'google-adc-snapshot',
        owner: f.owner,
        snapshotPath: path,
        snapshotSha256: digest(bytes),
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
        authenticationReceiptSha256: digest('synthetic-auth'),
        verifiedAt,
        expiresNoEarlierThan: verifiedAt + 3600000,
        assertOriginal: async () => {},
        closeAfterExecutorExit: async () => {
          closed = true;
          await f.producer.retireAndRetain(f.capture);
        },
      };
    },
  };
  const service = createCeTerraformService(async () => ({ storage: async () => f.store }) as never, {
    googleAdc: policy,
    closedGcpCreateReaders: capture,
    execute: async () => {
      calls++;
      throw new Error('No native command may be submitted');
    },
  } as never);
  const session = await service.open(f.owner, f.deployment, true);
  try {
    await session.googleAdcEnvironment?.();
    const method = Reflect.get(session, 'readUnsubmittedGcpCreateReference');
    if (typeof method !== 'function') throw new Error('Owning source no-submission capability missing');
    await expect(method(f.receipt)).rejects.toThrow('retirement');
    await session.closeGoogleAdc?.();
    expect(await method(f.receipt)).toEqual(await f.producer.readReference());
    await expect(method({ ...f.receipt, planSha256: 'f'.repeat(64) })).rejects.toThrow();
    expect(calls).toBe(0);
  } finally {
    await session.closeGoogleAdc?.();
  }
});

test('repeated source closure refuses a changed absence and stays refused after restoration', async () => {
  const f = await fixture();
  await f.producer.retireAndRetain(f.capture);
  const path = join(f.directory, 'terraform.tfstate');
  await writeFile(path, '{"resources":[]}', { mode: 0o600 });
  await expect(f.producer.retireAndRetain(f.capture)).rejects.toThrow();
  await rm(path);
  await expect(f.producer.readReference()).rejects.toThrow();
});

test('a fresh Bun process recovers only the original no-submission proof without creating state or another record', async () => {
  const f = await fixture();
  const reference = await f.producer.retireAndRetain(f.capture);
  if (!reference) throw new Error('Original no-submission proof missing');
  const module = await import('../src/unsubmitted-gcp-create');
  const recover = Reflect.get(module, 'recoverUnsubmittedGcpCreateSource');
  if (typeof recover !== 'function') throw new Error('Durable no-submission recovery missing');
  const source = await recover({ store: f.store, owner: f.owner, deployment: f.deployment, receipt: f.receipt });
  try {
    await source.assertOriginal();
    expect(source.reference).toEqual(reference);
  } finally {
    source.close();
  }
  const payload = join(f.root, 'source-input.json');
  await writeFile(
    payload,
    JSON.stringify({ root: join(f.root, 'store'), owner: f.owner, deployment: f.deployment, receipt: f.receipt }),
    { mode: 0o600 },
  );
  const before = (await readdir(f.store.directory)).sort();
  const script = [
    `import {CeDeploymentStore} from ${JSON.stringify(join(import.meta.dir, '../../platform/src/ce/deployment-store.ts'))};`,
    `import {recoverUnsubmittedGcpCreateSource} from ${JSON.stringify(join(import.meta.dir, '../src/unsubmitted-gcp-create.ts'))};`,
    `const input=await Bun.file(${JSON.stringify(payload)}).json();`,
    'const store=await CeDeploymentStore.open(input.root,input.owner);',
    'const source=await recoverUnsubmittedGcpCreateSource({...input,store});',
    'try {await source.assertOriginal(); console.log(JSON.stringify({reference:source.reference, executionAuthorized:source.executionAuthorized}));} finally {source.close();}',
  ].join('\n');
  const child = Bun.spawn([process.execPath, '-e', script], { stdout: 'pipe', stderr: 'pipe' });
  const [output, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(stderr).toBe('');
  expect(code).toBe(0);
  expect(JSON.parse(output).reference).toEqual(reference);
  expect(JSON.parse(output).executionAuthorized).toBe(false);
  expect((await readdir(f.store.directory)).sort()).toEqual(before);
  expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
});
for (const fault of ['snapshot-replaced', 'state-present', 'wrong-receipt', 'missing-proof'] as const)
  test(`durable source recovery refuses ${fault} without creating another statement`, async () => {
    const f = await fixture();
    const ref = await f.producer.retireAndRetain(f.capture);
    if (!ref) throw new Error('Original no-submission proof missing');
    const record = JSON.parse((await f.store.readImmutableBytes(ref)).toString());
    if (fault === 'snapshot-replaced') {
      const snapshot = record.snapshots['main.tf.json'];
      const raw = await readFile(snapshot.binding.path);
      await rename(snapshot.binding.path, `${snapshot.binding.path}.original`);
      await writeFile(snapshot.binding.path, raw, { mode: 0o400 });
    } else if (fault === 'state-present')
      await writeFile(join(f.directory, 'terraform.tfstate'), '{"resources":[]}', { mode: 0o600 });
    else if (fault === 'missing-proof') await rm(ref.binding.path);
    const before = (await readdir(f.store.directory)).sort();
    const module = await import('../src/unsubmitted-gcp-create');
    const recover = Reflect.get(module, 'recoverUnsubmittedGcpCreateSource');
    if (typeof recover !== 'function') throw new Error('Durable no-submission recovery missing');
    await expect(
      recover({
        store: f.store,
        owner: f.owner,
        deployment: f.deployment,
        receipt: fault === 'wrong-receipt' ? { ...f.receipt, planSha256: 'f'.repeat(64) } : f.receipt,
      }),
    ).rejects.toThrow();
    expect((await readdir(f.store.directory)).sort()).toEqual(before);
  });

test('source-issued no-submission verification permits only empty destroy planning without touching the original executor lock', async () => {
  const f = await fixture();
  await f.producer.retireAndRetain(f.capture);
  const module = await import('../src/unsubmitted-gcp-create');
  const recover = Reflect.get(module, 'recoverUnsubmittedGcpCreateSource');
  if (typeof recover !== 'function') throw new Error('Durable source missing');
  const source = await recover({ store: f.store, owner: f.owner, deployment: f.deployment, receipt: f.receipt });
  const calls: string[][] = [];
  const execute = async (invocation: Invocation) => {
    calls.push(invocation.args);
    if (invocation.args[0] === 'plan')
      await writeFile(join(f.directory, 'saved.tfplan'), 'empty-destroy', { mode: 0o600 });
    return {
      code: 0,
      stdout:
        invocation.args[0] === 'version'
          ? JSON.stringify({ terraform_version: f.deployment.terraformVersion })
          : invocation.args[0] === 'show'
            ? JSON.stringify({
                format_version: '1.2',
                terraform_version: f.deployment.terraformVersion,
                complete: true,
                errored: false,
                applyable: false, // codespell:ignore applyable
                resource_changes: [],
                output_changes: {},
              })
            : '',
    };
  };
  const runner = Reflect.construct(TerraformRunner, [
    f.store.directory,
    execute,
    undefined,
    'gcp-resource-plan-v1',
    source,
  ]) as TerraformRunner;
  try {
    await runner.resume(f.owner.deploymentId, f.deployment);
    await expect(runner.plan({})).rejects.toThrow('destroy');
    await expect(runner.apply(f.receipt, {})).rejects.toThrow('read-only');
    expect(calls).toHaveLength(0);
    const empty = await runner.planDestroy({});
    expect(empty.noChanges).toBe(true);
    expect(empty.changes).toEqual([]);
    expect(empty.operation).toBe('destroy');
    await source.assertOriginal();
    expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
    expect(await Bun.file(join(f.directory, '.terraform-executor-lock/claim.json')).exists()).toBe(false);
    expect(calls.some((args) => args[0] === 'apply')).toBe(false);
  } finally {
    source.close();
  }
});

test('no-submission verification cannot prepare another workspace or resume a different deployment', async () => {
  const f = await fixture();
  await f.producer.retireAndRetain(f.capture);
  const module = await import('../src/unsubmitted-gcp-create');
  const recover = Reflect.get(module, 'recoverUnsubmittedGcpCreateSource');
  if (typeof recover !== 'function') throw new Error('Durable source missing');
  const source = await recover({ store: f.store, owner: f.owner, deployment: f.deployment, receipt: f.receipt });
  const runner = Reflect.construct(TerraformRunner, [
    f.store.directory,
    async () => {
      throw new Error('must not execute');
    },
    undefined,
    'gcp-resource-plan-v1',
    source,
  ]) as TerraformRunner;
  try {
    await expect(
      runner.prepare({ ...f.deployment, deploymentId: 'foreign', backendIdentity: 'local:foreign' }),
    ).rejects.toThrow('resume');
    await expect(runner.resume('foreign')).rejects.toThrow('Original');
    expect(await Bun.file(join(f.store.directory, 'foreign/deployment.json')).exists()).toBe(false);
  } finally {
    source.close();
  }
});

test('the installed cleanup service selects source-issued no-state verification and never allows create or apply', async () => {
  const f = await fixture();
  const reference = await f.producer.retireAndRetain(f.capture);
  if (!reference) throw new Error('Original no-submission reference missing');
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const commands: string[][] = [];
  const policy = {
    accountSha256: digest('synthetic-principal'),
    audienceSha256: digest('synthetic-client'),
    qualificationSha256: digest('synthetic-qualification'),
    closeFailedAcquisition: async () => {},
    acquire: async () => {
      const bytes = JSON.stringify({
        type: 'authorized_user',
        client_id: 'synthetic-client',
        client_secret: 'synthetic-secret',
        refresh_token: 'synthetic-refresh',
      });
      const path = join(f.store.directory, 'synthetic-cleanup-adc.json');
      await writeFile(path, bytes, { mode: 0o400 });
      const verifiedAt = Date.now();
      return {
        schemaVersion: 1,
        kind: 'google-adc-snapshot',
        owner: f.owner,
        snapshotPath: path,
        snapshotSha256: digest(bytes),
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
        authenticationReceiptSha256: digest('synthetic-auth'),
        verifiedAt,
        expiresNoEarlierThan: verifiedAt + 3600000,
        assertOriginal: async () => {},
        closeAfterExecutorExit: async () => {},
      };
    },
  };
  const service = createCeTerraformService(async () => ({ storage: async () => f.store }) as never, {
    resolveRuntime: async () => ({
      googleAdc: policy,
      execute: async (invocation: Invocation) => {
        commands.push(invocation.args);
        if (invocation.args[0] === 'plan')
          await writeFile(join(f.directory, 'saved.tfplan'), 'empty-destroy', { mode: 0o600 });
        return {
          code: 0,
          stdout:
            invocation.args[0] === 'version'
              ? JSON.stringify({ terraform_version: f.deployment.terraformVersion })
              : invocation.args[0] === 'show'
                ? JSON.stringify({
                    format_version: '1.2',
                    terraform_version: f.deployment.terraformVersion,
                    complete: true,
                    errored: false,
                    applyable: false, // codespell:ignore applyable
                    resource_changes: [],
                    output_changes: {},
                  })
                : '',
        };
      },
    }),
  } as never);
  if (!service.openGcpCleanupExecution) throw new Error('Installed cleanup source missing');
  const execution = await service.openGcpCleanupExecution(f.owner, f.deployment, f.receipt);
  try {
    expect(Reflect.get(execution, 'unsubmittedReference')).toEqual(reference);
    const session = await execution.openSession();
    await expect(session.plan({})).rejects.toThrow();
    await expect(session.apply(f.receipt, {})).rejects.toThrow();
    const env = await execution.googleAdcEnvironment();
    const empty = await session.planDestroy(env);
    expect(empty.noChanges).toBe(true);
    expect(empty.changes).toEqual([]);
    expect(commands.some((args) => args[0] === 'apply')).toBe(false);
    expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
  } finally {
    await execution.close();
  }
});
