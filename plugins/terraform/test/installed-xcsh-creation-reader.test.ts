import { expect, test } from 'bun:test';
import type { InstalledCaptureContext } from '../src/installed-capture-context';
import type { ExecutionCaptureAdmission } from '../src/signal-free-executor';

function fixtureOutput() {
  return Object.freeze({
    read: async () => {
      throw new Error('Offline fixture has no original output capability');
    },
    finish: async () => {
      throw new Error('Offline fixture has no original output capability');
    },
  });
}

async function bridge() {
  return import('../src/installed-xcsh-creation-reader');
}

test('xcsh bridge rejects deserialized authority before filesystem or executor work', async () => {
  const { openInstalledXcshCreationReader } = await bridge();
  let executions = 0;
  const context = {
    schemaVersion: 2,
    kind: 'original-installed-gcp-capture-context',
    owner: { provider: 'gcp', engine: 'terraform' },
    executionDirectory: '/private/foreign',
    budget: { start: 100, deadline: 7200100 },
  } as InstalledCaptureContext;
  const admission = {
    output: fixtureOutput(),
    stdoutPath: join(context.executionDirectory, 'stdout.private'),
    stderrPath: join(context.executionDirectory, 'stderr.private'),
    directory: context.executionDirectory,
    args: ['apply', 'saved.tfplan'],
    identity: { pid: 123, group: 123, start: '100', boot: '11111111-1111-1111-1111-111111111111' },
    originalStartMs: 100,
    originalDeadlineMs: 7200100,
    startupDeadlineMs: 15100,
  } as ExecutionCaptureAdmission;
  await expect(
    openInstalledXcshCreationReader(
      context,
      admission,
      JSON.parse(JSON.stringify({ schemaVersion: 1, kind: 'prepared-original-creation-scope' })),
      {
        executorFactory: () => {
          executions++;
          throw new Error('must not execute');
        },
        clock: () => 200,
      },
    ),
  ).rejects.toThrow();
  expect(executions).toBe(0);
});

test('xcsh bridge cannot accept copied reader results as original evidence', async () => {
  const { readOriginalInstalledXcshCreation } = await bridge();
  for (const value of [{}, { schemaVersion: 1, kind: 'original-xcsh-creation-result', complete: true }])
    await expect(readOriginalInstalledXcshCreation(value as never)).rejects.toThrow('original');
});

test('xcsh bridge production cannot substitute an offline clock', async () => {
  const { openInstalledXcshCreationReader } = await bridge();
  await expect(
    openInstalledXcshCreationReader(
      {} as InstalledCaptureContext,
      {} as ExecutionCaptureAdmission,
      {},
      { clock: () => 0 },
    ),
  ).rejects.toThrow('clock');
});

import { createHash, createPublicKey, verify } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstalledCaptureContext } from '../src/installed-capture-context';
import { inspectInstalledCaptureScripts, readOwnedInstalledInput } from '../src/installed-runtime';
import { linuxMonotonicMs } from '../src/linux-clock';
import { closePreparedCreationScope, prepareOriginalCreationScope } from '../src/prepared-creation-scope';
import { type Deployment, type Invocation, readOriginalTerraformPlanSource, TerraformRunner } from '../src/runner';
import type { SignalFreeExecutionPolicy } from '../src/signal-free-executor';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function scoped(
  run: (context: InstalledCaptureContext, admission: ExecutionCaptureAdmission, packet: unknown) => Promise<void>,
  includeSite = false,
  pendingTokens = 0,
  consume = false,
  providerVersion: '15.17.23' = '15.17.23',
  nativeReader = false,
  operationRemainingMs = 7200000,
) {
  const root = await mkdtemp(join(tmpdir(), 'xcsh-bridge-fixture-'));
  const deployment: Deployment = {
    schemaVersion: 1,
    deploymentId: 'ce-bridge-test',
    engine: 'terraform',
    scope: { cloud: 'gcp', account: 'example-project', region: 'us-central1' },
    terraformVersion: '1.17.3',
    configuration: '{"terraform":{"required_version":"= 1.17.3"}}',
    providerLock: '# fixture lock',
    backendIdentity: 'local:ce-bridge-test',
  };
  const runner = new TerraformRunner(
    root,
    async (request: Invocation) => {
      if (request.args[0] === 'plan')
        await writeFile(join(request.cwd, 'saved.tfplan'), 'original-bridge-plan', { mode: 0o600 });
      if (request.args[0] === 'apply') {
        const adc = join(request.cwd, 'adc.private'),
          platform = join(request.cwd, 'platform.private');
        await writeFile(
          adc,
          JSON.stringify({
            type: 'authorized_user',
            client_id: 'example-client',
            client_secret: 'example-secret',
            refresh_token: 'example-refresh',
            quota_project_id: 'example-project',
          }),
          { mode: 0o400 },
        );
        await writeFile(platform, 'original-platform', { mode: 0o400 });
        // Offline executor fixtures simulate already-verified binary labels; no binary is executed.
        const fakeBinding = async (path: string, digest: string) => {
          await writeFile(path, 'synthetic-offline-binary', { mode: 0o500 });
          return { ...(await readOwnedInstalledInput(path)).binding, sha256: digest };
        };
        const inputs = {
          ...(await inspectInstalledCaptureScripts()),
          python: nativeReader
            ? (await readOwnedInstalledInput(process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '')).binding
            : await fakeBinding(
                join(request.cwd, 'python.fixture'),
                'aac3ade3f7d90fbf63e3ea0c46120a0cfbd159e1e503dde04721979507a1548b',
              ),
          terraform: await fakeBinding(
            join(request.cwd, 'terraform.fixture'),
            '1adb12a74e822f9e41db5716c1b07e361bd488aaf984d5bb6b315ec07b2b7525',
          ),
          adc: (await readOwnedInstalledInput(adc)).binding,
          platform: (await readOwnedInstalledInput(platform)).binding,
          'workspace:main.tf.json': (await readOwnedInstalledInput(join(request.cwd, 'main.tf.json'))).binding,
          'workspace:.terraform.lock.hcl': (await readOwnedInstalledInput(join(request.cwd, '.terraform.lock.hcl')))
            .binding,
        };
        const providerDirectory = join(
          request.cwd,
          `.terraform/providers/registry.terraform.io/f5-sales-demo/xcsh/${providerVersion}/linux_amd64`,
        );
        await mkdir(providerDirectory, { recursive: true, mode: 0o700 });
        const ownedProvider = join(providerDirectory, `terraform-provider-xcsh_v${providerVersion}`);
        const provider = await fakeBinding(
          ownedProvider,
          'af84ea1ec6f837e9b600c699180d32917d2f8b4365fdad29c25213c03821f373',
        );
        const started = linuxMonotonicMs() - 7200000 + operationRemainingMs;
        const context = createInstalledCaptureContext({
          owner: {
            provider: 'gcp',
            engine: 'terraform',
            account: 'example-project',
            region: 'us-central1',
            deploymentId: deployment.deploymentId,
          },
          executionDirectory: request.cwd,
          budget: { start: started, deadline: started + 7200000 },
          environment: {
            GOOGLE_APPLICATION_CREDENTIALS: adc,
            XCSH_API_URL: 'https://example.com',
            XCSH_API_TOKEN: 'example-token',
          },
          authentication: {
            accountSha256: sha(Buffer.from('principal@example.com')),
            audienceSha256: sha(Buffer.from('example-client')),
            snapshotSha256: inputs.adc.sha256,
          },
          inputs,
          assertInputs: async () => {},
          assertWithinDeadline: async () => {},
          readProviderInputs: async () => ({
            [`registry.terraform.io/f5-sales-demo/xcsh:terraform-provider-xcsh_v${providerVersion}`]: provider,
          }),
          readOriginalPlanSource: () =>
            readOriginalTerraformPlanSource(request.originalPlanSource, {
              directory: request.cwd,
              engine: 'terraform',
              deploymentId: deployment.deploymentId,
              scope: deployment.scope,
              terraformVersion: deployment.terraformVersion,
              backendIdentity: deployment.backendIdentity,
            }),
        });
        const packet = await prepareOriginalCreationScope(context);
        if (consume) {
          const { createInstalledGcpInvocationCompiler } = await import('../src/installed-gcp-invocation');
          const environment = { PATH: '/usr/bin:/bin', HOME: tmpdir(), ...context.environment };
          createInstalledGcpInvocationCompiler({
            directory: request.cwd,
            environment,
            readPreparedCreationScope: () => packet,
          } as Parameters<typeof createInstalledGcpInvocationCompiler>[0])({
            ...request,
            env: { ...request.env, ...environment },
          });
        }
        const admission = {
          output: fixtureOutput(),
          stdoutPath: join(request.cwd, 'stdout.private'),
          stderrPath: join(request.cwd, 'stderr.private'),
          directory: request.cwd,
          args: request.args,
          identity: { pid: 1234, group: 1234, start: '100', boot: '11111111-1111-1111-1111-111111111111' },
          originalStartMs: started,
          originalDeadlineMs: started + 7200000,
          startupDeadlineMs: linuxMonotonicMs() + 15000,
        } as ExecutionCaptureAdmission;
        try {
          await run(context, admission, packet);
        } finally {
          closePreparedCreationScope(packet);
        }
      }
      return {
        code: 0,
        stdout:
          request.args[0] === 'version'
            ? JSON.stringify({ terraform_version: '1.17.3' })
            : request.args[0] === 'show'
              ? JSON.stringify({
                  format_version: '1.2',
                  terraform_version: '1.17.3',
                  complete: true,
                  errored: false,
                  applyable: true, // codespell:ignore applyable -- exact Terraform JSON field
                  resource_changes: [
                    {
                      address: 'xcsh_token.token',
                      type: 'xcsh_token',
                      mode: 'managed',
                      change: {
                        actions: ['create'],
                        after: { name: 'example-token', namespace: 'system' },
                        after_unknown: {},
                      },
                    },
                  ],
                  ...(includeSite
                    ? {
                        resource_changes: [
                          {
                            address: 'xcsh_token.token',
                            type: 'xcsh_token',
                            mode: 'managed',
                            change: {
                              actions: ['create'],
                              after: { name: 'example-token', namespace: 'system' },
                              after_unknown: {},
                            },
                          },
                          {
                            address: 'xcsh_securemesh_site_v2.site',
                            type: 'xcsh_securemesh_site_v2',
                            mode: 'managed',
                            change: {
                              actions: ['create'],
                              after: { name: 'example-site', namespace: 'system' },
                              after_unknown: {},
                            },
                          },
                          ...Array.from({ length: pendingTokens }, (_, index) => ({
                            address: `xcsh_token.pending_${index}`,
                            type: 'xcsh_token',
                            mode: 'managed',
                            change: {
                              actions: ['create'],
                              after: { name: `pending-token-${index}`, namespace: 'system' },
                              after_unknown: {},
                            },
                          })),
                        ],
                      }
                    : {}),
                  output_changes: {},
                })
              : '',
      };
    },
    undefined,
    'gcp-resource-plan-v1',
  );
  try {
    await runner.prepare(deployment);
    const plan = await runner.plan({});
    await runner.apply(plan, {});
  } finally {
    await rm(root, { recursive: true });
  }
}

