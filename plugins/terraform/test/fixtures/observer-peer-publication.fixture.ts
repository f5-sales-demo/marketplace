/** Exercise the peer's publication with synthetic native receipts in an isolated process. */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { linuxMonotonicMs } from '../../src/linux-clock';
import type {
  ExecutionCaptureAdmission,
  FinalExecutionCapture,
  SignalFreeExecutionPolicy,
} from '../../src/signal-free-executor';

const directory = await mkdtemp(join(tmpdir(), 'observer-peer-publication-'));
try {
  const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
  const now = linuxMonotonicMs();
  const binding = { path: '/fixture/bin/ssh', sha256: 'a'.repeat(64) };
  const identity = { pid: 123, group: 123, start: '100', boot: '11111111-2222-3333-4444-555555555555' };
  const challenge = `XCSH_OBSERVER_PROBE_${'b'.repeat(64)}_123`;
  const callback = { original: { executionDirectory: directory, budget: { start: now - 1, deadline: now + 300000 } } };
  const command = Object.freeze({});
  const view = { callback, instanceId: '123', challenge, python: binding, executable: binding, args: ['probe'] };
  const stdout = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      kind: 'gcp-observer-peer-clock',
      challenge,
      instanceId: '123',
      platform: 'linux',
      machine: 'x86_64',
      user: 'ubuntu',
      uid: 1000,
      bootId: identity.boot,
      monotonicMs: now,
      epochMs: Date.now(),
      pythonPath: '/usr/bin/python3.12',
      pythonSha256: binding.sha256,
    }),
  );
  let mode: 'valid' | 'post-check-failure' | 'replaced-proof' = 'valid';
  let fullReads = 0;
  let localChecks = 0;
  const originalSsh = await import('../../src/gcp-observer-ssh-command');
  mock.module('../../src/gcp-observer-ssh-command', () => ({
    ...originalSsh,
    async inspectOriginalGcpObserverSshCommand(value: unknown) {
      assert.equal(value, command);
      return view;
    },
    async readOriginalGcpObserverSshCommand(value: unknown) {
      assert.equal(value, command);
      fullReads++;
      return view;
    },
    async assertOriginalGcpObserverSshCommandInputs(value: unknown) {
      assert.equal(value, command);
      localChecks++;
    },
  }));
  mock.module('../../src/original-access-reader-source', () => ({
    bindOriginalAccessReaderCapture() {},
    async openOriginalAccessReaderCapture() {
      return { async begin() {}, async admit() {}, async capture() {}, finished() {} };
    },
  }));
  mock.module('../../src/original-output-stream', () => ({
    readOriginalExecutionChunk: (_: unknown, chunk: unknown) => chunk,
    readOriginalExecutionCompletion: (_: unknown, completion: unknown) => completion,
  }));
  mock.module('../../src/signal-free-executor', () => ({
    async signalFreeGcpObserverSshExecutor(policy: SignalFreeExecutionPolicy, supplied: unknown) {
      assert.equal(supplied, command);
      return async ({ cwd }: { cwd: string }) => {
        const files = { stdoutPath: join(cwd, 'stdout'), stderrPath: join(cwd, 'stderr') };
        const completed = {
          identity,
          directory: cwd,
          stdout: { bytes: stdout.length, sha256: hash(stdout) },
          stderr: { bytes: 0, sha256: hash(Buffer.alloc(0)) },
        };
        let read = false;
        const output = {
          async read(channel: 'stdout' | 'stderr') {
            if (channel === 'stderr' || read) return null;
            read = true;
            return {
              identity,
              directory: cwd,
              offset: 0,
              endOffset: stdout.length,
              bytes: stdout,
              sha256: hash(stdout),
            };
          },
          async finish() {
            return completed;
          },
        };
        await policy.beforeRelease?.({
          ...files,
          identity,
          directory: cwd,
          args: view.args,
          output,
        } as unknown as ExecutionCaptureAdmission);
        await policy.finalCapture({
          ...files,
          identity,
          originalGroupClosed: true,
          submitted: true,
          actualExitCode: 0,
          invocationStartedMs: now - 1,
          finishedMs: now,
        } as unknown as FinalExecutionCapture);
        const proof = join(cwd, 'ssh-proof.private.json');
        const original = await readFile(proof);
        assert.equal(JSON.parse(original.toString()).challengeMatched, true);
        if (mode === 'post-check-failure') throw new Error('Original command failed the post-capture source check');
        if (mode === 'replaced-proof') {
          await rename(proof, `${proof}.original`);
          await writeFile(proof, original, { mode: 0o400 });
        }
        return { code: 0 };
      };
    },
  }));

  const { openGcpObserverSshPeer, readOriginalVerifiedGcpObserverPeer } = await import(
    '../../src/gcp-observer-ssh-peer'
  );
  const accepted = await openGcpObserverSshPeer(command);
  const peer = await accepted.probe();
  assert.equal(fullReads, 0);
  assert.equal(localChecks, 1);
  assert.equal((await readOriginalVerifiedGcpObserverPeer(peer)).instanceId, '123');
  assert.equal(fullReads, 1);
  await accepted.close();

  for (const outcome of [
    { mode: 'post-check-failure', error: /post-capture source check/ },
    { mode: 'replaced-proof', error: /Original selected input identity or bytes changed/ },
  ] as const) {
    mode = outcome.mode;
    const rejected = await openGcpObserverSshPeer(command);
    await assert.rejects(rejected.probe(), outcome.error);
    await rejected.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
