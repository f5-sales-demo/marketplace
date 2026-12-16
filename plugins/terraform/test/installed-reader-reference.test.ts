/** Offline source-reference tests; cloud effects and installed acceptance are separate. */
import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import { createInstalledReaderInputRetention } from '../src/installed-reader-input-retention';
import { readOwnedInstalledInput } from '../src/installed-runtime';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'reader-reference-'));
  const owner = {
    provider: 'gcp',
    engine: 'terraform',
    account: 'example-project',
    region: 'us-west1',
    deploymentId: 'example',
  } as const;
  const store = await CeDeploymentStore.open(join(root, 'storage'), owner);
  const source = join(root, 'source.json');
  await writeFile(source, '{"source":"original"}', { mode: 0o400 });
  const inputs = { source: (await readOwnedInstalledInput(source)).binding };
  let reads = 0;
  const retention = createInstalledReaderInputRetention({
    store,
    owner,
    executionDirectory: root,
    readInputs: async () => {
      reads++;
      return inputs;
    },
  });
  return { root, owner, store, source, inputs, retention, reads: () => reads };
}
test('reference requires original retention and cannot create or select a record by inspection', async () => {
  const f = await fixture();
  try {
    await expect(f.retention.readReference()).rejects.toThrow();
    expect(
      (await readdir(f.store.directory)).filter((p) => p.startsWith('immutable-installed-reader-inputs-')),
    ).toHaveLength(0);
    await f.retention.retain();
    const reference = await f.retention.readReference();
    const bytes = await f.store.readImmutableBytes(reference);
    const record = JSON.parse(bytes.toString());
    expect(record.readerInputs).toEqual(f.inputs);
    expect(record.owner).toEqual(f.owner);
    expect(record.executionAccepted).toBe(false);
    expect(record.guestAcceptanceComplete).toBe(false);
    expect(Object.isFrozen(reference)).toBe(true);
    expect(Object.isFrozen(reference.binding)).toBe(true);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('concurrent retention and reference retrieval reuse exactly one original immutable record', async () => {
  const f = await fixture();
  try {
    await Promise.all([f.retention.retain(), f.retention.retain()]);
    const references = await Promise.all(Array.from({ length: 5 }, () => f.retention.readReference()));
    expect(
      references.every((r) => r.binding.sha256 === references[0].binding.sha256 && r.name === references[0].name),
    ).toBe(true);
    expect(
      (await readdir(f.store.directory)).filter((p) => p.startsWith('immutable-installed-reader-inputs-')),
    ).toHaveLength(1);
    await f.retention.retain();
    expect(await f.retention.readReference()).toEqual(references[0]);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
for (const target of ['source', 'record'] as const)
  test(`changed original evidence permanently refuses reference retrieval even after restoration: ${target}`, async () => {
    const f = await fixture();
    try {
      await f.retention.retain();
      const reference = await f.retention.readReference();
      const path = target === 'source' ? f.source : reference.binding.path;
      const saved = `${path}.original`;
      const bytes = await readFile(path);
      await rename(path, saved);
      await writeFile(path, bytes, { mode: 0o400 });
      await expect(f.retention.readReference()).rejects.toThrow();
      await rm(path);
      await rename(saved, path);
      await expect(f.retention.readReference()).rejects.toThrow();
      await expect(f.retention.retain()).rejects.toThrow();
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
test('changed storage ownership refuses the reference without replacing the original record', async () => {
  const f = await fixture();
  try {
    await f.retention.retain();
    f.store.owner.account = 'example-foreign-project';
    await expect(f.retention.readReference()).rejects.toThrow();
    expect(
      (await readdir(f.store.directory)).filter((p) => p.startsWith('immutable-installed-reader-inputs-')),
    ).toHaveLength(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