const fakeExecutor =
  (
    mutate: (
      value: Record<string, unknown>,
      request: Record<string, unknown>,
      directory: string,
    ) => void | Promise<void> = () => {},
  ) =>
  (policy: SignalFreeExecutionPolicy) =>
  async (invocation: Invocation) => {
    await policy.assertOriginal();
    const reader = { pid: 2234, group: 2234, start: '101', boot: '11111111-1111-1111-1111-111111111111' };
    const path = invocation.args[invocation.args.indexOf('--request') + 1];
    const raw = await readFile(path),
      request = JSON.parse(raw.toString());
    await policy.beforeRelease?.({ identity: reader } as ExecutionCaptureAdmission);
    const began = linuxMonotonicMs();
    const base = {
      schemaVersion: 1,
      requestSha256: sha(raw),
      executor: request.executor,
      reader,
      scopeSha256: request.scope.planSha256,
      scopeFileSha256: request.scope.sha256,
      windowStartedMs: began,
      windowDeadlineMs: Math.min(began + request.windowMs, request.deadlineMs - 300000),
      executionAuthorized: false,
      signalsSent: false,
      cloudSubmissions: 0,
    };
    await writeFile(
      join(invocation.cwd, 'xcsh-ready.private.json'),
      JSON.stringify({ ...base, kind: 'original-xcsh-creation-ready' }),
      { mode: 0o400, flag: 'wx' },
    );
    await Bun.sleep(50);
    const result = {
      ...base,
      kind: 'original-xcsh-creation-result',
      finishedMs: linuxMonotonicMs(),
      complete: true,
      targetCount: 1,
      witnessCount: 1,
      incompletePids: [],
      receipts: [
        {
          schema_version: 1,
          scope_sha256: request.scope.planSha256,
          scope_file_sha256: request.scope.sha256,
          target: request.scope.targets[0],
          nonce: 'a'.repeat(32),
          creation_identity_sha256: 'b'.repeat(64),
          process: {
            pid: 3334,
            parent_pid: request.executor.pid,
            start_ticks: '102',
            boot_id_sha256: sha(Buffer.from(`${request.executor.boot}\n`)),
            executable_sha256: request.executables.xcsh.sha256,
            executable_device: 1,
            executable_inode: 2,
          },
        },
      ],
    };
    await mutate(result, request, invocation.cwd);
    await writeFile(join(invocation.cwd, 'xcsh-result.private.json'), JSON.stringify(result), {
      mode: 0o400,
      flag: 'wx',
    });
    await policy.finalCapture({
      identity: reader,
      pid: reader.pid,
      submitted: true,
      actualExitCode: 0,
      originalGroupClosed: true,
      signalsSent: false,
      originalDeadlineMs: policy.originalDeadlineMs,
      invocationStartedMs: began,
      finalStartedMs: linuxMonotonicMs(),
      finalDeadlineMs: linuxMonotonicMs() + 300000,
      finishedMs: linuxMonotonicMs(),
      stdoutPath: join(invocation.cwd, 'out'),
      stderrPath: join(invocation.cwd, 'err'),
    });
    return { code: 0, stdout: '' };
  };

test('xcsh closure collector refuses deserialized and synthetic reader authority', async () => {
  const { collectInstalledOriginalXcshReaderClosures } = await bridge();
  for (const value of [null, {}, { kind: 'original-xcsh-creation-result', complete: true }])
    await expect(collectInstalledOriginalXcshReaderClosures(value)).rejects.toThrow('source-issued');
  await scoped(async (context, admission, packet) => {
    const reader = await (await bridge()).openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(),
    });
    await reader.completed;
    await expect(collectInstalledOriginalXcshReaderClosures(reader)).rejects.toThrow('native');
    await reader.closeAfterExecutorExit();
  });
});

test('original native xcsh failure retains physical closure independently of failed capture and lock', async () => {
  const { CeDeploymentStore } = await import('../../platform/src/ce/deployment-store');
  const { assertOriginalReaderGroupClosure, persistOriginalReaderGroupSet, assertOriginalReaderGroupInputs } =
    await import('../src/original-reader-group-closure');
  const { retainOwnedTestCapture } = await import('./retained-test-capture');
  await scoped(
    async (context, admission, packet) => {
      const module = await bridge();
      // Real shipped Python/native gate; deliberately invalid offline Terraform input must fail.
      // No provider or cloud operation is executed; this is a process-closure regression.
      const reader = await module.openInstalledXcshCreationReader(context, admission, packet);
      try {
        await expect(module.collectInstalledOriginalXcshReaderClosures({ ...reader })).rejects.toThrow('source-issued');
        await expect(module.collectInstalledOriginalXcshReaderClosures(reader)).rejects.toThrow('terminal');
        await expect(reader.completed).rejects.toThrow();
        await expect(reader.closeAfterExecutorExit()).rejects.toThrow();
        const witnesses = await module.collectInstalledOriginalXcshReaderClosures(reader);
        expect(witnesses).toHaveLength(1);
        const witness = witnesses[0];
        expect(witness.physicalGroupAbsent).toBe(true);
        expect(witness.captureComplete).toBe(false);
        expect(witness.executionAccepted).toBe(false);
        expect(witness.origin?.kind).toBe('original-installed-xcsh-reader-origin');
        if (witness.origin?.kind !== 'original-installed-xcsh-reader-origin')
          throw new Error('Original xcsh reader origin required');
        expect(witness.origin?.owner).toEqual(context.owner);
        const failedPath = join(witness.directory, '.terraform-executor-lock/capture-unresolved.json');
        const failedBytes = await readFile(failedPath);
        await assertOriginalReaderGroupClosure(witness);
        for (const change of [
          { owner: { ...context.owner, deploymentId: 'foreign' } },
          { parent: { ...admission.identity, start: '1' } },
          { planSha256: 'f'.repeat(64) },
          { providerSha256: 'f'.repeat(64) },
          { request: { ...witness.origin.request, sha256: 'f'.repeat(64) } },
          { admission: { ...witness.origin.admission, sha256: 'f'.repeat(64) } },
          { preparedScope: { ...witness.origin.preparedScope, sha256: 'f'.repeat(64) } },
        ])
          await expect(
            assertOriginalReaderGroupClosure({ ...witness, origin: { ...witness.origin, ...change } }),
          ).rejects.toThrow();
        const store = await CeDeploymentStore.open(
          join(context.executionDirectory, 'xcsh-closure-proof'),
          context.owner,
        );
        const source = { name: 'xcsh', attemptCount: 1, witnesses };
        const inputs = await persistOriginalReaderGroupSet({
          store,
          owner: context.owner,
          requiredSources: ['xcsh'],
          sources: [source],
        });
        await assertOriginalReaderGroupInputs({ inputs, owner: context.owner, requiredSources: ['xcsh'] });
        const foreign = { ...context.owner, deploymentId: 'foreign' };
        const foreignStore = await CeDeploymentStore.open(
          join(context.executionDirectory, 'foreign-closure-proof'),
          foreign,
        );
        await expect(
          persistOriginalReaderGroupSet({
            store: foreignStore,
            owner: foreign,
            requiredSources: ['xcsh'],
            sources: [source],
          }),
        ).rejects.toThrow('owner');
        expect(await readFile(failedPath)).toEqual(failedBytes);
        await expect(
          persistOriginalReaderGroupSet({
            store,
            owner: context.owner,
            requiredSources: ['xcsh'],
            sources: [{ ...source, attemptCount: 2 }],
          }),
        ).rejects.toThrow('coverage');
        const capturePath = witness.inputs.capture.path;
        const captureBytes = await readFile(capturePath);
        await rename(capturePath, `${capturePath}.original`);
        await writeFile(capturePath, captureBytes, { mode: 0o400, flag: 'wx' });
        await expect(module.collectInstalledOriginalXcshReaderClosures(reader)).rejects.toThrow();
        await expect(
          assertOriginalReaderGroupInputs({ inputs, owner: context.owner, requiredSources: ['xcsh'] }),
        ).rejects.toThrow();
        expect(await readFile(failedPath)).toEqual(failedBytes);
      } finally {
        await reader.completed.catch(() => {});
        const retained = await retainOwnedTestCapture(context.executionDirectory, 'xcsh-native-failure', 'failure');
        console.info(JSON.stringify({ kind: 'private-native-capture-retained', ...retained }));
      }
    },
    false,
    0,
    false,
    '15.17.23',
    true,
  );
}, 120_000);

test('source-issued scope produces an opaque reader result and preserves private raw evidence', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(),
    });
    const ready = await reader.ready;
    expect(ready.executor).toEqual(admission.identity);
    const result = await reader.completed;
    expect(result.complete).toBe(true);
    const raw = await module.readOriginalInstalledXcshCreation(result);
    expect(JSON.parse(raw.toString()).receipts).toHaveLength(1);
    await expect(module.readOriginalInstalledXcshCreation({ ...result })).rejects.toThrow('original');
    await reader.closeAfterExecutorExit();
    await expect(module.readOriginalInstalledXcshCreation(result)).rejects.toThrow('retired');
  });
});

