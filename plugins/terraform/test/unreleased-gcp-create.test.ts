/** Real signal-free parent failure and original storage; no cloud or guest acceptance. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CeImmutableRecord } from '../../platform/src/ce/deployment-store';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import { recoverClosedGcpCreateReaders, recoverOriginalGcpReaderGroups } from '../src/closed-gcp-create-recovery';
import { durableAbsentGcpCreateSource } from '../src/durable-gcp-create-source';
import { createInstalledCleanupExecutor } from '../src/installed-cleanup-executor';
import { createInstalledGcpInvocationCompiler } from '../src/installed-gcp-invocation';
import {
  createInstalledReaderInputRetention,
  installedCreateReaderReferenceName,
} from '../src/installed-reader-input-retention';
import { readOwnedInstalledInput } from '../src/installed-runtime';
import { closeInstalledOriginalRuntimeSources } from '../src/installed-runtime-source-closure';
import { linuxMonotonicMs } from '../src/linux-clock';
import type { OriginalInputBinding } from '../src/original-input-monitor';
import { createCeTerraformService } from '../src/service';
import { signalFreeGcpCleanupExecutor, signalFreeTerraformExecutor } from '../src/signal-free-executor';
import { recoverUnreleasedGcpCreateSource } from '../src/unreleased-gcp-create';
import { closedReaderGroupFixture } from './closed-reader-group-fixture';

const hash = (raw: Uint8Array | string) => createHash('sha256').update(raw).digest('hex');
async function fixture() {
  const f = await closedReaderGroupFixture();
  const previous = await f.retention.readReference();
  await rm(previous.binding.path);
  await rm(join(f.store.directory, installedCreateReaderReferenceName(f.receipt)));
  await writeFile(join(f.directory, 'plan-receipt.json'), JSON.stringify({ state: 'applying', receipt: f.receipt }), {
    mode: 0o600,
  });
  const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
  const binding = { path: python, sha256: hash(await readFile(python)) };
  const script = join(f.root, 'must-not-execute.py');
  const marker = join(f.root, 'forbidden-submission');
  await writeFile(script, `from pathlib import Path\nPath(${JSON.stringify(marker)}).write_text('not allowed')\n`, {
    mode: 0o400,
  });
  const start = linuxMonotonicMs();
  const group = join(f.store.directory, 'original-failed-group');
  await mkdir(group, { mode: 0o700 });
  const inputs: Record<string, OriginalInputBinding> = {};
  const execute = signalFreeTerraformExecutor({
    python: binding,
    executable: binding,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertOriginal: async () => {},
    beforeRelease: async () => {
      for (const name of ['claim', 'lifetime']) {
        const path = join(group, `${name}.json`);
        await writeFile(path, await readFile(join(f.directory, '.terraform-executor-lock', `${name}.json`)), {
          mode: 0o400,
          flag: 'wx',
        });
        inputs[name] = (await readOwnedInstalledInput(path)).binding;
      }
      throw new Error('Intentional incomplete original capture startup');
    },
    finalCapture: async () => {
      throw new Error('Intentional incomplete original guest capture');
    },
  });
  try {
    await expect(execute({ cwd: f.directory, args: [script], env: {} })).rejects.toThrow();
    await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
    const retention = createInstalledReaderInputRetention({
      store: f.store,
      owner: f.owner,
      executionDirectory: f.directory,
      readInputs: async () => f.readers,
      createReceipt: () => f.receipt,
      executionGroups: () => [{ directory: group, inputs }],
    });
    await retention.retain();
    const claim = await readFile(join(f.directory, '.terraform-executor-lock/claim.json'));
    const failure = await readFile(join(f.directory, '.terraform-executor-lock/capture-unresolved.json'));
    const claimValue = JSON.parse(claim.toString());
    const directories = await readdir(join(f.directory, 'executor-diagnostics'));
    let diagnostic = '';
    for (const name of directories) {
      const path = join(f.directory, 'executor-diagnostics', name);
      const bootstrap = await Bun.file(join(path, 'bootstrap.json')).json();
      if (bootstrap.pid === claimValue.pid) diagnostic = path;
    }
    if (!diagnostic) throw new Error('Original diagnostic fixture missing');
    let runtimeSelections = 0;
    const service = createCeTerraformService(async () => ({ storage: async () => f.store }) as never, {
      resolveRuntime: async () => {
        runtimeSelections++;
        return {
          execute: async () => {
            throw new Error('No executor needed for source inspection');
          },
          googleAdc: {
            accountSha256: hash('principal'),
            audienceSha256: hash('audience'),
            qualificationSha256: hash('qualification'),
            acquire: async () => {
              throw new Error('No authentication needed for source inspection');
            },
          },
        };
      },
    });
    return { ...f, service, marker, claim, failure, diagnostic, runtimeSelections: () => runtimeSelections };
  } catch (error) {
    await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
    await rm(f.root, { recursive: true, force: true });
    throw error;
  }
}
test('owning cleanup issues a distinct unreleased proof while preserving original failed claims', async () => {
  const f = await fixture();
  let cleanup: Awaited<ReturnType<NonNullable<typeof f.service.openGcpCleanupExecution>>> | undefined;
  try {
    cleanup = await f.service.openGcpCleanupExecution?.(f.owner, f.deployment, f.receipt);
    if (!cleanup) throw new Error('Original cleanup source absent');
    expect(Reflect.get(cleanup, 'unreleasedReference')).toBeDefined();
    expect(cleanup.unsubmittedReference).toBeUndefined();
    const reference = cleanup.unreleasedReference;
    if (!reference) throw new Error('Original unreleased reference missing');
    const record = JSON.parse((await f.store.readImmutableBytes(reference)).toString());
    expect(record.kind).toBe('original-installed-gcp-unreleased-create');
    expect(record.nativeExecutorInvoked).toBe(true);
    expect(record.nativeGateReleased).toBe(false);
    expect(record.captureAcceptanceComplete).toBe(false);
    expect(record.createReceipt).toEqual(f.receipt);
    expect((await cleanup.readAbsentState?.())?.presence).toBe('absent');
    await cleanup.assertIndependentClosure();
    expect(await Bun.file(f.marker).exists()).toBe(false);
    expect(await readFile(join(f.directory, '.terraform-executor-lock/claim.json'))).toEqual(f.claim);
    expect(await readFile(join(f.directory, '.terraform-executor-lock/capture-unresolved.json'))).toEqual(f.failure);
    expect(JSON.parse(await readFile(join(f.directory, 'plan-receipt.json'), 'utf8')).state).toBe('applying');
  } finally {
    await cleanup?.close();
    await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);

async function replaceOwned(path: string, bytes: string | Uint8Array) {
  await rm(path);
  await writeFile(path, bytes, { mode: 0o400, flag: 'wx' });
}
for (const fault of [
  'submission-marker',
  'exit-code',
  'foreign-identity',
  'changed-gate',
  'ambiguous-diagnostics',
  'malformed-budget',
  'foreign-failure-reference',
] as const)
  test(`unreleased source rejects unsafe original evidence before selecting a runtime: ${fault}`, async () => {
    const f = await fixture();
    let cleanup: Awaited<ReturnType<NonNullable<typeof f.service.openGcpCleanupExecution>>> | undefined;
    try {
      if (fault === 'submission-marker')
        await writeFile(join(f.diagnostic, 'submission.private.json'), '{"schemaVersion":1}', { mode: 0o400 });
      if (fault === 'exit-code' || fault === 'foreign-identity' || fault === 'foreign-failure-reference') {
        const path = join(f.diagnostic, 'completion.private.json');
        const value = JSON.parse(await readFile(path, 'utf8'));
        if (fault === 'exit-code') value.actualExitCode = 0;
        if (fault === 'foreign-identity') value.identity.pid++;
        if (fault === 'foreign-failure-reference')
          value.startupFailureEvidence[0].path = join(f.root, 'foreign-failure.json');
        await replaceOwned(path, JSON.stringify(value));
      }
      if (fault === 'changed-gate') await replaceOwned(join(f.diagnostic, 'gate.py'), 'print("foreign")\n');
      if (fault === 'ambiguous-diagnostics') {
        const path = join(f.directory, 'executor-diagnostics', '00000000-0000-0000-0000-000000000000');
        await mkdir(path, { mode: 0o700 });
        await copyFile(join(f.diagnostic, 'bootstrap.json'), join(path, 'bootstrap.json'));
      }
      if (fault === 'malformed-budget') {
        const path = join(f.directory, '.terraform-executor-lock/capture-unresolved.json');
        const value = JSON.parse(await readFile(path, 'utf8'));
        value.originalStartMs = String(value.originalStartMs);
        await replaceOwned(path, JSON.stringify(value));
      }
      const open = f.service.openGcpCleanupExecution;
      if (!open) throw new Error('Original cleanup capability missing');
      await expect(
        open(f.owner, f.deployment, f.receipt).then((value) => {
          cleanup = value;
          return value;
        }),
      ).rejects.toThrow();
      expect(f.runtimeSelections()).toBe(0);
      expect(await readFile(join(f.directory, '.terraform-executor-lock/claim.json'))).toEqual(f.claim);
      expect(await Bun.file(f.marker).exists()).toBe(false);
    } finally {
      await cleanup?.close();
      await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
      await rm(f.root, { recursive: true, force: true });
    }
  }, 60000);
test('unreleased original remains guarded across repeated source opens without rewriting receipts', async () => {
  const f = await fixture();
  let reference: CeImmutableRecord | undefined;
  try {
    for (let n = 0; n < 3; n++) {
      const cleanup = await f.service.openGcpCleanupExecution?.(f.owner, f.deployment, f.receipt);
      if (!cleanup) throw new Error('Original cleanup capability missing');
      try {
        expect(cleanup.unreleasedReference).toBeDefined();
        reference ??= cleanup.unreleasedReference;
        expect(cleanup.unreleasedReference).toEqual(reference);
        expect((await cleanup.readAbsentState?.())?.presence).toBe('absent');
        expect(await readFile(join(f.directory, '.terraform-executor-lock/capture-unresolved.json'))).toEqual(
          f.failure,
        );
      } finally {
        await cleanup.close();
      }
    }
    expect(await Bun.file(f.marker).exists()).toBe(false);
  } finally {
    await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);

test('source-owned absence transport uses a separate read-only lock and retains earlier failed cleanup evidence', async () => {
  const f = await fixture();
  const groups = await recoverOriginalGcpReaderGroups(f);
  const absent = await recoverUnreleasedGcpCreateSource({ ...f, capture: groups });
  const durable = durableAbsentGcpCreateSource(absent, f.owner, f.deployment, f.receipt, f.directory);
  const closed = await recoverClosedGcpCreateReaders({ ...f, durable });
  const oldDirectory = join(f.directory, '.terraform-cleanup-executor-lock');
  await mkdir(oldDirectory, { mode: 0o700 });
  const oldPath = join(oldDirectory, 'capture-unresolved.json');
  const oldFailure = Buffer.from('synthetic earlier failed cleanup capture');
  await writeFile(oldPath, oldFailure, { mode: 0o400 });
  const python = process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '';
  const binding = { path: python, sha256: hash(await readFile(python)) };
  const start = linuxMonotonicMs();
  let releases = 0;
  const policy = {
    python: binding,
    executable: binding,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertOriginal: absent.assertOriginal,
    beforeRelease: async () => {
      releases++;
      expect(
        await Bun.file(join(f.directory, '.terraform-absence-verification-executor-lock/claim.json')).exists(),
      ).toBe(true);
    },
    finalCapture: async () => {},
  };
  const execute = createInstalledCleanupExecutor({
    directory: f.directory,
    originalCreate: closed,
    absenceSource: absent,
    python: binding,
    terraform: binding,
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    assertInputs: absent.assertOriginal,
    beforeRelease: policy.beforeRelease,
    finalCapture: policy.finalCapture,
  });
  try {
    await writeFile(
      join(f.directory, 'version'),
      `print('original read-only verification')
`,
      { mode: 0o400 },
    );
    for (const args of [
      ['apply', 'saved.tfplan'],
      ['destroy'],
      ['init', '-backend-config=foreign'],
      ['plan', '-destroy', '-lock=true'],
    ]) {
      await expect(
        Promise.resolve().then(() =>
          signalFreeGcpCleanupExecutor(policy, closed, absent)({ cwd: f.directory, args, env: {} }),
        ),
      ).rejects.toThrow('read-only scope');
    }
    const environment = {
      PATH: '/usr/bin:/bin',
      HOME: '/home/example',
      GOOGLE_APPLICATION_CREDENTIALS: '/tmp/example-adc.json',
      XCSH_API_URL: 'https://tenant.example.test',
      XCSH_API_TOKEN: 'synthetic-token',
    };
    const compile = createInstalledGcpInvocationCompiler({
      directory: f.directory,
      environment,
      absenceSource: absent,
    });
    const planArgs = ['plan', '-input=false', '-lock=false', '-refresh=true', '-out=saved.tfplan', '-destroy'];
    const env = {
      ...environment,
      TF_CLI_CONFIG_FILE: join(f.directory, 'deployment.tfrc'),
      TF_DATA_DIR: join(f.directory, '.terraform'),
      TF_IN_AUTOMATION: '1',
      TF_INPUT: '0',
      TF_WORKSPACE: 'default',
    };
    expect(compile({ cwd: f.directory, args: planArgs, env }).args).toEqual(planArgs);
    expect(() =>
      compile({
        cwd: f.directory,
        args: ['apply', '-input=false', '-lock=true', '-lock-timeout=60s', 'saved.tfplan'],
        env,
      }),
    ).toThrow();
    expect(releases).toBe(0);
    expect((await execute({ cwd: f.directory, args: ['version'], env: {} })).code).toBe(0);
    expect(releases).toBe(1);
    let retired = false;
    await closeInstalledOriginalRuntimeSources({
      active: 0,
      executionDirectory: f.directory,
      groups: [],
      originalCreate: closed,
      absenceSource: absent,
      closeCapture: async () => {},
      retire: () => {
        retired = true;
      },
    });
    expect(retired).toBe(true);
    expect(await readFile(oldPath)).toEqual(oldFailure);
    expect(await readFile(join(f.directory, '.terraform-executor-lock/capture-unresolved.json'))).toEqual(f.failure);
    expect(await Bun.file(join(f.directory, 'terraform.tfstate')).exists()).toBe(false);
    expect(() => signalFreeGcpCleanupExecutor(policy, closed, { ...absent } as never)).toThrow('source-issued');
  } finally {
    closed.close();
    await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-executor-lock'));
    if (await Bun.file(join(f.directory, '.terraform-absence-verification-executor-lock/claim.json')).exists())
      await assertExecutorProcessGroupAbsent(join(f.directory, '.terraform-absence-verification-executor-lock'));
    await rm(f.root, { recursive: true, force: true });
  }
}, 60000);
