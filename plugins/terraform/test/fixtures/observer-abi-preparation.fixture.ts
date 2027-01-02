/** Offline ABI metadata preparation and native output fixture. */
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OriginalApplyCallbackContext } from '../../src/installed-apply-controller';
import { linuxMonotonicMs } from '../../src/linux-clock';
import type { OriginalExecutionOutput } from '../../src/original-output-stream';

const directory = await mkdtemp(join(tmpdir(), 'observer-abi-preparation-'));
try {
  let deliveryReads = 0;
  let identityReads = 0;
  let available = true;
  let fullDeliveryChecks = 0;
  let deliveryIdentityChecks = 0;
  const captureOutput = process.argv[2] === 'capture-output';
  const preflightRefusal = process.argv[2] === 'preflight-refusal';
  const now = linuxMonotonicMs();
  const callback = {
    phase: 'before',
    original: { executionDirectory: directory, budget: { start: now - 1000, deadline: now - 1000 + 7200000 } },
  } as OriginalApplyCallbackContext;
  const delivery = Object.freeze({});
  const pin = async (path: string) => {
    const canonical = await realpath(path);
    return Object.freeze({
      path: canonical,
      sha256: createHash('sha256')
        .update(await readFile(canonical))
        .digest('hex'),
    });
  };
  const python =
    captureOutput || preflightRefusal
      ? await pin(process.env.CE_TEST_PYTHON ?? Bun.which('python3') ?? '')
      : Object.freeze({ path: '/fixture/python', sha256: '1'.repeat(64) });
  const executable =
    captureOutput || preflightRefusal
      ? await pin('/usr/bin/true')
      : Object.freeze({ path: '/fixture/ssh', sha256: '2'.repeat(64) });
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
      fullDeliveryChecks++;
    },
    async assertOriginalGcpObserverClientDeliveryIdentity(value: unknown) {
      assert.equal(value, deliveryView.command);
      deliveryIdentityChecks++;
    },
  }));

  const command = await import('../../src/gcp-observer-client-abi-command');
  const native = await import('../../src/signal-free-executor');
  const ref = await command.openOriginalGcpObserverClientAbiCommand(delivery, callback);
  try {
    assert.equal(deliveryReads, 1);
    let output: OriginalExecutionOutput | undefined;
    let deliveryReadsAtAdmission: number | undefined;
    let checksDuringOutput: { before: number; after: number; deliveryIdentity: number } | undefined;
    const execute = await native.signalFreeGcpObserverClientAbiExecutor(
      {
        python,
        executable,
        originalStartMs: callback.original.budget.start,
        originalDeadlineMs: callback.original.budget.deadline,
        async assertOriginal() {},
        async beforeRelease(admission) {
          output = admission.output;
          deliveryReadsAtAdmission = deliveryReads;
        },
        async finalCapture(value) {
          assert.ok(captureOutput && output && value.originalGroupClosed);
          const before = fullDeliveryChecks;
          const identityBefore = deliveryIdentityChecks;
          for (const channel of ['stdout', 'stderr'] as const) while (await output.read(channel)) {}
          await output.finish();
          checksDuringOutput = {
            before,
            after: fullDeliveryChecks,
            deliveryIdentity: deliveryIdentityChecks - identityBefore,
          };
        },
      },
      ref,
    );
    assert.equal(typeof execute, 'function');
    assert.equal(deliveryReads, 1);
    const prepared = await command.inspectOriginalGcpObserverClientAbiCommand(ref);
    assert.equal(deliveryReads, 1);
    assert.ok(identityReads > 0);
    assert.deepEqual(prepared.python, python);
    assert.ok(Object.isFrozen(prepared));
    assert.ok(Object.isFrozen(prepared.args));
    if (captureOutput) {
      const result = await execute({ cwd: directory, args: [...prepared.args], env: { LC_ALL: 'C' } });
      assert.equal(result.code, 0);
      assert.equal(deliveryReadsAtAdmission, 2, 'ABI gate repeated full delivery verification before admission');
      assert.equal(deliveryReads, 3, 'ABI native release must verify the complete original delivery');
      assert.ok(checksDuringOutput);
      assert.ok(checksDuringOutput.before > 0);
      assert.equal(
        checksDuringOutput.after - checksDuringOutput.before,
        0,
        'ABI output reads repeated full delivery input checks',
      );
      assert.ok(checksDuringOutput.deliveryIdentity > 0);
      assert.equal(
        fullDeliveryChecks - checksDuringOutput.after,
        2,
        'ABI requires one check after capture and one after the native executor returns',
      );
    }
    available = false;
    if (captureOutput) {
      await assert.rejects(command.checkoutOriginalGcpObserverClientAbiCommand(ref), /single-use/);
    } else if (preflightRefusal) {
      await assert.rejects(
        execute({ cwd: directory, args: [...prepared.args], env: { LC_ALL: 'C' } }),
        /no longer current/,
      );
      assert.equal(output, undefined);
      assert.equal(deliveryReads, 2);
      const [receipt] = await native.collectOriginalSignalFreeUnspawnedExecutions(execute);
      assert.ok(receipt);
      const record = JSON.parse(await readFile(receipt.path, 'utf8'));
      assert.equal(record.phase, 'initial-input-guard');
      assert.equal(record.layer, 'native');
      assert.equal(record.nativeSpawnInvoked, false);
      await assert.rejects(command.checkoutOriginalGcpObserverClientAbiCommand(ref), /single-use/);
    } else {
      await assert.rejects(
        command.checkoutOriginalGcpObserverClientAbiCommand(ref),
        /Original fixture delivery is no longer current/,
      );
      assert.equal(deliveryReads, 2);
      await assert.rejects(command.checkoutOriginalGcpObserverClientAbiCommand(ref), /single-use/);
      await assert.rejects(command.inspectOriginalGcpObserverClientAbiCommand(ref), /retired/);
    }
  } finally {
    command.closeOriginalGcpObserverClientAbiCommand(ref);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