test('same-shaped capture context cannot inherit the prepared scope authority', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    await expect(
      module.openInstalledXcshCreationReader({ ...context }, admission, packet, { executorFactory: fakeExecutor() }),
    ).rejects.toThrow();
  });
});

for (const mutation of ['wrong-parent', 'wrong-scope', 'unsafe-pid', 'duplicate-target', 'authority-flag'] as const) {
  test(`xcsh reader result rejects ${mutation}`, async () => {
    await scoped(async (context, admission, packet) => {
      const module = await bridge();
      const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
        executorFactory: fakeExecutor((value) => {
          if (mutation === 'wrong-parent') (value.executor as { pid: number }).pid++;
          if (mutation === 'wrong-scope') value.scopeSha256 = 'd'.repeat(64);
          if (mutation === 'unsafe-pid')
            (value.receipts as { process: { pid: number } }[])[0].process.pid = Number.MAX_SAFE_INTEGER + 1;
          if (mutation === 'duplicate-target') (value.receipts as unknown[]).push((value.receipts as unknown[])[0]);
          if (mutation === 'authority-flag') value.executionAuthorized = true;
        }),
      });
      await reader.ready;
      await expect(reader.completed).rejects.toThrow();
      await expect(reader.closeAfterExecutorExit()).rejects.toThrow();
    });
  });
}

test('xcsh bridge allows only one reader opening for an original prepared scope', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    let executions = 0;
    const factory = (policy: SignalFreeExecutionPolicy) => {
      executions++;
      return fakeExecutor()(policy);
    };
    const opened = await Promise.allSettled([
      module.openInstalledXcshCreationReader(context, admission, packet, { executorFactory: factory }),
      module.openInstalledXcshCreationReader(context, admission, packet, { executorFactory: factory }),
    ]);
    for (const result of opened) {
      if (result.status === 'fulfilled') {
        await result.value.ready;
        await result.value.completed;
        await result.value.closeAfterExecutorExit();
      }
    }
    expect(opened.filter((value) => value.status === 'fulfilled')).toHaveLength(1);
    expect(executions).toBe(1);
    await expect(
      module.openInstalledXcshCreationReader(context, admission, packet, { executorFactory: factory }),
    ).rejects.toThrow('opened');
  });
});

for (const phase of ['factory', 'invocation'] as const) {
  test(`xcsh bridge retains startup failure and refuses replay after synchronous ${phase} failure`, async () => {
    await scoped(async (context, admission, packet) => {
      const module = await bridge();
      let executions = 0;
      const failure = new Error(`fixture ${phase} startup failure`);
      const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
        executorFactory: () => {
          executions++;
          if (phase === 'factory') throw failure;
          return () => {
            throw failure;
          };
        },
      });
      await expect(reader.ready).rejects.toThrow('startup failure');
      await expect(reader.completed).rejects.toThrow('startup failure');
      await expect(reader.assertOriginal()).rejects.toThrow('retired');
      const directories = await (await import('node:fs/promises')).readdir(context.executionDirectory);
      expect(directories.filter((name) => name.startsWith('xcsh-creation-readers-'))).toHaveLength(1);
      const failureDirectory = directories.find((name) => name.startsWith('xcsh-creation-readers-'));
      if (!failureDirectory) throw new Error('Original failure directory missing');
      const retained = await readOwnedInstalledInput(
        join(context.executionDirectory, failureDirectory, 'bridge-failure.private.json'),
      );
      const evidence = JSON.parse(retained.bytes.toString());
      expect(evidence.kind).toBe('original-xcsh-bridge-failure');
      expect(evidence.requestSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(evidence.executor).toEqual(admission.identity);
      expect(evidence.complete).toBe(false);
      expect(evidence.executionAuthorized).toBe(false);
      expect(evidence.signalsSent).toBe(false);
      expect(evidence.error.message).toBe(failure.message);
      expect(Number(retained.binding.expectedIdentity?.mode) % 512).toBe(0o400);
      await expect(
        module.openInstalledXcshCreationReader(context, admission, packet, {
          executorFactory: () => {
            executions++;
            throw failure;
          },
        }),
      ).rejects.toThrow('opened');
      expect(executions).toBe(1);
    });
  });
}

import { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { originalGcpBootstrapSource } from '../../platform/src/ce/gcp-bootstrap-evidence';
import { createGcpLifecycleHttpPort } from '../../platform/src/ce/gcp-http';
import { openGcpLifecycleHttpCapture } from '../../platform/src/ce/gcp-http-capture';

test('original creation body joins require original reader and HTTP issuers before apply finishes', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await import('../src/xcsh-creation-body');
    const uid = 'synthetic-original-creation-uid';
    const reader = await (await bridge()).openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor((result) => {
        (result.receipts as { creation_identity_sha256: string }[])[0].creation_identity_sha256 = sha(Buffer.from(uid));
      }),
    });
    await reader.ready;
    const result = await reader.completed;
    const storeRoot = await mkdtemp(join(tmpdir(), 'creation-body-store-'));
    try {
      const store = await CeDeploymentStore.open(storeRoot, context.owner);
      const capture = await openGcpLifecycleHttpCapture(store, context.assertInputs, {
        siteNames: [],
        tokenNames: ['example-token'],
      });
      const port = createGcpLifecycleHttpPort(
        context.environment.XCSH_API_URL,
        context.environment.XCSH_API_TOKEN,
        async () =>
          Response.json({
            metadata: { name: 'example-token', namespace: 'system' },
            system_metadata: { uid },
            spec: { content: 'synthetic-private-bootstrap' },
          }),
        capture,
      );
      const response = await port.read('/api/register/namespaces/system/tokens/example-token');
      if (!response) throw new Error('Original fixture response missing');
      const body = await capture.read(capture.evidenceFor(response));
      const input = {
        context,
        packet,
        result,
        platform: originalGcpBootstrapSource,
        body,
        target: { type_name: 'xcsh_token' as const, namespace: 'system' as const, name: 'example-token' },
      };
      const evidence = await module.joinOriginalXcshCreationBody(input);
      expect(evidence.originalCreationCorroborated).toBe(true);
      expect(evidence.bootstrapOwnershipQualified).toBe(false);
      expect(evidence.creationIdentitySha256).toBe(sha(Buffer.from(uid)));
      expect(JSON.stringify(evidence)).not.toContain('synthetic-private-bootstrap');
      expect(await module.readOriginalXcshCreationBody(evidence)).toBe(body);
      await expect(module.readOriginalXcshCreationBody({ ...evidence })).rejects.toThrow('Original');
      for (const change of [
        { ...input, result: { ...result } },
        { ...input, context: { ...context } },
        { ...input, body: { ...body } },
        { ...input, target: { ...input.target, name: 'foreign-token' } },
      ])
        await expect(module.joinOriginalXcshCreationBody(change)).rejects.toThrow();
      for (const [origin, credential] of [
        ['https://foreign.example.com', context.environment.XCSH_API_TOKEN],
        [context.environment.XCSH_API_URL, 'rotated-platform-credential'],
      ]) {
        const other = createGcpLifecycleHttpPort(
          origin,
          credential,
          async () =>
            Response.json({ metadata: { name: 'example-token', namespace: 'system' }, system_metadata: { uid } }),
          capture,
        );
        const value = await other.read('/api/register/namespaces/system/tokens/example-token');
        if (!value) throw new Error('Original fixture response missing');
        const foreignBody = await capture.read(capture.evidenceFor(value));
        await expect(module.joinOriginalXcshCreationBody({ ...input, body: foreignBody })).rejects.toThrow(
          'authenticated',
        );
      }
      const wallClock = Date.now;
      try {
        Date.now = () => Date.parse(body.evidence.startedAt) + 300000;
        await expect(module.joinOriginalXcshCreationBody(input)).rejects.toThrow('freshness');
      } finally {
        Date.now = wallClock;
      }
      body.bytes[0] ^= 1;
      await expect(module.readOriginalXcshCreationBody(evidence)).rejects.toThrow();
      body.bytes[0] ^= 1;
      await expect(module.readOriginalXcshCreationBody(evidence)).rejects.toThrow('retired');
    } finally {
      await reader.closeAfterExecutorExit();
      await rm(storeRoot, { recursive: true });
    }
  });
});

test('a fresh authenticated body cannot replace the original creation UID', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await import('../src/xcsh-creation-body');
    const reader = await (await bridge()).openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(),
    });
    await reader.ready;
    const result = await reader.completed;
    const storeRoot = await mkdtemp(join(tmpdir(), 'creation-body-replacement-'));
    try {
      const store = await CeDeploymentStore.open(storeRoot, context.owner);
      const capture = await openGcpLifecycleHttpCapture(store, context.assertInputs, {
        siteNames: [],
        tokenNames: ['example-token'],
      });
      const port = createGcpLifecycleHttpPort(
        context.environment.XCSH_API_URL,
        context.environment.XCSH_API_TOKEN,
        async () =>
          Response.json({
            metadata: { name: 'example-token', namespace: 'system' },
            system_metadata: { uid: 'foreign-original-uid' },
          }),
        capture,
      );
      const response = await port.read('/api/register/namespaces/system/tokens/example-token');
      if (!response) throw new Error('Original fixture response missing');
      const body = await capture.read(capture.evidenceFor(response));
      await expect(
        module.joinOriginalXcshCreationBody({
          context,
          packet,
          result,
          platform: originalGcpBootstrapSource,
          body,
          target: { type_name: 'xcsh_token', namespace: 'system', name: 'example-token' },
        }),
      ).rejects.toThrow('identity');
    } finally {
      await reader.closeAfterExecutorExit();
      await rm(storeRoot, { recursive: true });
    }
  });
});

