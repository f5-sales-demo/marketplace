import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OriginalApplyCallbackContext } from '../../src/installed-apply-controller';

const directory = await mkdtemp(join(tmpdir(), 'observer-ssh-command-'));
try {
  const binding = { path: '/fixture/bin/ssh', sha256: 'a'.repeat(64) };
  const trust = Object.freeze({});
  const key = Object.freeze({});
  const clients = Object.freeze({});
  const callback = {
    phase: 'after',
    original: { executionDirectory: directory, inputs: { python: binding } },
  } as unknown as OriginalApplyCallbackContext;
  let hostReads = 0;
  let pending: { entered: () => void; release: Promise<void> } | undefined;
  const hostTrust = await import('../../src/gcp-observer-host-trust-reader');
  mock.module('../../src/gcp-observer-host-trust-reader', () => ({
    ...hostTrust,
    async assertOriginalGcpObserverHostTrustContext(value: unknown, owner: unknown) {
      assert.equal(value, trust);
      assert.equal(owner, callback);
      hostReads++;
      const active = pending;
      active?.entered();
      await active?.release;
      return { knownHosts: binding, address: '192.0.2.1', instanceId: '123' };
    },
  }));
  const campaign = await import('../../src/gcp-observer-campaign-key');
  mock.module('../../src/gcp-observer-campaign-key', () => ({
    ...campaign,
    async assertOriginalGcpObserverCampaignKeyContext(value: unknown, owner: unknown) {
      assert.equal(value, key);
      assert.equal(owner, callback);
      return { key: binding, instanceId: '123' };
    },
  }));
  const profile = await import('../../src/gcp-ssh-client-profile');
  mock.module('../../src/gcp-ssh-client-profile', () => ({
    ...profile,
    async readOriginalGcpSshClientProfile(value: unknown) {
      assert.equal(value, clients);
      return { files: { ssh: binding } };
    },
  }));
  const controller = await import('../../src/installed-apply-controller');
  mock.module('../../src/installed-apply-controller', () => ({
    ...controller,
    async assertOriginalApplyCallback(owner: unknown) {
      assert.equal(owner, callback);
    },
  }));
  const monitor = await import('../../src/original-input-monitor');
  mock.module('../../src/original-input-monitor', () => ({
    ...monitor,
    async monitorOriginalInputs() {
      return { async assertOriginalIdentity() {}, async assertOriginal() {}, close() {} };
    },
  }));

  const {
    closeOriginalGcpObserverSshCommand,
    openOriginalGcpObserverSshCommand,
    readOriginalGcpObserverSshCommand,
    readOriginalGcpObserverSshCommandSources,
  } = await import('../../src/gcp-observer-ssh-command');
  const command = await openOriginalGcpObserverSshCommand(trust, key, clients, callback);
  assert.equal(hostReads, 1);
  const barrier = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  pending = { entered: entered.resolve, release: barrier.promise };
  const first = readOriginalGcpObserverSshCommand(command);
  const second = readOriginalGcpObserverSshCommandSources(command, trust, key, callback);
  await entered.promise;
  barrier.resolve();
  const [view, sources] = await Promise.all([first, second]);
  assert.equal(view, sources.command);
  assert.equal(hostReads, 2, 'the two readers must share one pending proof');

  pending = undefined;
  assert.equal(await readOriginalGcpObserverSshCommand(command), view);
  assert.equal(hostReads, 3, 'a later reader must verify the source again');

  const closeBarrier = Promise.withResolvers<void>();
  const closeEntered = Promise.withResolvers<void>();
  pending = { entered: closeEntered.resolve, release: closeBarrier.promise };
  const closing = Promise.allSettled([
    readOriginalGcpObserverSshCommand(command),
    readOriginalGcpObserverSshCommandSources(command, trust, key, callback),
  ]);
  await closeEntered.promise;
  closeOriginalGcpObserverSshCommand(command);
  closeBarrier.resolve();
  for (const result of await closing) {
    assert(result.status === 'rejected');
    assert.match(String(result.reason), /Original observer SSH command retired/);
  }
  await assert.rejects(readOriginalGcpObserverSshCommand(command), /Original observer SSH command retired/);
  assert.equal(hostReads, 4);
} finally {
  await rm(directory, { recursive: true, force: true });
}
