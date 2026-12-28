/** Original issuers with explicit offline cloud observations; no live acceptance. */
import { expect, spyOn, test } from 'bun:test';
import * as target from '../src/gcp-ce-sli-target';
import * as qualified from '../src/gcp-observer-qualified-clients';
import * as peer from '../src/gcp-observer-ssh-peer';
import * as ce from '../src/gcp-vm-evidence';
import { withEarlyVmFixture } from './fixtures/early-gcp-vm.fixture';

test('CE scan target joins the reviewed SLI role to the original numeric VM and rejects copied contexts', async () => {
  await withEarlyVmFixture(async (input) => {
    const vm = await ce.collectOriginalEarlyGcpVmEvidence(input);
    let instanceReads = 0;
    input.state.beforeVmRead = async () => {
      instanceReads++;
    };
    const ref = await target.openOriginalGcpCeSliTarget(vm, input.callback);
    expect(instanceReads).toBe(4);
    const original = await target.readOriginalGcpCeSliTarget(ref);
    expect(instanceReads).toBe(6);
    expect(original.address).toBe('10.2.0.2');
    expect(original.interfaceIndex).toBe(1);
    expect(original.role).toBe('sli');
    expect(original.instanceId).toBe(String(input.state.operation.targetId));
    expect(original.callback).toBe(input.callback);
    expect(original.sshTrustQualified).toBe(false);
    const serial = await ce.collectOriginalEarlyGcpSerialEvidence(vm, '0');
    const serialSource = await target.readOriginalGcpCeSliSerialSource(ref, serial, input.callback);
    expect(serialSource.instanceId).toBe(original.instanceId);
    expect(serialSource.contents).toBe('original-node-serial\n');
    await expect(target.readOriginalGcpCeSliSerialSource({ ...ref }, serial, input.callback)).rejects.toThrow(
      'Original',
    );
    await expect(target.readOriginalGcpCeSliSerialSource(ref, { ...serial }, input.callback)).rejects.toThrow(
      'Original',
    );
    await expect(target.readOriginalGcpCeSliSerialSource(ref, serial, { ...input.callback })).rejects.toThrow(
      'Original',
    );
    await expect(target.readOriginalGcpCeSliTarget({ ...ref })).rejects.toThrow('Original');
    await expect(target.assertOriginalGcpCeSliTargetContext(ref, { ...input.callback })).rejects.toThrow('Original');
    await target.assertOriginalGcpCeSliTargetContext(ref, input.callback);
    await expect(target.openOriginalGcpCeSliTarget({ ...vm }, input.callback)).rejects.toThrow('Original');
    await expect(target.openOriginalGcpCeSliTarget(vm, { ...input.callback })).rejects.toThrow('Original');
    // A success-shaped caller receipt cannot authorize an observer-assisted scan.
    await expect(
      target.bindOriginalGcpCeObserverScanContext(
        ref,
        {
          schemaVersion: 1,
          kind: 'original-verified-gcp-observer-peer-reference',
          instanceId: '123456',
          challengeMatched: true,
        },
        input.callback,
      ),
    ).rejects.toThrow('Original verified observer');
    await target.readOriginalGcpCeSliTarget(ref);
    await expect(
      target.bindOriginalQualifiedGcpCeObserverScanContext(
        ref,
        { schemaVersion: 1, kind: 'original-gcp-observer-client-abi-reference', guestClientQualified: true },
        input.callback,
      ),
    ).rejects.toThrow('Original');
    await target.readOriginalGcpCeSliTarget(ref);
    const nics = input.state.vm.networkInterfaces as Array<{ networkIP: string }>;
    const address = nics[1].networkIP;
    nics[1].networkIP = '10.2.0.9';
    await expect(target.readOriginalGcpCeSliTarget(ref)).rejects.toThrow();
    nics[1].networkIP = address;
    await expect(target.readOriginalGcpCeSliTarget(ref)).rejects.toThrow('retired');
  });
}, 60000);