for (const providerVersion of ['15.17.23'] as const) {
  for (const finalWriteFailure of [false, true]) {
    test(`preapply bootstrap original checkout and source retirement (provider: ${providerVersion}, final write failure: ${finalWriteFailure})`, async () => {
      await scoped(
        async (context, admission, packet) => {
          const module = await import('../src/gcp-preapply-bootstrap');
          const bodyModule = await import('../src/xcsh-creation-body');
          const uids = { site: 'synthetic-original-site-uid', token: 'synthetic-original-token-uid' };
          const reader = await (await bridge()).openInstalledXcshCreationReader(context, admission, packet, {
            executorFactory: fakeExecutor((value) => {
              const receipt = (value.receipts as Record<string, unknown>[])[0];
              value.targetCount = 2;
              value.receipts = [
                {
                  ...receipt,
                  target: { type_name: 'xcsh_securemesh_site_v2', name: 'example-site', namespace: 'system' },
                  nonce: 'a'.repeat(32),
                  creation_identity_sha256: sha(Buffer.from(uids.site)),
                },
                {
                  ...receipt,
                  target: { type_name: 'xcsh_token', name: 'example-token', namespace: 'system' },
                  nonce: 'b'.repeat(32),
                  creation_identity_sha256: sha(Buffer.from(uids.token)),
                },
              ];
            }),
          });
          await reader.ready;
          const result = await reader.completed;
          const storeRoot = await mkdtemp(join(tmpdir(), 'preapply-bootstrap-'));
          try {
            const store = await CeDeploymentStore.open(storeRoot, context.owner);
            const capture = await openGcpLifecycleHttpCapture(store, context.assertInputs, {
              siteNames: ['example-site'],
              tokenNames: ['example-token'],
            });
            const labels = { 'xcsh-deployment': context.owner.deploymentId, 'xcsh-engine': 'terraform' };
            const jwt = [
              Buffer.from('{}').toString('base64url'),
              Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'),
              Buffer.from('synthetic-signature').toString('base64url'),
            ].join('.');
            const siteValue = {
              metadata: {
                name: 'example-site',
                namespace: 'system',
                labels: { ...labels, 'ves.io/provider': 'ves-io-GOOGLE' },
              },
              system_metadata: { uid: uids.site },
              spec: { gcp: { not_managed: { node_list: [] } } },
            };
            const tokenValue = {
              metadata: {
                name: 'example-token',
                namespace: 'system',
                labels: { ...labels, 'xcsh-node': 'example-node' },
              },
              system_metadata: { uid: uids.token },
              spec: { site_name: 'example-site', type: 1, content: jwt },
            };
            const port = createGcpLifecycleHttpPort(
              context.environment.XCSH_API_URL,
              context.environment.XCSH_API_TOKEN,
              async (url) => Response.json(String(url).includes('/tokens/') ? tokenValue : siteValue),
              capture,
            );
            const siteResponse = await port.read('/api/config/namespaces/system/securemesh_site_v2s/example-site');
            const tokenResponse = await port.read('/api/register/namespaces/system/tokens/example-token');
            if (!siteResponse || !tokenResponse) throw new Error('Original fixture response missing');
            const site = await bodyModule.joinOriginalXcshCreationBody({
              context,
              packet,
              result,
              platform: originalGcpBootstrapSource,
              body: await capture.read(capture.evidenceFor(siteResponse)),
              target: { type_name: 'xcsh_securemesh_site_v2', name: 'example-site', namespace: 'system' },
            });
            const token = await bodyModule.joinOriginalXcshCreationBody({
              context,
              packet,
              result,
              platform: originalGcpBootstrapSource,
              body: await capture.read(capture.evidenceFor(tokenResponse)),
              target: { type_name: 'xcsh_token', name: 'example-token', namespace: 'system' },
            });
            const input = {
              site,
              token,
              platform: originalGcpBootstrapSource,
              binding: {
                owner: context.owner,
                deploymentName: context.owner.deploymentId,
                siteName: 'example-site',
                nodeName: 'example-node',
                tokenName: 'example-token',
              },
            };
            let siteStarted = () => {};
            let releaseSite = () => {};
            const siteChecking = new Promise<void>((resolve) => {
              siteStarted = resolve;
            });
            const siteRelease = new Promise<void>((resolve) => {
              releaseSite = resolve;
            });
            let tokenChecking = false;
            let joined = false;
            const candidate = module
              .collectOriginalGcpPreapplyBootstrap({
                ...input,
                platform: {
                  ...originalGcpBootstrapSource,
                  async assertBody(body) {
                    if (body.evidence.path.includes('/tokens/')) tokenChecking = true;
                    else {
                      siteStarted();
                      await siteRelease;
                    }
                    await originalGcpBootstrapSource.assertBody(body);
                  },
                },
              })
              .finally(() => {
                joined = true;
              });
            try {
              await siteChecking;
              expect(tokenChecking).toBe(true);
              expect(joined).toBe(false);
            } finally {
              releaseSite();
              await candidate;
            }
            const value = await candidate;
            await module.assertOriginalGcpPreapplyBootstrapContext(value, context);
            await expect(module.assertOriginalGcpPreapplyBootstrapContext(value, { ...context })).rejects.toThrow(
              'Original',
            );
            await expect(module.assertOriginalGcpPreapplyBootstrapContext({ ...value }, context)).rejects.toThrow(
              'Original',
            );
            expect(value.schemaVersion).toBe(8);
            expect(value.xcshProviderVersion).toBe(providerVersion);
            expect(value.bootstrapOwnershipQualified).toBe(false);
            expect(JSON.stringify(value)).not.toContain(jwt);
            expect(await module.readOriginalGcpPreapplyBootstrapJwt(value)).toBe(jwt);
            await expect(module.readOriginalGcpPreapplyBootstrapJwt({ ...value })).rejects.toThrow('Original');
            for (const foreign of [
              { ...input, site: { ...site } },
              { ...input, token: { ...token } },
              { ...input, binding: { ...input.binding, nodeName: 'foreign-node' } },
              { ...input, binding: { ...input.binding, owner: { ...context.owner, engine: 'native' as const } } },
            ])
              await expect(module.collectOriginalGcpPreapplyBootstrap(foreign)).rejects.toThrow();
            const vmModule = await import('../src/gcp-bootstrap-vm-binding');
            const { auditJoinFixture } = await import('./fixtures/gcp-insert.fixture');
            const { formatGcpUserData } = await import('../../gcloud/src/ce/bootstrap');
            const request = {
              name: 'example-node',
              canIpForward: true,
              deletionProtection: false,
              machineType: 'projects/example-project/zones/us-central1-a/machineTypes/e2-standard-8',
              labels: {
                'xcsh-deployment': context.owner.deploymentId,
                'xcsh-engine': 'terraform',
                'xcsh-site': 'example-site',
                'xcsh-node': 'example-node',
              },
              metadata: {
                items: [
                  { key: 'VmDnsSetting', value: 'ZonalOnly' },
                  { key: 'user-data', value: formatGcpUserData({ ...value.bootstrap, jwt }) },
                ],
              },
              networkInterfaces: [
                {
                  network: 'projects/example-project/global/networks/example-outside',
                  subnetwork: 'projects/example-project/regions/us-central1/subnetworks/example-outside',
                },
                {
                  network: 'projects/example-project/global/networks/example-inside',
                  subnetwork: 'projects/example-project/regions/us-central1/subnetworks/example-inside',
                },
              ],
              disks: [{ boot: true, autoDelete: true, initializeParams: { sourceImage: 'example-reviewed-image' } }],
            };
            const version = {
              terraformVersion: '1.17.3',
              providerLockSha256: '62efb42f65eabaaa5c54e260146db3feb5e3fd726be43abfc5368f00b9608b70',
            };
            const cloud = await auditJoinFixture(undefined, version, '8.12.0', request, value.planSha256);
            const bound = await vmModule.joinOriginalGcpBootstrapVm({ context, bootstrap: value, cloud });
            expect(bound.bootstrapCorroborated).toBe(true);
            expect(bound.originalInsertQualified).toBe(false);
            expect(bound.interfaces).toHaveLength(2);
            for (const material of [
              request.metadata.items[1].value.replace(jwt, 'foreignheader.foreignpayload.foreignsignature'),
              `${request.metadata.items[1].value}runcmd:\n  - echo forbidden\n`,
            ]) {
              const changed = {
                ...request,
                metadata: { items: [request.metadata.items[0], { key: 'user-data', value: material }] },
              };
              const foreign = await auditJoinFixture(undefined, version, '8.12.0', changed, value.planSha256);
              await expect(
                vmModule.joinOriginalGcpBootstrapVm({ context, bootstrap: value, cloud: foreign }),
              ).rejects.toThrow();
            }
            const wrongPlan = await auditJoinFixture(undefined, version, '8.12.0', request, 'a'.repeat(64));
            await expect(
              vmModule.joinOriginalGcpBootstrapVm({ context, bootstrap: value, cloud: wrongPlan }),
            ).rejects.toThrow('scope');

            expect(JSON.stringify(bound)).not.toContain(jwt);
            await expect(
              vmModule.joinOriginalGcpBootstrapVm({ context: { ...context }, bootstrap: value, cloud }),
            ).rejects.toThrow('Original');
            await expect(
              vmModule.joinOriginalGcpBootstrapVm({ context, bootstrap: { ...value }, cloud }),
            ).rejects.toThrow('Original');
            const checkout = await import('../src/gcp-preapply-checkout');
            if (finalWriteFailure) {
              const originalWrite = store.write.bind(store);
              store.write = async (name, record) => {
                if (name.startsWith('gcp-preapply-bootstrap-') && (record as { state: string }).state === 'consumed')
                  throw new Error('fixture final checkpoint failed');
                return originalWrite(name, record);
              };
              try {
                await expect(checkout.checkoutOriginalGcpPreapplyBootstrap(value, store, context)).rejects.toThrow(
                  'checkpoint failed',
                );
              } finally {
                store.write = originalWrite;
              }
              expect(
                ((await store.read('gcp-bootstrap-example-node.json')) as { state: string; jwt: string }).jwt,
              ).toBe('');
              expect(((await store.read('gcp-preapply-bootstrap-example-node.json')) as { state: string }).state).toBe(
                'claiming',
              );
              await expect(checkout.checkoutOriginalGcpPreapplyBootstrap(value, store, context)).rejects.toThrow(
                'claimed',
              );
            } else {
              const outcomes = await Promise.allSettled([
                checkout.checkoutOriginalGcpPreapplyBootstrap(value, store, context),
                checkout.checkoutOriginalGcpPreapplyBootstrap(value, store, context),
              ]);
              const successful = outcomes.filter((result) => result.status === 'fulfilled');
              expect(successful).toHaveLength(1);
              if (successful[0].status !== 'fulfilled') throw new Error('Original checkout did not complete');
              expect(successful[0].value).toContain(jwt);
              expect(
                ((await store.read('gcp-bootstrap-example-node.json')) as { state: string; jwt: string }).jwt,
              ).toBe('');
              const resumed = await CeDeploymentStore.open(storeRoot, context.owner);
              await expect(checkout.checkoutOriginalGcpPreapplyBootstrap(value, resumed, context)).rejects.toThrow(
                'claimed',
              );
              await expect(checkout.checkoutOriginalGcpPreapplyBootstrap({ ...value }, store, context)).rejects.toThrow(
                'Original',
              );
            }
            const changes = [
              { site: { ...siteValue, spec: { gcp: { managed: {} } } }, token: tokenValue },
              {
                site: {
                  ...siteValue,
                  metadata: { ...siteValue.metadata, labels: { ...siteValue.metadata.labels, foreign: 'owner' } },
                },
                token: tokenValue,
              },
              { site: siteValue, token: { ...tokenValue, spec: { ...tokenValue.spec, site_name: 'foreign-site' } } },
              { site: siteValue, token: { ...tokenValue, spec: { ...tokenValue.spec, type: 2 } } },
            ];
            for (const change of changes) {
              const changedPort = createGcpLifecycleHttpPort(
                context.environment.XCSH_API_URL,
                context.environment.XCSH_API_TOKEN,
                async (url) => Response.json(String(url).includes('/tokens/') ? change.token : change.site),
                capture,
              );
              const currentSite = await changedPort.read(
                '/api/config/namespaces/system/securemesh_site_v2s/example-site',
              );
              const currentToken = await changedPort.read('/api/register/namespaces/system/tokens/example-token');
              if (!currentSite || !currentToken) throw new Error('Original fixture response missing');
              const changedSite = await bodyModule.joinOriginalXcshCreationBody({
                context,
                packet,
                result,
                platform: originalGcpBootstrapSource,
                body: await capture.read(capture.evidenceFor(currentSite)),
                target: { type_name: 'xcsh_securemesh_site_v2', name: 'example-site', namespace: 'system' },
              });
              const changedToken = await bodyModule.joinOriginalXcshCreationBody({
                context,
                packet,
                result,
                platform: originalGcpBootstrapSource,
                body: await capture.read(capture.evidenceFor(currentToken)),
                target: { type_name: 'xcsh_token', name: 'example-token', namespace: 'system' },
              });
              await expect(
                module.collectOriginalGcpPreapplyBootstrap({ ...input, site: changedSite, token: changedToken }),
              ).rejects.toThrow();
            }
            await reader.closeAfterExecutorExit();
            await expect(module.readOriginalGcpPreapplyBootstrapJwt(value)).rejects.toThrow();
          } finally {
            // A second successful close is idempotent for this source reader.
            await reader.closeAfterExecutorExit();
            await rm(storeRoot, { recursive: true });
          }
        },
        true,
        0,
        false,
        providerVersion,
      );
    });
  }
}

