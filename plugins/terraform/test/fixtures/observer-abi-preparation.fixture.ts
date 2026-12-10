/** Offline fixture for ABI metadata preparation, with no native child execution. */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OriginalApplyCallbackContext } from '../../src/installed-apply-controller';

const directory = await mkdtemp(join(tmpdir(), 'observer-abi-preparation-'));
try {
  let deliveryReads = 0;
  let identityReads = 0;
  let available = true;
  const now = 1200000;
  const callback = {
    phase: 'before',
    original: { executionDirectory: directory, budget: { start: now - 1000, deadline: now + 300000 } },
  } as OriginalApplyCallbackContext;
  const delivery = Object.freeze({});
  const python = Object.freeze({ path: '/fixture/python', sha256: '1'.repeat(64) });
  const executable = Object.freeze({ path: '/fixture/ssh', sha256: '2'.repeat(64) });
  const source = Object.freeze({ python, executable, args: Object.freeze(['observer', 'original-command']) });
  const verifiedPeer = {
    command: Object.freeze({}),
    commandView: source,
    peer: { clock: { sourceStartedMs: now, offsetMinimumMs: -1, offsetMaximumMs: 1 } },
  };
  const deliveryView = {
    delivery: {
      instanceId: '123456',
      uid: 1000,
      bootId: 'boot',
      pythonPath: '/usr/bin/python3',
      pythonSha256: '3'.repeat(64),
      archiveSha256: '4'.repeat(64),
      nonce: '5'.repeat(64),
      receiptSha256: '6'.repeat(64),
      finishedMs: 100,
    },
    peer: Object.freeze({}),
    command: Object.freeze({}),
    verifiedPeer,
    callback,
  };

  mock.module('../../src/linux-clock', () => ({ linuxMonotonicMs: () => now }));
  const originalDelivery = await import('../../src/gcp-observer-client-delivery');
  mock.module('../../src/gcp-observer-client-delivery', () => ({
    ...originalDelivery,
    async assertOriginalGcpObserverClientDeliveryContext(value: unknown, supplied: unknown) {
      assert.equal(value, delivery);
      assert.equal(supplied, callback);
      deliveryReads++;
      if (!available) throw new Error('Original fixture delivery is no longer current');
      return deliveryView;
    },
  }));
  mock.module('../../src/gcp-observer-ssh-local-inputs', () => ({
    async openOriginalGcpObserverSshInputLease() {
      return {
        async assertOriginal() {},
        async assertOriginalIdentity() {
          identityReads++;
        },
        close() {},
      };
    },
  }));
  const originalDeliveryCommand = await import('../../src/gcp-observer-client-delivery-command');
  mock.module('../../src/gcp-observer-client-delivery-command', () => ({
    ...originalDeliveryCommand,
    async assertOriginalGcpObserverClientDeliveryInputs(value: unknown) {
      assert.equal(value, deliveryView.command);
    },
  }));

  const command = await import('../../src/gcp-observer-client-abi-command');
  const native = await import('../../src/signal-free-executor');
  const ref = await command.openOriginalGcpObserverClientAbiCommand(delivery, callback);
  try {
    assert.equal(deliveryReads, 2);
    const execute = await native.signalFreeGcpObserverClientAbiExecutor(
      {
        python,
        executable,
        originalStartMs: callback.original.budget.start,
        originalDeadlineMs: callback.original.budget.deadline,
        async assertOriginal() {},
        async finalCapture() {
          throw new Error('Offline ABI preparation fixture cannot start a native child');
        },
      },
      ref,
    );
    assert.equal(typeof execute, 'function');
    assert.equal(deliveryReads, 2);
    const prepared = await command.inspectOriginalGcpObserverClientAbiCommand(ref);
    assert.equal(deliveryReads, 2);
    assert.ok(identityReads > 0);
    assert.deepEqual(prepared.python, python);
    assert.ok(Object.isFrozen(prepared));
    assert.ok(Object.isFrozen(prepared.args));
    available = false;
    await assert.rejects(
      command.checkoutOriginalGcpObserverClientAbiCommand(ref),
      /Original fixture delivery is no longer current/,
    );
    assert.equal(deliveryReads, 3);
    await assert.rejects(command.checkoutOriginalGcpObserverClientAbiCommand(ref), /single-use/);
    await assert.rejects(command.inspectOriginalGcpObserverClientAbiCommand(ref), /retired/);
  } finally {
    command.closeOriginalGcpObserverClientAbiCommand(ref);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
