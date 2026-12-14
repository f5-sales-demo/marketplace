/** No caller-created delivery, callback or command can authorize guest probes. */
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import * as command from '../src/gcp-observer-client-abi-command';

test('ABI command requires the exact original successful delivery and callback', async () => {
  await expect(
    command.openOriginalGcpObserverClientAbiCommand(
      { schemaVersion: 1, kind: 'original-gcp-observer-client-delivery-reference' },
      {} as never,
    ),
  ).rejects.toThrow('Original');
});
test('serialized ABI command cannot provide execution or source-input authority', async () => {
  const fake = { schemaVersion: 1, kind: 'original-gcp-observer-client-abi-command-reference' };
  await expect(command.inspectOriginalGcpObserverClientAbiCommand(fake)).rejects.toThrow('Original');
  await expect(command.readOriginalGcpObserverClientAbiCommand(fake)).rejects.toThrow('Original');
  await expect(command.assertOriginalGcpObserverClientAbiInputs(fake)).rejects.toThrow('Original');
  const native = await import('../src/signal-free-executor');
  await expect(native.signalFreeGcpObserverClientAbiExecutor({} as never, fake)).rejects.toThrow('Original');
});

test('ABI setup reads bound metadata and checkout revalidates current delivery', () => {
  const fixture = join(import.meta.dir, 'fixtures/observer-abi-preparation.fixture.ts');
  const result = Bun.spawnSync([process.execPath, fixture], { stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}, 15000);

test('native ABI output uses admitted identities between the full delivery checks', () => {
  const fixture = join(import.meta.dir, 'fixtures/observer-abi-preparation.fixture.ts');
  const result = Bun.spawnSync([process.execPath, fixture, 'capture-output'], { stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}, 30000);

test('native ABI preflight revalidates original delivery before spawning a gate', () => {
  const fixture = join(import.meta.dir, 'fixtures/observer-abi-preparation.fixture.ts');
  const result = Bun.spawnSync([process.execPath, fixture, 'preflight-refusal'], { stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}, 30000);