function earlyTargetPath(directory: string, target: Record<string, string>) {
  const pythonTarget = `{${Object.keys(target)
    .sort()
    .map((key) => `${JSON.stringify(key)}: ${JSON.stringify(target[key])}`)
    .join(', ')}}`;
  return join(directory, `xcsh-target-${sha(Buffer.from(pythonTarget))}.private.json`);
}

function earlyTargetValue(result: Record<string, unknown>): Record<string, unknown> {
  const { kind, finishedMs, complete, targetCount, witnessCount, incompletePids, receipts, ...base } = result;
  return {
    ...base,
    kind: 'original-xcsh-target-creation-evidence',
    receipt: (receipts as unknown[])[0],
    complete: false,
  };
}

test('per-target source evidence is available before reader closure and is issued once without authority', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    const release = Promise.withResolvers<void>();
    const published = Promise.withResolvers<void>();
    const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(async (value, _request, directory) => {
        const target = (value.receipts as Record<string, unknown>[])[0].target as Record<string, string>;
        await writeFile(earlyTargetPath(directory, target), JSON.stringify(earlyTargetValue(value)), {
          mode: 0o400,
          flag: 'wx',
        });
        published.resolve();
        await release.promise;
      }),
    });
    try {
      await reader.ready;
      await published.promise;
      let closed = false;
      reader.completed.then(() => {
        closed = true;
      });
      const [first, second] = await Promise.all([reader.availableTargets(), reader.availableTargets()]);
      expect(first).toHaveLength(1);
      expect(first[0]).toBe(second[0]);
      expect(first[0].complete).toBe(false);
      expect(first[0].executionAuthorized).toBe(false);
      expect(first[0].signalsSent).toBe(false);
      expect(first[0].cloudSubmissions).toBe(0);
      expect(closed).toBe(false);
      const raw = await module.readOriginalInstalledXcshTarget(first[0]);
      expect(JSON.parse(raw.toString()).receipt.creation_identity_sha256).toBe('b'.repeat(64));
      await expect(module.readOriginalInstalledXcshTarget({ ...first[0] })).rejects.toThrow('original');
    } finally {
      release.resolve();
      await reader.completed;
      await reader.closeAfterExecutorExit();
    }
  });
});

