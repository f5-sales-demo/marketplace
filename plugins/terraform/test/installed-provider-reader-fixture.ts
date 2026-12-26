import { afterEach } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstalledCaptureContext } from '../src/installed-capture-context';
import { inspectInstalledCaptureScripts } from '../src/installed-runtime';
import pins from '../src/installed-runtime-pins.json';
import { CURRENT_INSTALLED_GCP_VERSION_PROFILE } from '../src/installed-version-profile';
import { linuxMonotonicMs } from '../src/linux-clock';
import type { Executor } from '../src/runner';
import type { ExecutionCaptureAdmission, SignalFreeExecutionPolicy } from '../src/signal-free-executor';

export const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true });
});
export const parent = { pid: 1234, group: 1234, start: '100', boot: '00000000-0000-4000-8000-000000000001' };
export const sdk = { pid: 2345, group: 2345, start: '101', boot: parent.boot };
export const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function fixture(executorIdentity = parent) {
  const parent = executorIdentity;
  const terraformHash = CURRENT_INSTALLED_GCP_VERSION_PROFILE.terraformSha256;
  const googleHash = CURRENT_INSTALLED_GCP_VERSION_PROFILE.googleProviderSha256;
  const googleVersion = CURRENT_INSTALLED_GCP_VERSION_PROFILE.googleVersion;

  const root = await mkdtemp(join(tmpdir(), 'ce-installed-provider-'));
  roots.push(root);
  const source = await inspectInstalledCaptureScripts();
  const sample = source['script:__init__.py'];
  const binding = (path: string, sha256: string) => ({ ...sample, path, sha256 });
  const now = linuxMonotonicMs();
  const context = createInstalledCaptureContext({
    authentication: { accountSha256: 'a'.repeat(64), audienceSha256: 'b'.repeat(64), snapshotSha256: 'c'.repeat(64) },
    owner: {
      provider: 'gcp',
      engine: 'terraform',
      account: 'example-project',
      region: 'us-central1',
      deploymentId: 'example-deployment',
    },
    executionDirectory: root,
    budget: { start: now, deadline: now + 7_200_000 },
    environment: {
      GOOGLE_APPLICATION_CREDENTIALS: join(root, 'adc'),
      XCSH_API_URL: 'https://example.com',
      XCSH_API_TOKEN: 'example-token',
    },
    inputs: {
      ...source,
      python: binding('/example/python', pins.pythonSha256),
      terraform: binding('/example/terraform', terraformHash),
      adc: binding(join(root, 'adc'), 'c'.repeat(64)),
      platform: binding(join(root, 'platform'), 'd'.repeat(64)),
    },
    assertInputs: async () => {},
    assertWithinDeadline: async () => {},
    readProviderInputs: async () =>
      Object.fromEntries(
        [
          'registry.terraform.io/hashicorp/google:LICENSE.txt',
          `registry.terraform.io/hashicorp/google:terraform-provider-google_v${googleVersion}_x5`,
          'registry.terraform.io/f5-sales-demo/xcsh:CHANGELOG.md',
          'registry.terraform.io/f5-sales-demo/xcsh:LICENSE',
          'registry.terraform.io/f5-sales-demo/xcsh:README.md',
          'registry.terraform.io/f5-sales-demo/xcsh:terraform-provider-xcsh_v15.17.16',
        ].map((name, index) => [
          name,
          binding(
            join(root, `provider-${index}`),
            name.includes('terraform-provider-google') ? googleHash : 'e'.repeat(64),
          ),
        ]),
      ),
  });
  const admission: ExecutionCaptureAdmission = {
    output: Object.freeze({
      read: async () => {
        throw new Error('Synthetic fixture has no original output capability');
      },
      finish: async () => {
        throw new Error('Synthetic fixture has no original output capability');
      },
    }),
    directory: root,
    args: ['apply', 'saved.tfplan'],
    identity: parent,
    stdoutPath: join(root, 'stdout'),
    stderrPath: join(root, 'stderr'),
    originalStartMs: now,
    originalDeadlineMs: now + 7_200_000,
    startupDeadlineMs: now + 15_000,
  };
  let executions = 0;
  let windowClock = now;
  let finishWindow: () => void = () => {};
  let mutateReady: (value: Record<string, unknown>) => void = () => {};
  let prematureWindow = false;
  let executorClosed = false;

  let substituteRequest = false;
  let aliasResult = false;
  let mutate: (result: Record<string, unknown>) => void = () => {};
  let mutateCapture: (capture: Record<string, unknown>) => void = () => {};
  const factory =
    (policy: SignalFreeExecutionPolicy): Executor =>
    async (invocation) => {
      executions++;
      const readerActor = {
        ...sdk,
        boot: parent.boot,
        pid: sdk.pid + (executions - 1) * 100,
        group: sdk.group + (executions - 1) * 100,
        start: String(Number(sdk.start) + executions - 1),
      };
      const originalRequest = invocation.args[invocation.args.indexOf('--request') + 1];
      if (substituteRequest) {
        const bytes = await readFile(originalRequest);
        await rename(originalRequest, `${originalRequest}.original`);
        await writeFile(originalRequest, bytes, { flag: 'wx', mode: 0o400 });
      }
      await policy.assertOriginal();
      await policy.beforeRelease?.({
        ...admission,
        directory: invocation.cwd,
        args: invocation.args,
        identity: readerActor,
        startupDeadlineMs: windowClock + 15000,
      });
      await policy.assertOriginal();
      const path = invocation.args[invocation.args.indexOf('--request') + 1];
      const bytes = await readFile(path);
      const request = JSON.parse(bytes.toString());
      const result: Record<string, unknown> = {
        schemaVersion: 1,
        kind: 'original-provider-cohort',
        requestSha256: hash(bytes),
        executor: request.executor,
        reader: readerActor,
        candidates: [3456, 4567].map((pid) => ({
          pid,
          group: parent.group,
          start: String(pid),
          boot: parent.boot,
          parent: parent.pid,
          executable_sha256: googleHash,
        })),
        executorAvailable: true,
        executorGroupClosed: false,
        applyPhaseQualified: false,
        signalsSent: false,
        cloudSubmissions: 0,
      };
      const finish = async () => {
        const capture = {
          invocationStartedMs: windowClock,
          finalStartedMs: now,
          finalDeadlineMs: now + 300_000,
          originalDeadlineMs: admission.originalDeadlineMs,
          finishedMs: windowClock,
          stdoutPath: join(invocation.cwd, 'stdout'),
          stderrPath: join(invocation.cwd, 'stderr'),
          identity: readerActor,
          pid: readerActor.pid,
          submitted: true,
          actualExitCode: 0,
          originalGroupClosed: true,
          signalsSent: false as const,
        };
        mutateCapture(capture);
        await policy.finalCapture(capture);
        return { code: 0, stdout: '' };
      };
      if (executorClosed) {
        await writeFile(
          join(invocation.cwd, 'provider-closed-before-ready.private.json'),
          JSON.stringify({
            schemaVersion: request.schemaVersion,
            kind: 'original-provider-executor-closed-before-readiness',
            requestSha256: hash(bytes),
            executor: request.executor,
            reader: readerActor,
            observedAtMs: windowClock,
          }),
          { flag: 'wx', mode: 0o400 },
        );
        return finish();
      }
      if (request.schemaVersion === 3 || request.schemaVersion === 4) {
        const windowStartedMs = windowClock;
        const windowDeadlineMs = Math.min(windowStartedMs + 45000, request.deadlineMs);
        const ready: Record<string, unknown> = {
          schemaVersion: request.schemaVersion,
          kind: 'original-provider-stderr-ready',
          requestSha256: hash(bytes),
          executor: request.executor,
          reader: readerActor,
          windowStartedMs,
          windowDeadlineMs,
          applyPhaseQualified: false,
          signalsSent: false,
          cloudSubmissions: 0,
        };
        mutateReady(ready);
        const barrier = new Promise<void>((resolve) => {
          finishWindow = () => {
            windowClock = windowDeadlineMs;
            resolve();
          };
        });
        await writeFile(join(invocation.cwd, 'provider-ready.private.json'), JSON.stringify(ready), {
          flag: 'wx',
          mode: 0o400,
        });
        await barrier;
        Object.assign(result, {
          schemaVersion: request.schemaVersion,
          kind: request.kind,
          windowStartedMs,
          windowDeadlineMs,
          finishedMs: prematureWindow ? now : windowDeadlineMs,
          samplingWindowComplete: true,
          observations: (result.candidates as Array<Record<string, unknown>>).map((candidate) => ({
            candidate,
            stderr: {
              providerFd: 2,
              parentFd: 10,
              device: '14',
              inode: String(candidate.pid),
              providerFlags: 1,
              parentFlags: 526336,
            },
            firstObservedMs: windowStartedMs,
            lastObservedMs: windowStartedMs,
            presentAtLastSample: true,
          })),
        });
        if (request.schemaVersion === 4)
          Object.assign(result, { verificationPolicy: 'completed-before-window-end', boundaryAttempts: 0 });
        delete result.candidates;
      }
      mutate(result);
      await writeFile(join(invocation.cwd, 'provider-result.private.json'), JSON.stringify(result), {
        flag: 'wx',
        mode: 0o400,
      });
      if (aliasResult) {
        const path = join(invocation.cwd, 'provider-result.private.json');
        const foreign = join(root, 'foreign-result.private.json');
        await rename(path, foreign);
        await symlink(foreign, path);
      }
      return finish();
    };
  return {
    root,
    clock: () => windowClock,
    releaseWindow: () => finishWindow(),
    mutateReady: (fn: typeof mutateReady) => {
      mutateReady = fn;
    },
    prematureWindow: () => {
      prematureWindow = true;
    },
    closeExecutor: () => {
      executorClosed = true;
    },
    context,
    admission,
    factory,
    mutateCapture: (fn: typeof mutateCapture) => {
      mutateCapture = fn;
    },
    executions: () => executions,
    mutate: (fn: typeof mutate) => {
      mutate = fn;
    },
    substituteRequest: () => {
      substituteRequest = true;
    },
    aliasResult: () => {
      aliasResult = true;
    },
  };
}