test('final CE target uses the reserved original final callback and refuses an early source', async () => {
  let early: unknown;
  await withEarlyVmFixture(
    async (input) => {
      early = await ce.collectOriginalEarlyGcpVmEvidence(input);
    },
    async (final) => {
      const vm = await ce.handoffOriginalEarlyGcpVmEvidence(early, final);
      let instanceReads = 0;
      final.state.beforeVmRead = async () => {
        instanceReads++;
      };
      await expect(ce.readOriginalFinalGcpVmEvidence(vm, { ...final.callback })).rejects.toThrow('Original');
      expect(instanceReads).toBe(0);
      const ref = await target.openOriginalGcpCeSliTarget(vm, final.callback);
      expect(instanceReads).toBe(4);
      const original = await target.readOriginalGcpCeSliTarget(ref);
      expect(instanceReads).toBe(6);
      expect(original.address).toBe('10.2.0.2');
      expect(original.callback).toBe(final.callback);
      const serial = await ce.collectOriginalFinalGcpSerialEvidence(vm, '0');
      instanceReads = 0;
      const serialSource = await target.readOriginalGcpCeSliSerialSource(ref, serial, final.callback);
      expect(instanceReads).toBe(2);
      expect(serialSource.contents).toBe('original-node-serial\n');
      expect(serialSource.instanceId).toBe(original.instanceId);
      instanceReads = 0;
      await expect(target.readOriginalGcpCeSliTargetAndSerial(ref, { ...serial }, final.callback)).rejects.toThrow(
        'issued serial pairing',
      );
      await expect(target.readOriginalGcpCeSliTargetAndSerial(ref, serial, { ...final.callback })).rejects.toThrow(
        'serial context',
      );
      expect(instanceReads).toBe(0);
      const [joined, sibling] = await Promise.all([
        target.readOriginalGcpCeSliTargetAndSerial(ref, serial, final.callback),
        target.readOriginalGcpCeSliTargetAndSerial(ref, serial, final.callback),
      ]);
      expect(joined === sibling).toBe(true);
      expect(Object.isFrozen(joined)).toBe(true);
      expect(joined.target).toBe(original);
      expect(joined.serial).toEqual(serialSource);
      expect(instanceReads).toBe(2);
      const refreshed = await target.readOriginalGcpCeSliTargetAndSerial(ref, serial, final.callback);
      expect(refreshed).not.toBe(joined);
      expect(instanceReads).toBe(4);
      await expect(target.openOriginalGcpCeSliTarget(early, final.callback)).rejects.toThrow('Original');
      await expect(target.assertOriginalGcpCeSliTargetContext(ref, { ...final.callback })).rejects.toThrow('Original');
      await target.readOriginalGcpCeSliTarget(ref);
      const originalVm = final.state.vm;
      instanceReads = 0;
      final.state.beforeVmRead = async () => {
        if (++instanceReads === 2) final.state.vm = { ...originalVm, canIpForward: !originalVm.canIpForward };
      };
      await expect(target.readOriginalGcpCeSliTargetAndSerial(ref, serial, final.callback)).rejects.toThrow(
        'Original VM identity changed during cloud capture',
      );
      expect(instanceReads).toBe(2);
      final.state.vm = originalVm;
      await expect(target.readOriginalGcpCeSliTargetAndSerial(ref, serial, final.callback)).rejects.toThrow('retired');
    },
  );
}, 60000);

test('invented observer peer context cannot release a command or borrow another callback', async () => {
  const fake = { schemaVersion: 1, kind: 'original-qualified-gcp-ce-observer-scan-context-reference' };
  await expect(target.readOriginalQualifiedGcpCeObserverScanContext(fake)).rejects.toThrow('Original');
  await expect(target.assertOriginalQualifiedGcpCeObserverScanContext(fake, {} as never)).rejects.toThrow('Original');
  await expect(
    peer.assertOriginalVerifiedGcpObserverPeerContext(
      {
        schemaVersion: 1,
        kind: 'original-verified-gcp-observer-peer-reference',
        challengeMatched: true,
      },
      {} as never,
    ),
  ).rejects.toThrow('Original verified observer');
});