for (const grantCase of [
  'checkout',
  'checkout-seven-day-aged',
  'published',
  'unconsumed',
  'copied-token',
  'copied-evidence',
  'uncertain',
  'directory',
  'claim-failed',
  'checkout-failed',
] as const) {
  test(`original early Site and Token grant gate: ${grantCase}`, async () => {
    await scoped(
      async (context, admission, packet) => {
        const bridgeModule = await bridge();
        const bodyModule = await import('../src/xcsh-creation-body');
        const bootstrapModule = await import('../src/gcp-preapply-bootstrap');
        const release = Promise.withResolvers<void>();
        const published = Promise.withResolvers<void>();
        const uids = { site: 'early-original-site', token: 'early-original-token' };
        const reader = await bridgeModule.openInstalledXcshCreationReader(context, admission, packet, {
          executorFactory: fakeExecutor(async (value, request, directory) => {
            const receipt = (value.receipts as Record<string, unknown>[])[0];
            value.targetCount = 2;
            value.receipts = [
              {
                ...receipt,
                target: { type_name: 'xcsh_securemesh_site_v2', namespace: 'system', name: 'example-site' },
                nonce: 'a'.repeat(32),
                creation_identity_sha256: sha(Buffer.from(uids.site)),
              },
              {
                ...receipt,
                target: { type_name: 'xcsh_token', namespace: 'system', name: 'example-token' },
                nonce: 'b'.repeat(32),
                creation_identity_sha256: sha(Buffer.from(uids.token)),
              },
            ];
            for (const current of value.receipts as Record<string, unknown>[]) {
              await writeFile(
                earlyTargetPath(directory, current.target as Record<string, string>),
                JSON.stringify({ ...earlyTargetValue(value), receipt: current }),
                { mode: 0o400, flag: 'wx' },
              );
            }
            published.resolve();
            await release.promise;
            const remaining = (request.scope as { targets: Record<string, string>[] }).targets.filter((target) =>
              target.name.startsWith('pending-token-'),
            );
            value.targetCount = 4;
            value.receipts = [
              ...(value.receipts as unknown[]),
              ...remaining.map((target, index) => ({
                ...receipt,
                target,
                nonce: String(index + 3).repeat(32),
                creation_identity_sha256: sha(Buffer.from(target.name)),
              })),
            ];
          }),
        });
        const storeRoot = await mkdtemp(join(tmpdir(), 'early-original-body-'));
        try {
          await reader.ready;
          await published.promise;
          const targets = await reader.availableTargets();
          expect(targets).toHaveLength(2);
          const siteTarget = targets.find((value) => value.target.type_name === 'xcsh_securemesh_site_v2');
          const tokenTarget = targets.find((value) => value.target.type_name === 'xcsh_token');
          if (!siteTarget || !tokenTarget) throw new Error('Both original targets required');
          expect(siteTarget.requestSha256).toBe(tokenTarget.requestSha256);
          expect(siteTarget.evidenceSha256).not.toBe(tokenTarget.evidenceSha256);
          const store = await CeDeploymentStore.open(storeRoot, context.owner);
          const capture = await openGcpLifecycleHttpCapture(store, context.assertInputs, {
            siteNames: ['example-site'],
            tokenNames: ['example-token'],
          });
          const labels = { 'xcsh-deployment': context.owner.deploymentId, 'xcsh-engine': 'terraform' };
          const jwt = [
            Buffer.from('{}').toString('base64url'),
            Buffer.from(
              JSON.stringify({
                exp: Math.floor(Date.now() / 1000) + (grantCase === 'checkout-seven-day-aged' ? 7 * 86400 : 3600),
              }),
            ).toString('base64url'),
            Buffer.from('synthetic-signature').toString('base64url'),
          ].join('.');
          const siteValue = {
            metadata: {
              name: 'example-site',
              namespace: 'system',
              labels: { ...labels, 'ves.io/provider': 'ves-io-GOOGLE' },
            },
            system_metadata: { uid: uids.site },
            spec: { gcp: { not_managed: { node_list: [] } } },
          };
          const tokenValue = {
            metadata: {
              name: 'example-token',
              namespace: 'system',
              labels: { ...labels, 'xcsh-node': 'example-node' },
            },
            system_metadata: { uid: uids.token },
            spec: { site_name: 'example-site', type: 1, content: jwt },
          };
          const port = createGcpLifecycleHttpPort(
            context.environment.XCSH_API_URL,
            context.environment.XCSH_API_TOKEN,
            async (url) => Response.json(String(url).includes('/tokens/') ? tokenValue : siteValue),
            capture,
          );
          const siteResponse = await port.read('/api/config/namespaces/system/securemesh_site_v2s/example-site');
          const tokenResponse = await port.read('/api/register/namespaces/system/tokens/example-token');
          if (!siteResponse || !tokenResponse) throw new Error('Original fixture response missing');
          const site = await bodyModule.joinOriginalXcshCreationBody({
            context,
            packet,
            result: siteTarget,
            platform: originalGcpBootstrapSource,
            body: await capture.read(capture.evidenceFor(siteResponse)),
            target: siteTarget.target,
          });
          const token = await bodyModule.joinOriginalXcshCreationBody({
            context,
            packet,
            result: tokenTarget,
            platform: originalGcpBootstrapSource,
            body: await capture.read(capture.evidenceFor(tokenResponse)),
            target: tokenTarget.target,
          });
          const value = await bootstrapModule.collectOriginalGcpPreapplyBootstrap({
            site,
            token,
            platform: originalGcpBootstrapSource,
            binding: {
              owner: context.owner,
              deploymentName: context.owner.deploymentId,
              siteName: 'example-site',
              nodeName: 'example-node',
              tokenName: 'example-token',
            },
          });
          expect(value.schemaVersion).toBe(8);
          expect(value.readerRequestSha256).toBe(siteTarget.requestSha256);
          const checkoutModule = await import('../src/gcp-preapply-checkout');
          const bootstrapFormat = await import('../../gcloud/src/ce/bootstrap');
          if (grantCase === 'checkout' || grantCase === 'checkout-seven-day-aged') {
            const material = await checkoutModule.checkoutOriginalGcpPreapplyBootstrap(value, store, context);
            if (grantCase === 'checkout-seven-day-aged') {
              expect(material).toContain(`token: ${jwt}`);
              expect(material).not.toContain('runcmd');
              const claim = (await store.read('gcp-preapply-bootstrap-example-node.json')) as {
                expiresAt: string;
                checkoutExpiresAt: string;
                originalStartMs: number;
                originalDeadlineMs: number;
                state: string;
              };
              const consumed = (await store.read('gcp-bootstrap-example-node.json')) as {
                expiresAt: string;
                jwt: string;
                state: string;
              };
              expect(claim.expiresAt).toBe(value.bootstrap.expiresAt);
              expect(claim.originalStartMs).toBe(context.budget.start);
              expect(claim.originalDeadlineMs).toBe(context.budget.deadline);
              expect(claim.state).toBe('consumed');
              expect(Date.parse(claim.checkoutExpiresAt) - Date.now()).toBeGreaterThan(0);
              expect(Date.parse(claim.checkoutExpiresAt) - Date.now()).toBeLessThanOrEqual(1800000);
              expect(consumed.expiresAt).toBe(claim.checkoutExpiresAt);
              expect(consumed.state).toBe('consumed');
              expect(consumed.jwt).toBe('');
            } else expect(material).toBe(bootstrapFormat.formatGcpUserData({ ...value.bootstrap, jwt }));
            await expect(checkoutModule.checkoutOriginalGcpPreapplyBootstrap(value, store, context)).rejects.toThrow(
              'already claimed',
            );
          } else {
            const { publishOriginalGcpBootstrapGrant, inspectPreparedCreationScope } = await import(
              '../src/prepared-creation-scope'
            );
            const snapshot = await inspectPreparedCreationScope(packet);
            if (!snapshot.bootstrapAuthorization) throw new Error('Bootstrap authorization required');
            let publications = 0;
            const claimName = 'gcp-original-bootstrap-grant-example-node.json';
            const originalWrite = store.write.bind(store);
            const grantStore =
              grantCase === 'claim-failed'
                ? {
                    owner: store.owner,
                    directory: store.directory,
                    verify: store.verify.bind(store),
                    read: store.read.bind(store),
                    write: async (name: string, record: unknown) => {
                      await originalWrite(name, record);
                      if (name === claimName) throw new Error('uncertain claim flush');
                    },
                  }
                : store;
            if (grantCase === 'checkout-failed')
              await checkoutModule.checkoutOriginalGcpPreapplyBootstrap(value, store, context);
            const executorFactory = (policy: SignalFreeExecutionPolicy) => async (invocation: Invocation) => {
              publications++;
              await policy.assertOriginal();
              expect(((await store.read(claimName)) as { state: string }).state).toBe('claiming');
              expect(((await store.read('gcp-preapply-bootstrap-example-node.json')) as { state: string }).state).toBe(
                'consumed',
              );
              const child = Bun.spawn([process.env.CE_TEST_PYTHON ?? 'python3', ...invocation.args], {
                cwd: invocation.cwd,
                stdout: 'pipe',
                stderr: 'pipe',
              });
              const [stdout, stderr, code] = await Promise.all([
                new Response(child.stdout).text(),
                new Response(child.stderr).text(),
                child.exited,
              ]);
              if (code !== 0) throw new Error(`Publisher fixture failed: ${stderr}`);
              await policy.finalCapture({ actualExitCode: 0, originalGroupClosed: true, signalsSent: false } as never);
              if (grantCase === 'uncertain') throw new Error('uncertain publication after rename');
              return { code, stdout };
            };
            const input = {
              packet,
              token: grantCase === 'copied-token' ? { ...tokenTarget } : tokenTarget,
              evidence: grantCase === 'copied-evidence' ? { ...value } : value,
              store: grantStore,
            };
            if (grantCase === 'directory') await chmod(snapshot.bootstrapAuthorization.directory, 0o755);
            if (grantCase === 'published') {
              const results = await Promise.allSettled([
                publishOriginalGcpBootstrapGrant(input, { executorFactory }),
                publishOriginalGcpBootstrapGrant(input, { executorFactory }),
              ]);
              const successes = results.filter((row) => row.status === 'fulfilled');
              expect(successes).toHaveLength(1);
              expect(publications).toBe(1);
              if (successes[0].status !== 'fulfilled') throw new Error('Original grant not published');
              const grant = successes[0].value;
              expect(grant.executionQualified).toBe(false);
              const raw = await readFile(
                join(snapshot.bootstrapAuthorization.directory, `grant-${'b'.repeat(32)}.json`),
              );
              const envelope = JSON.parse(raw.toString());
              const publicKey = createPublicKey({
                key: Buffer.concat([
                  Buffer.from('302a300506032b6570032100', 'hex'),
                  Buffer.from(snapshot.bootstrapAuthorization.public_key, 'base64'),
                ]),
                format: 'der',
                type: 'spki',
              });
              expect(
                verify(
                  null,
                  Buffer.from(`XCSH_BOOTSTRAP_RELEASE_V1\n${JSON.stringify(envelope.payload)}`),
                  publicKey,
                  Buffer.from(envelope.signature, 'base64'),
                ),
              ).toBe(true);
              expect(envelope.signature).not.toContain('=');
              expect(envelope.payload.content_sha256).toBe(sha(Buffer.from(jwt)));
              expect(envelope.payload.scope_sha256).toBe(value.planSha256);
              expect(envelope.payload.scope_file_sha256).toBe(snapshot.scope?.sha256);
              expect(envelope.payload.creation_identity_sha256).toBe(value.tokenCreationSha256);
              expect(envelope.payload.process.parent_pid).toBe(admission.identity.pid);
              expect(envelope.payload.expires_at_epoch_ms).toBe(Date.parse(value.bootstrap.expiresAt));
              expect(raw.length).toBeLessThanOrEqual(16384);
              expect(raw.toString()).not.toContain(jwt);
              expect(((await store.read(claimName)) as { state: string }).state).toBe('published');
            } else {
              await expect(publishOriginalGcpBootstrapGrant(input, { executorFactory })).rejects.toThrow();
              expect(publications).toBe(grantCase === 'uncertain' ? 1 : 0);
              if (['uncertain', 'claim-failed', 'checkout-failed'].includes(grantCase)) {
                expect(((await store.read(claimName)) as { state: string }).state).toBe('claiming');
                const resumed = await CeDeploymentStore.open(storeRoot, context.owner);
                await expect(
                  publishOriginalGcpBootstrapGrant({ ...input, store: resumed }, { executorFactory }),
                ).rejects.toThrow();
              }
            }
            await expect(publishOriginalGcpBootstrapGrant(input, { executorFactory })).rejects.toThrow();
          }
          expect(value.bootstrapOwnershipQualified).toBe(false);
          if (grantCase !== 'directory')
            expect(await bootstrapModule.readOriginalGcpPreapplyBootstrapJwt(value)).toBe(jwt);
          await expect(
            bodyModule.joinOriginalXcshCreationBody({
              context,
              packet,
              result: siteTarget,
              platform: originalGcpBootstrapSource,
              body: await capture.read(capture.evidenceFor(tokenResponse)),
              target: tokenTarget.target,
            }),
          ).rejects.toThrow();
        } finally {
          release.resolve();
          if (grantCase === 'directory') await reader.completed.catch(() => {});
          else {
            await reader.completed;
            await reader.closeAfterExecutorExit();
          }
          await rm(storeRoot, { recursive: true });
        }
      },
      true,
      2,
      !['checkout', 'checkout-seven-day-aged', 'unconsumed'].includes(grantCase),
      '15.17.23',
      false,
      grantCase === 'checkout-seven-day-aged' ? 1800000 : 7200000,
    );
  });
}

for (const bad of ['authority', 'target', 'nonce', 'parent', 'schema', 'mode'] as const) {
  test(`early target rejects ${bad} and retires its source`, async () => {
    await scoped(async (context, admission, packet) => {
      const module = await bridge();
      const release = Promise.withResolvers<void>(),
        published = Promise.withResolvers<void>();
      const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
        executorFactory: fakeExecutor(async (value, _request, directory) => {
          const early = earlyTargetValue(value);
          const receipt = structuredClone(early.receipt) as Record<string, unknown>;
          const target = receipt.target as Record<string, string>;
          const originalPath = earlyTargetPath(directory, target);
          if (bad === 'authority') early.executionAuthorized = true;
          if (bad === 'target') target.name = 'foreign-token';
          if (bad === 'nonce') receipt.nonce = 'invalid';
          if (bad === 'parent') (receipt.process as Record<string, unknown>).parent_pid = 999;
          if (bad === 'schema') early.schemaVersion = 2;
          await writeFile(originalPath, JSON.stringify({ ...early, receipt }), {
            mode: bad === 'mode' ? 0o600 : 0o400,
            flag: 'wx',
          });
          published.resolve();
          await release.promise;
        }),
      });
      try {
        await reader.ready;
        await published.promise;
        await expect(reader.availableTargets()).rejects.toThrow();
        await expect(reader.availableTargets()).rejects.toThrow('retired');
      } finally {
        release.resolve();
        await reader.completed.catch(() => {});
      }
    });
  });
}

