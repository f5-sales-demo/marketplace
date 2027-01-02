/** Offline delivery preparation with real local inputs and no native child. */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OriginalApplyCallbackContext } from '../../src/installed-apply-controller';
import { readOwnedInstalledInput } from '../../src/installed-runtime';

import type { OriginalOutputChunk } from '../../src/original-output-stream';
import type { SignalFreeExecutionPolicy } from '../../src/signal-free-executor';

const directory = await mkdtemp(join(tmpdir(), 'observer-delivery-preparation-'));
try {
  const now = 1200000;
  const callback = {
    phase: 'before',
    original: { executionDirectory: directory, budget: { start: now - 1000, deadline: now + 300000 } },
  } as OriginalApplyCallbackContext;
  const createInput = async (name: string) => {
    const path = join(directory, name);
    await writeFile(path, name, { mode: 0o400 });
    return (await readOwnedInstalledInput(path)).binding;
  };
  const [config, key, hosts, python, executable, archive] = await Promise.all(
    ['config', 'key', 'hosts', 'python', 'ssh', 'archive'].map(createInput),
  );
  const sshCommand = Object.freeze({});
  const peer = Object.freeze({});
  const payload = Object.freeze({});
  const source = Object.freeze({
    callback,
    python,
    executable,
    args: Object.freeze(['-F', config.path, '-i', key.path, '-o', `UserKnownHostsFile=${hosts.path}`, 'probe']),
  });
  const clock = Object.freeze({
    sourceStartedMs: now - 1,
    offsetMinimumMs: 0,
    offsetMaximumMs: 1,
    uid: 1000,
    bootId: '11111111-2222-3333-4444-555555555555',
    pythonPath: '/usr/bin/python3',
    pythonSha256: python.sha256,
  });
  let instanceId = '123';
  let status: 'available' | 'unavailable' | 'changed' = 'available';
  let peerReads = 0;
  let sshReads = 0;
  let deferredPeer: (() => Promise<void>) | undefined;
  let onPayloadRead: (() => void) | undefined;

  const originalSsh = await import('../../src/gcp-observer-ssh-command');
  const inspectSsh = async (value: unknown) => {
    assert.equal(value, sshCommand);
    return source;
  };
  const readSsh = async (value: unknown) => {
    sshReads++;
    return inspectSsh(value);
  };
  mock.module('../../src/gcp-observer-ssh-command', () => ({
    ...originalSsh,
    readOriginalGcpObserverSshCommand: readSsh,
    inspectOriginalGcpObserverSshCommand: inspectSsh,
    async assertOriginalGcpObserverSshCommandInputs(value: unknown) {
      assert.equal(value, sshCommand);
    },
  }));
  mock.module('../../src/gcp-observer-ssh-peer', () => ({
    async assertOriginalVerifiedGcpObserverPeerContext(value: unknown, supplied: unknown) {
      assert.equal(value, peer);
      assert.equal(supplied, callback);
      peerReads++;
      await deferredPeer?.();
      if (status === 'unavailable') throw new Error('Original fixture peer is no longer current');
      return Object.freeze({
        command: sshCommand,
        commandView: await readSsh(sshCommand),
        peer: Object.freeze({ instanceId: status === 'changed' ? '999' : instanceId, clock }),
      });
    },
  }));
  mock.module('../../src/gcp-observer-client-payload', () => ({
    async assertOriginalGcpObserverClientPayloadContext(value: unknown, supplied: unknown) {
      assert.equal(value, payload);
      assert.equal(supplied, callback);
      onPayloadRead?.();
      return Object.freeze({ input: archive });
    },
  }));
  mock.module('../../src/linux-clock', () => ({ linuxMonotonicMs: () => now }));
  mock.module('../../src/original-access-reader-source', () => ({
    bindOriginalAccessReaderCapture() {},
    async openOriginalAccessReaderCapture() {
      return Object.freeze({ async begin() {}, async admit() {}, async capture() {}, finished() {} });
    },
  }));

  const command = await import('../../src/gcp-observer-client-delivery-command');
  const delivery = await import('../../src/gcp-observer-client-delivery');
  const native = await import('../../src/signal-free-executor');
  for (const next of [
    { status: 'unavailable', instanceId: '123', refusal: /Original fixture peer is no longer current/ },
    { status: 'changed', instanceId: '124', refusal: /Original observer delivery peer\/payload binding changed/ },
  ] as const) {
    status = 'available';
    instanceId = next.instanceId;
    peerReads = 0;
    sshReads = 0;
    const ref = await command.openOriginalGcpObserverClientDeliveryCommand(peer, payload, callback);
    try {
      const reader = await delivery.openGcpObserverClientDelivery(ref);
      try {
        const execute = await native.signalFreeGcpObserverClientDeliveryExecutor(
          {
            python,
            executable,
            originalStartMs: callback.original.budget.start,
            originalDeadlineMs: callback.original.budget.deadline,
            async assertOriginal() {},
            async finalCapture() {
              throw new Error('Offline delivery preparation fixture cannot start a native child');
            },
          },
          ref,
        );
        assert.equal(typeof execute, 'function');
        assert.equal(peerReads, 1, 'preparation should use only the initial peer read');
        assert.equal(sshReads, 1, 'the input lease should use bound local SSH metadata');
        status = next.status;
        await assert.rejects(command.checkoutOriginalGcpObserverClientDeliveryCommand(ref), next.refusal);
        assert.equal(peerReads, 2);
        await assert.rejects(command.checkoutOriginalGcpObserverClientDeliveryCommand(ref), /single-use/);
        await assert.rejects(command.readOriginalGcpObserverClientDeliveryCommand(ref), /retired/);
      } finally {
        await reader.close();
      }
    } finally {
      command.closeOriginalGcpObserverClientDeliveryCommand(ref);
    }
  }
  status = 'available';
  instanceId = '126';
  const concurrent = await command.openOriginalGcpObserverClientDeliveryCommand(peer, payload, callback);
  try {
    const started = Promise.withResolvers<void>();
    const allowPeer = Promise.withResolvers<void>();
    let payloadRead = false;
    deferredPeer = async () => {
      started.resolve();
      await allowPeer.promise;
    };
    onPayloadRead = () => {
      payloadRead = true;
    };
    const reading = command.readOriginalGcpObserverClientDeliveryCommand(concurrent);
    try {
      await Promise.race([started.promise, reading]);
      assert.equal(payloadRead, true, 'the independent payload check must run while the peer is still pending');
    } finally {
      allowPeer.resolve();
      await reading;
      deferredPeer = undefined;
      onPayloadRead = undefined;
    }
  } finally {
    command.closeOriginalGcpObserverClientDeliveryCommand(concurrent);
  }

  instanceId = '125';
  const identity = Object.freeze({ pid: 123, group: 123, start: '1', boot: clock.bootId });
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  const ref = await command.openOriginalGcpObserverClientDeliveryCommand(peer, payload, callback);
  const original = await command.inspectOriginalGcpObserverClientDeliveryCommand(ref);
  const outputBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      kind: 'original-observer-installed-client-bytes',
      instanceId,
      nonce: original.request.nonce,
      uid: clock.uid,
      bootId: clock.bootId,
      pythonPath: clock.pythonPath,
      pythonSha256: clock.pythonSha256,
      archiveSha256: archive.sha256,
      clientRoot: '/home/ubuntu/.local/share/xcsh/gcp-observer-clients/125',
      startedMs: now,
      finishedMs: now + 1,
      originalDeadlineMs: original.request.guestDeadlineMs,
      installedBytesVerified: true,
      abiVerified: false,
      guestClientQualified: false,
    }),
  );
  let captureDirectory = '';
  let chunkIssued = false;
  const completion = {
    stdout: { bytes: outputBytes.length, sha256: hash(outputBytes) },
    stderr: { bytes: 0, sha256: hash(Buffer.alloc(0)) },
    originalGroupClosed: true,
    applyRpcQualified: false,
    originalInsertQualified: false,
  } as const;
  const output = {
    async read(channel: string) {
      if (chunkIssued || channel !== 'stdout') return null;
      chunkIssued = true;
      return { bytes: outputBytes, offset: 0, endOffset: outputBytes.length, sha256: completion.stdout.sha256 };
    },
    async finish() {
      return completion;
    },
  };
  const originalOutput = await import('../../src/original-output-stream');
  mock.module('../../src/original-output-stream', () => ({
    ...originalOutput,
    readOriginalExecutionChunk(value: unknown, chunk: OriginalOutputChunk, channel: string) {
      assert.equal(value, output);
      assert.equal(channel, 'stdout');
      return { ...chunk, identity, directory: captureDirectory };
    },
    readOriginalExecutionCompletion(value: unknown, supplied: unknown) {
      assert.equal(value, output);
      assert.equal(supplied, completion);
      return { identity, directory: captureDirectory, completion };
    },
  }));
  mock.module('../../src/signal-free-executor', () => ({
    ...native,
    async signalFreeGcpObserverClientDeliveryExecutor(policy: SignalFreeExecutionPolicy) {
      return async ({ cwd, args }: { cwd: string; args: readonly string[] }) => {
        captureDirectory = cwd;
        const stdin = {
          schemaVersion: 1,
          kind: 'sealed-original-file-stdin',
          path: archive.path,
          sha256: archive.sha256,
          bytes: 7,
          sealed: true,
          snapshotFd: 3,
          dev: '1',
          ino: '1',
        } as const;
        const stdoutPath = join(cwd, 'stdout');
        const stderrPath = join(cwd, 'stderr');
        await policy.beforeRelease?.({
          directory: cwd,
          args,
          identity,
          stdin,
          output,
          stdoutPath,
          stderrPath,
          originalStartMs: policy.originalStartMs,
          originalDeadlineMs: policy.originalDeadlineMs,
          startupDeadlineMs: now + 15000,
        });
        await policy.finalCapture({
          identity,
          stdin,
          stdoutPath,
          stderrPath,
          invocationStartedMs: now,
          finalStartedMs: now,
          finalDeadlineMs: policy.originalDeadlineMs,
          originalDeadlineMs: policy.originalDeadlineMs,
          finishedMs: now + 1,
          submitted: true,
          actualExitCode: 0,
          originalGroupClosed: true,
          signalsSent: false,
        });
        return { code: 0 };
      };
    },
  }));
  try {
    const reader = await delivery.openGcpObserverClientDelivery(ref);
    try {
      const proof = await reader.deliver();
      const before = peerReads;
      await assert.rejects(
        delivery.assertOriginalGcpObserverClientDeliveryContext(proof, { ...callback }),
        /actual callback required/,
      );
      assert.equal(peerReads, before);
      const view = await delivery.assertOriginalGcpObserverClientDeliveryContext(proof, callback);
      assert.equal(peerReads, before + 1, 'the handoff should use the peer returned by the delivery proof read');
      assert.equal(view.verifiedPeer.command, sshCommand);
      assert.equal(view.verifiedPeer.peer.instanceId, instanceId);
      assert.equal(await delivery.readOriginalGcpObserverClientDelivery(proof), view.delivery);
      const abi = await import('../../src/gcp-observer-client-abi-command');
      const beforePreparation = peerReads;
      assert.throws(() => abi.startOriginalGcpObserverClientAbiPreparation(proof, { ...callback }), /actual callback/);
      assert.throws(() => abi.startOriginalGcpObserverClientAbiPreparation({ ...proof }, callback), /Original/);
      const { installation: retained, command: pendingCommand } = abi.startOriginalGcpObserverClientAbiPreparation(
        proof,
        callback,
      );
      const [installation, prepared] = await Promise.all([retained, pendingCommand]);
      try {
        assert.equal(peerReads - beforePreparation, 1, 'paired preparation must verify the peer once');
        assert.equal(
          (await delivery.readOriginalGcpObserverClientInstallation(installation)).originalOutputSha256,
          completion.stdout.sha256,
        );
        assert.equal(
          (await abi.inspectOriginalGcpObserverClientAbiCommand(prepared)).request.deliveryReceiptSha256,
          hash(outputBytes),
        );
        status = 'changed';
        await assert.rejects(abi.checkoutOriginalGcpObserverClientAbiCommand(prepared), /peer identity differs/);
        await assert.rejects(abi.checkoutOriginalGcpObserverClientAbiCommand(prepared), /single-use/);
        await assert.rejects(delivery.readOriginalGcpObserverClientDelivery(proof), /retired/);
      } finally {
        abi.closeOriginalGcpObserverClientAbiCommand(prepared);
        delivery.closeOriginalGcpObserverClientInstallation(installation);
      }
    } finally {
      await reader.close();
    }
  } finally {
    command.closeOriginalGcpObserverClientDeliveryCommand(ref);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
