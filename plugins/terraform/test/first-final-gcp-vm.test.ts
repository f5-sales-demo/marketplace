import { expect, test } from 'bun:test';
import * as evidence from '../src/gcp-vm-evidence';
import { withEarlyVmFixture } from './fixtures/early-gcp-vm.fixture';

const collect = (input: Parameters<typeof evidence.collectOriginalEarlyGcpVmEvidence>[0]) =>
  (
    evidence as unknown as {
      collectOriginalFinalGcpVmEvidence: typeof evidence.collectOriginalEarlyGcpVmEvidence;
    }
  ).collectOriginalFinalGcpVmEvidence(input);

test('a first final VM sample joins the original insert and fixed reserve without requiring an early VM sample', async () => {
  await withEarlyVmFixture(
    async (input) => {
      await expect(collect(input)).rejects.toThrow('final');
      expect(input.state.serialReads).toBe(0);
    },
    async (input) => {
      for (const key of ['identity', 'callback', 'reader'] as const)
        await expect(collect({ ...input, [key]: { ...input[key] } })).rejects.toThrow('Original');
      const packet = await collect(input);
      expect(packet).not.toBeNull();
      const view = await evidence.readOriginalFinalGcpVmEvidence(packet);
      expect(view.instanceId).toBe(String(input.identity.targetId));
      expect(view.kind).toBe('original-final-gcp-vm-cloud-candidate');
      expect(view.finalDeadlineMs - view.finalStartedMs).toBe(300000);
      expect(view.originalInsertQualified).toBe(false);
      expect(view.executionAuthorized).toBe(false);
      const serial = await evidence.collectOriginalFinalGcpSerialEvidence(packet, '0');
      expect((await evidence.readOriginalFinalGcpSerialSource(packet, serial)).instanceId).toBe(view.instanceId);
      expect(await collect(input)).toBe(packet);
      await expect(evidence.readOriginalFinalGcpVmEvidence({ ...packet })).rejects.toThrow('Original');
    },
    undefined,
    true,
  );
}, 60000);

test('first final capture preserves a changed original incarnation failure after restoration', async () => {
  await withEarlyVmFixture(
    async () => {},
    async (input) => {
      const id = input.state.vm.id;
      input.state.vm.id = '18446744073709551610';
      await expect(collect(input)).rejects.toThrow();
      input.state.vm.id = id;
      await expect(collect(input)).rejects.toThrow();
    },
    undefined,
    true,
  );
}, 60000);

test('first final serial capture permanently refuses an ownership change during the read', async () => {
  await withEarlyVmFixture(
    async () => {},
    async (input) => {
      const packet = await collect(input);
      const vm = input.state.vm;
      input.state.mutateDuringSerial = () => {
        input.state.vm = { ...vm, labels: { 'xcsh-deployment': 'foreign' } };
      };
      await expect(evidence.collectOriginalFinalGcpSerialEvidence(packet, '0')).rejects.toThrow();
      input.state.vm = vm;
      input.state.mutateDuringSerial = undefined;
      await expect(evidence.readOriginalFinalGcpVmEvidence(packet)).rejects.toThrow('retired');
    },
    undefined,
    true,
  );
}, 60000);

test('a first final VM absence is single-use and cannot become a later sample', async () => {
  await withEarlyVmFixture(
    async () => {},
    async (input) => {
      input.state.vmUnavailable = true;
      expect(await collect(input)).toBeNull();
      input.state.vmUnavailable = false;
      expect(await collect(input)).toBeNull();
      expect(input.state.serialReads).toBe(0);
    },
    undefined,
    true,
  );
}, 60000);

test('overlapping reads of the same final VM share a refresh and a later read checks drift', async () => {
  await withEarlyVmFixture(
    async () => {},
    async (input) => {
      const packet = await collect(input);
      expect(packet).not.toBeNull();
      let reads = 0;
      input.state.beforeVmRead = async () => {
        reads++;
      };
      const read = () => evidence.readOriginalFinalGcpVmEvidence(packet, input.callback);
      const [first, second, third] = await Promise.all([read(), read(), read()]);
      expect(reads).toBe(1);
      expect(second).toBe(first);
      expect(third).toBe(first);
      input.state.vm.id = '18446744073709551610';
      await expect(read()).rejects.toThrow();
      expect(reads).toBe(2);
      input.state.vm.id = first.instanceId;
      await expect(read()).rejects.toThrow('retired');
    },
    undefined,
    true,
  );
}, 60000);