test('missing early targets stay pending, but an observed target cannot disappear or be restored', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    const publish = Promise.withResolvers<void>(),
      published = Promise.withResolvers<{ path: string; raw: string }>(),
      release = Promise.withResolvers<void>();
    const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(async (value, _request, directory) => {
        await publish.promise;
        const target = (value.receipts as { target: Record<string, string> }[])[0].target;
        const path = earlyTargetPath(directory, target),
          raw = JSON.stringify(earlyTargetValue(value));
        await writeFile(path, raw, { mode: 0o400, flag: 'wx' });
        published.resolve({ path, raw });
        await release.promise;
      }),
    });
    try {
      await reader.ready;
      expect(await reader.availableTargets()).toEqual([]);
      publish.resolve();
      const file = await published.promise;
      const targets = await reader.availableTargets();
      expect(targets).toHaveLength(1);
      await rm(file.path);
      await expect(module.readOriginalInstalledXcshTarget(targets[0])).rejects.toThrow();
      await expect(reader.availableTargets()).rejects.toThrow();
      await writeFile(file.path, file.raw, { mode: 0o400, flag: 'wx' });
      await expect(module.readOriginalInstalledXcshTarget(targets[0])).rejects.toThrow('retired');
    } finally {
      publish.resolve();
      release.resolve();
      await reader.completed.catch(() => {});
    }
  });
});

test('final completion cannot replace an already issued original target identity', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    const release = Promise.withResolvers<void>(),
      published = Promise.withResolvers<void>();
    const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: fakeExecutor(async (value, _request, directory) => {
        const receipt = (value.receipts as Record<string, unknown>[])[0];
        await writeFile(
          earlyTargetPath(directory, receipt.target as Record<string, string>),
          JSON.stringify(earlyTargetValue(value)),
          { mode: 0o400, flag: 'wx' },
        );
        published.resolve();
        await release.promise;
        receipt.creation_identity_sha256 = 'e'.repeat(64);
      }),
    });
    await reader.ready;
    await published.promise;
    const targets = await reader.availableTargets();
    release.resolve();
    await expect(reader.completed).rejects.toThrow('published target');
    await expect(module.readOriginalInstalledXcshTarget(targets[0])).rejects.toThrow('retired');
  });
});

for (const duplicate of ['nonce', 'identity'] as const) {
  test(`separate early targets reject duplicate ${duplicate}`, async () => {
    await scoped(async (context, admission, packet) => {
      const module = await bridge();
      const release = Promise.withResolvers<void>(),
        published = Promise.withResolvers<void>();
      const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
        executorFactory: fakeExecutor(async (value, request, directory) => {
          const first = (value.receipts as Record<string, unknown>[])[0];
          const targets = (request.scope as { targets: Record<string, string>[] }).targets;
          const receipts = targets.map((target, index) => ({
            ...first,
            target,
            nonce: String(index + 1).repeat(32),
            creation_identity_sha256: sha(Buffer.from(target.name)),
          }));
          value.targetCount = 2;
          value.receipts = receipts;
          for (const [index, receipt] of receipts.entries()) {
            const copy = { ...receipt };
            if (index === 1 && duplicate === 'nonce') copy.nonce = receipts[0].nonce;
            if (index === 1 && duplicate === 'identity')
              copy.creation_identity_sha256 = receipts[0].creation_identity_sha256;
            await writeFile(
              earlyTargetPath(directory, receipt.target),
              JSON.stringify({ ...earlyTargetValue(value), receipt: copy }),
              { mode: 0o400, flag: 'wx' },
            );
          }
          published.resolve();
          await release.promise;
        }),
      });
      try {
        await reader.ready;
        await published.promise;
        await expect(reader.availableTargets()).rejects.toThrow('receipt join');
      } finally {
        release.resolve();
        await reader.completed.catch(() => {});
      }
    }, true);
  });
}

