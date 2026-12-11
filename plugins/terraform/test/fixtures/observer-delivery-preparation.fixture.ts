/** Offline delivery preparation with real local inputs and no native child. */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OriginalApplyCallbackContext } from '../../src/installed-apply-controller';
import { readOwnedInstalledInput } from '../../src/installed-runtime';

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
      return Object.freeze({ input: archive });
    },
  }));
  mock.module('../../src/linux-clock', () => ({ linuxMonotonicMs: () => now }));
  mock.module('../../src/original-access-reader-source', () => ({
    bindOriginalAccessReaderCapture() {},
    async openOriginalAccessReaderCapture() {
      return Object.freeze({});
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
} finally {
  await rm(directory, { recursive: true, force: true });
}