test('observer scan preparation settles both sources while original CE verification is in flight', async () => {
  await withEarlyVmFixture(async (input) => {
    const vm = await ce.collectOriginalEarlyGcpVmEvidence(input);
    const reference = await target.openOriginalGcpCeSliTarget(vm, input.callback);
    let startRead = () => {};
    let releaseRead = () => {};
    const readStarted = new Promise<void>((resolve) => {
      startRead = resolve;
    });
    const readRelease = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    input.state.beforeVmRead = async () => {
      startRead();
      await readRelease;
    };
    let clientChecks = 0;
    let settled = false;
    const fake = {
      get schemaVersion() {
        clientChecks++;
        return 1;
      },
      kind: 'original-gcp-observer-client-abi-reference',
    };
    const joined = target.bindOriginalQualifiedGcpCeObserverScanContext(reference, fake, input.callback).then(
      () => {
        settled = true;
        return new Error('Unexpected qualified observer context');
      },
      (error: Error) => {
        settled = true;
        return error;
      },
    );
    try {
      await readStarted;
      expect(clientChecks).toBe(1);
      expect(settled).toBe(false);
    } finally {
      releaseRead();
      expect((await joined).message).toContain('Original observer ABI and actual callback required');
    }
    await target.readOriginalGcpCeSliTarget(reference);
  });
}, 60000);

test('CE scan reuses the peer verified by the fresh ABI read', async () => {
  await withEarlyVmFixture(async (input) => {
    const vm = await ce.collectOriginalEarlyGcpVmEvidence(input);
    const reference = await target.openOriginalGcpCeSliTarget(vm, input.callback);
    const clientReference = Object.freeze({});
    const peerReference = Object.freeze({});
    const firstPeer = Object.freeze({
      callback: input.callback,
      command: Object.freeze({}),
      peer: Object.freeze({ instanceId: '990011' }),
    }) as unknown as Awaited<ReturnType<typeof peer.assertOriginalVerifiedGcpObserverPeerContext>>;
    let currentPeer = firstPeer;
    const readClients = spyOn(qualified, 'assertOriginalQualifiedGcpObserverClientsContext').mockImplementation(
      async (clients, callback) => {
        expect(clients).toBe(clientReference);
        expect(callback).toBe(input.callback);
        return {
          callback,
          abiSchemaVersion: 1,
          peer: peerReference,
          verifiedPeer: currentPeer,
          clients: {
            instanceId: firstPeer.peer.instanceId,
            guestClientQualified: true,
            receiptSha256: 'a'.repeat(64),
          },
        } as unknown as Awaited<ReturnType<typeof qualified.assertOriginalQualifiedGcpObserverClientsContext>>;
      },
    );
    const readPeer = spyOn(peer, 'assertOriginalVerifiedGcpObserverPeerContext').mockRejectedValue(
      new Error('Unexpected second observer peer check'),
    );
    try {
      const scan = await target.bindOriginalQualifiedGcpCeObserverScanContext(
        reference,
        clientReference,
        input.callback,
      );
      expect(target.inspectOriginalQualifiedGcpCeObserverScanContext(scan, input.callback).verifiedPeer).toBe(
        firstPeer,
      );
      currentPeer = Object.freeze({ ...firstPeer });
      const refreshed = await target.assertOriginalQualifiedGcpCeObserverScanContext(scan, input.callback);
      expect(refreshed.verifiedPeer).toBe(currentPeer);
      expect(readClients).toHaveBeenCalledTimes(2);
      expect(readPeer).not.toHaveBeenCalled();

      currentPeer = Object.freeze({ ...firstPeer, command: Object.freeze({}) });
      await expect(target.assertOriginalQualifiedGcpCeObserverScanContext(scan, input.callback)).rejects.toThrow(
        'Original qualified CE/observer/client binding changed',
      );
      await expect(target.assertOriginalQualifiedGcpCeObserverScanContext(scan, input.callback)).rejects.toThrow(
        'retired',
      );
      expect(readClients).toHaveBeenCalledTimes(3);
      expect(readPeer).not.toHaveBeenCalled();
    } finally {
      readPeer.mockRestore();
      readClients.mockRestore();
    }
  });
}, 60000);