for (const stageVariant of [
  'published',
  'authentication',
  'uncertain',
  'wrong-node',
  'replaced-token',
  'reader-startup',
  'ha',
  'coordinated-published',
  'coordinated-reader-startup',
  'coordinated-ha',
  'ha-terminal',
  'coordinated-ha-terminal',
  'coordinated-uncertain',
  'final-token-replacement',
] as const) {
  const coordinated = stageVariant.startsWith('coordinated-');
  const terminalRace = stageVariant.endsWith('ha-terminal');
  const stageCase = terminalRace
    ? 'ha'
    : stageVariant === 'final-token-replacement'
      ? 'published'
      : coordinated
        ? stageVariant.slice('coordinated-'.length)
        : stageVariant;
  test(`original installed bootstrap stage: ${stageVariant}`, async () => {
    await scoped(
      async (context, originalAdmission, packet) => {
        const { openInstalledBootstrapCapture } = await import('../src/installed-bootstrap-capture');
        const { createInstalledApplyController } = await import('../src/installed-apply-controller');
        const { admitFinalReaderReserve } = await import('../src/reader-final-reserve');
        const { fingerprint } = await import('../../gcloud/src/ce/discovery');
        const { openOriginalGcpBootstrapObservation } = await import('../../platform/src/ce/gcp-bootstrap-observation');
        const index = [
          'published',
          'authentication',
          'uncertain',
          'wrong-node',
          'replaced-token',
          'reader-startup',
          'ha',
        ].indexOf(stageCase);
        const identity = {
          ...originalAdmission.identity,
          pid: 7600 + index,
          group: 7600 + index,
          start: String(linuxMonotonicMs()),
        };
        const admission = { ...originalAdmission, identity };
        const release = Promise.withResolvers<void>();
        const allowTargets = Promise.withResolvers<void>();
        const published = Promise.withResolvers<void>();
        const remaining = Promise.withResolvers<void>();
        const readerExited = Promise.withResolvers<void>();
        const extra =
          stageCase === 'ha'
            ? Array.from({ length: 2 }, (_, index) => ({
                siteName: 'example-site',
                nodeName: `pending-node-${index}`,
                tokenName: `pending-token-${index}`,
              }))
            : [];
        const root = await mkdtemp(join(tmpdir(), 'bootstrap-stage-store-'));
        const store = await CeDeploymentStore.open(root, context.owner);
        const intent = {
          project: context.owner.account,
          region: context.owner.region,
          deploymentName: context.owner.deploymentId,
          platformContext: 'example',
          engine: 'terraform',
          operation: 'deploy',
          sites: [
            {
              name: 'example-site',
              nodes: [{ name: 'example-node' }, ...extra.map((node) => ({ name: node.nodeName }))],
            },
          ],
        };
        await store.write('gcp-terraform-input-identity.json', {
          intent,
          intentFingerprint: fingerprint(intent),
          platformContext: 'example',
        });
        const uids = { site: 'stage-original-site', token: 'stage-original-token' };
        const labels = { 'xcsh-deployment': context.owner.deploymentId, 'xcsh-engine': 'terraform' };
        const jwt = [
          Buffer.from('{}').toString('base64url'),
          Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'),
          Buffer.from('synthetic-signature').toString('base64url'),
        ].join('.');
        const site = {
          metadata: {
            name: 'example-site',
            namespace: 'system',
            labels: { ...labels, 'ves.io/provider': 'ves-io-GOOGLE' },
          },
          system_metadata: { uid: uids.site },
          spec: { gcp: { not_managed: { node_list: [] } } },
        };
        const token = {
          metadata: { name: 'example-token', namespace: 'system', labels: { ...labels, 'xcsh-node': 'example-node' } },
          system_metadata: { uid: uids.token },
          spec: { site_name: 'example-site', type: 1, content: jwt },
        };
        const tokenValues = new Map([
          [token.metadata.name, token],
          ...extra.map(
            (node) =>
              [
                node.tokenName,
                {
                  metadata: {
                    ...token.metadata,
                    name: node.tokenName,
                    labels: { ...labels, 'xcsh-node': node.nodeName },
                  },
                  system_metadata: { uid: `stage-original-${node.tokenName}` },
                  spec: token.spec,
                },
              ] as const,
          ),
        ]);
        let gets = 0,
          publications = 0;
        const platform = {
          gcpBootstrapSource: () => originalGcpBootstrapSource,
          gcpBootstrapObservation: async (
            _owner: unknown,
            _name: string,
            input: Parameters<
              NonNullable<import('../../platform/src/ce/service').CePlatformService['gcpBootstrapObservation']>
            >[2],
          ) =>
            openOriginalGcpBootstrapObservation(
              {
                store,
                origin: input.origin,
                credential: context.environment.XCSH_API_TOKEN,
                targets: input.targets,
                assertOriginal: input.assertOriginal,
              },
              {
                fetcher: async (url) => {
                  gets++;
                  return stageCase === 'authentication'
                    ? Response.json({}, { status: 401 })
                    : Response.json(
                        url.pathname.includes('/tokens/')
                          ? tokenValues.get(url.pathname.split('/').at(-1) ?? '')
                          : site,
                      );
                },
              },
            ),
        };
        const originalReaderFactory = fakeExecutor(async (value, _request, directory) => {
          await allowTargets.promise;
          const base = (value.receipts as Record<string, unknown>[])[0];
          value.targetCount = 2;
          value.receipts = [
            {
              ...base,
              target: { type_name: 'xcsh_securemesh_site_v2', namespace: 'system', name: 'example-site' },
              nonce: 'a'.repeat(32),
              creation_identity_sha256: sha(Buffer.from(uids.site)),
            },
            {
              ...base,
              target: { type_name: 'xcsh_token', namespace: 'system', name: 'example-token' },
              nonce: 'b'.repeat(32),
              creation_identity_sha256: sha(Buffer.from(uids.token)),
            },
          ];
          for (const receipt of value.receipts as Record<string, unknown>[])
            await writeFile(
              earlyTargetPath(directory, receipt.target as Record<string, string>),
              JSON.stringify({ ...earlyTargetValue(value), receipt }),
              { mode: 0o400, flag: 'wx' },
            );
          published.resolve();
          if (stageCase === 'ha') {
            await remaining.promise;
            const more = extra.map((node, index) => ({
              ...base,
              target: { type_name: 'xcsh_token', namespace: 'system', name: node.tokenName },
              nonce: String(index + 3).repeat(32),
              creation_identity_sha256: sha(Buffer.from(`stage-original-${node.tokenName}`)),
            }));
            value.targetCount = 4;
            for (const receipt of more)
              await writeFile(
                earlyTargetPath(directory, receipt.target),
                JSON.stringify({ ...earlyTargetValue(value), receipt }),
                { mode: 0o400, flag: 'wx' },
              );
            value.receipts = [...(value.receipts as unknown[]), ...more];
          }
          await release.promise;
        });
        const readerFactory: typeof originalReaderFactory = (policy) => async (invocation) => {
          const outcome = await originalReaderFactory(policy)(invocation);
          readerExited.resolve();
          return outcome;
        };
        const publisherFactory = (policy: SignalFreeExecutionPolicy) => async (invocation: Invocation) => {
          publications++;
          const child = Bun.spawn([process.env.CE_TEST_PYTHON ?? 'python3', ...invocation.args], {
            cwd: invocation.cwd,
            stdout: 'pipe',
            stderr: 'pipe',
          });
          const [stdout, stderr, code] = await Promise.all([
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
            child.exited,
          ]);
          if (code) throw new Error(`Offline publication fixture failed: ${stderr}`);
          if (terminalRace && publications === 1) {
            // The original reader publishes its remaining targets and exits while
            // the first grant publisher still owns the coordinator's old snapshot.
            remaining.resolve();
            release.resolve();
            await readerExited.promise;
            await Bun.sleep(100);
          }
          await policy.finalCapture({ actualExitCode: 0, originalGroupClosed: true, signalsSent: false } as never);
          if (stageCase === 'uncertain') throw new Error('uncertain stage publication after rename');
          remaining.resolve();
          return { code, stdout };
        };
        const input = {
          context,
          packet,
          platform,
          store,
          platformContext: 'example',
          nodes: [
            {
              siteName: 'example-site',
              tokenName: 'example-token',
              nodeName: stageCase === 'wrong-node' ? 'foreign-node' : 'example-node',
            },
            ...extra,
          ],
        };
        if (stageCase === 'wrong-node') {
          await expect(
            openInstalledBootstrapCapture(input, {
              reader: { executorFactory: readerFactory },
              publication: { executorFactory: publisherFactory },
            }),
          ).rejects.toThrow('intent');
          expect(gets).toBe(0);
          await rm(root, { recursive: true });
          return;
        }
        const worker = await openInstalledBootstrapCapture(input, {
          reader: {
            executorFactory:
              stageCase === 'reader-startup'
                ? () => {
                    throw new Error('fixture reader startup failed');
                  }
                : readerFactory,
          },
          publication: { executorFactory: publisherFactory },
        });
        if (stageCase === 'published' || stageCase === 'reader-startup') {
          const { collectInstalledOriginalBootstrapReaderSources } = await import('../src/installed-bootstrap-capture');
          const rows = await collectInstalledOriginalBootstrapReaderSources(worker);
          expect(rows.map((row) => row.name).sort()).toEqual(['bootstrap-publisher', 'xcsh']);
          expect(rows.every((row) => row.attemptCount === 0 && row.witnesses.length === 0)).toBe(true);
          await expect(collectInstalledOriginalBootstrapReaderSources({ ...worker })).rejects.toThrow('source-issued');
        }
        const events: Record<string, unknown>[] = [];
        let finalCallback: import('../src/installed-apply-controller').OriginalApplyCallbackContext | undefined;
        const stageWorker = {
          ...worker,
          async finalCapture(...args: Parameters<typeof worker.finalCapture>) {
            finalCallback = args[2];
            return worker.finalCapture(...args);
          },
        };
        let postStartup = false;
        const { createInstalledCaptureCoordinator } = await import('../src/installed-capture-coordinator');
        const coordinatedWorker = coordinated
          ? createInstalledCaptureCoordinator(context, {
              stages: async () => [{ name: 'bootstrap', worker: stageWorker }],
              persist: async (event) => {
                events.push({ ...event });
              },
            })
          : stageWorker;
        const controller = createInstalledApplyController(context, coordinatedWorker, {
          clock: () =>
            postStartup ? Math.max(linuxMonotonicMs(), admission.startupDeadlineMs + 1) : linuxMonotonicMs(),
          persist: async (event) => {
            events.push(event);
          },
        });
        try {
          if (!controller.prepare) throw new Error('Original controller preparation unavailable');
          await controller.prepare(context);
          if (stageCase === 'reader-startup') {
            await expect(controller.start(admission)).rejects.toThrow('startup failed');
            await expect(worker.waitForGrants()).rejects.toThrow('startup failed');
            expect(gets).toBe(0);
            expect(publications).toBe(0);
          } else {
            await controller.start(admission);
            postStartup = stageCase === 'ha';
            expect(gets).toBe(0);
            expect(publications).toBe(0);
            allowTargets.resolve();
            await published.promise;
            if (stageCase === 'published' || stageCase === 'replaced-token' || stageCase === 'ha') {
              const grants = await worker.waitForGrants();
              expect(grants).toHaveLength(1 + extra.length);
              expect(grants[0].executionQualified).toBe(false);
              expect(publications).toBe(1 + extra.length);
              const refreshed = await worker.refreshBootstrap('example-node');
              expect(refreshed.bootstrap.jwtSha256).toBe(sha(Buffer.from(jwt)));
              expect(publications).toBe(1 + extra.length);
              if (stageCase === 'replaced-token') {
                token.spec.content = jwt.replace(/.$/, jwt.endsWith('A') ? 'B' : 'A');
                await expect(worker.refreshBootstrap('example-node')).rejects.toThrow('changed');
                token.spec.content = jwt;
                await expect(worker.refreshBootstrap('example-node')).rejects.toThrow('retired');
                expect(publications).toBe(1 + extra.length);
              }
            } else {
              await expect(worker.waitForGrants()).rejects.toThrow();
              expect(publications).toBe(stageCase === 'uncertain' ? 1 : 0);
            }
          }
          await expect(controller.start(admission)).rejects.toThrow('claimed');
        } finally {
          try {
            allowTargets.resolve();
            remaining.resolve();
            release.resolve();
            const began = linuxMonotonicMs();
            const finished = {
              identity,
              pid: identity.pid,
              actualExitCode: 0,
              originalGroupClosed: true,
              signalsSent: false,
              originalDeadlineMs: context.budget.deadline,
              invocationStartedMs: context.budget.start,
              finalStartedMs: began,
              finalDeadlineMs: began + 300000,
              stdoutPath: admission.stdoutPath,
              stderrPath: admission.stderrPath,
              submitted: true,
            } as import('../src/signal-free-executor').FinalExecutionCapture;
            const reserve = admitFinalReaderReserve({
              identity,
              originalStartMs: context.budget.start,
              originalDeadlineMs: context.budget.deadline,
              finalStartedMs: began,
              finalDeadlineMs: began + 300000,
              assertOriginal: context.assertInputs,
            });
            if (stageCase === 'published' || stageCase === 'ha') {
              await controller.finalCapture(finished, reserve);
              expect(finalCallback).toBeDefined();
              if (finalCallback) {
                const finalBootstrap = await worker.refreshBootstrap('example-node', finalCallback);
                const { assertOriginalGcpPreapplyBootstrapCallback } = await import('../src/gcp-preapply-bootstrap');
                await assertOriginalGcpPreapplyBootstrapCallback(finalBootstrap, finalCallback);
                if (stageVariant === 'final-token-replacement') {
                  token.spec.content = jwt.replace(/.$/, jwt.endsWith('A') ? 'B' : 'A');
                  await expect(worker.refreshBootstrap('example-node', finalCallback)).rejects.toThrow('changed');
                  token.spec.content = jwt;
                  await expect(worker.refreshBootstrap('example-node', finalCallback)).rejects.toThrow('retired');
                }
              }
              expect(publications).toBe(1 + extra.length);
            } else await expect(controller.finalCapture(finished, reserve)).rejects.toThrow();
            if (stageCase === 'reader-startup' || (coordinated && stageCase === 'uncertain')) {
              await expect(controller.closeAfterExecutorExit()).rejects.toThrow();
              expect(events.some((event) => event.phase === 'final-failed')).toBe(true);
              if (coordinated) expect(events.some((event) => event.phase === 'final-refused')).toBe(true);
            } else {
              await controller.closeAfterExecutorExit();
              expect(events.some((event) => event.phase === 'closed')).toBe(true);
            }
          } finally {
            await rm(root, { recursive: true });
          }
        }
      },
      true,
      stageCase === 'ha' ? 2 : 0,
      true,
    );
  }, 30000);
}

test('serialized creation keeps its original observation budget and final capture reserve', async () => {
  await scoped(async (context, admission, packet) => {
    const module = await bridge();
    let policyObserved = false;
    const reader = await module.openInstalledXcshCreationReader(context, admission, packet, {
      executorFactory: (policy) => {
        policyObserved = true;
        // Three serialized cloud creates can each exceed the former 45s window.
        expect(policy.timeoutMs).toBeGreaterThan(3 * 75000);
        expect(policy.timeoutMs).toBeLessThanOrEqual(7200000 - 300000);
        return fakeExecutor(async (_value, request) => {
          expect(request.windowMs).toBe(7200000 - 300000);
        })(policy);
      },
    });
    const ready = await reader.ready;
    expect(ready.windowDeadlineMs).toBe(context.budget.deadline - 300000);
    expect(ready.windowDeadlineMs - ready.windowStartedMs).toBeGreaterThan(3 * 75000);
    expect((await reader.completed).complete).toBe(true);
    expect(policyObserved).toBe(true);
  });
});
