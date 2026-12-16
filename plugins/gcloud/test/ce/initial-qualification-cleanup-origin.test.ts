import { expect, test } from 'bun:test';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';

import { initialCleanupFixture as fixture } from './initial-qualification-cleanup-fixtures';

test('initial cleanup refuses replacement of its original session at the final closure boundary', async () => {
  const f = await fixture();
  let closures = 0;
  f.args.assertIndependentClosure = async () => {
    if (++closures === 4) f.runtime.session = { ...f.runtime.session };
  };
  await expect(f.open()).rejects.toThrow();
});

test('initial cleanup refuses ownership replacement during capture and input changes at the final closure boundary', async () => {
  for (const mode of ['identity', 'inputs'] as const) {
    const f = await fixture();
    if (mode === 'identity') {
      let reads = 0;
      Object.assign(f.runtime.session, {
        readStateIdentity: async () => {
          if (++reads === 2) f.replaceOriginalId();
          return { sha256: 'd'.repeat(64), lineage: 'original', serial: 1 };
        },
      });
    } else {
      let closures = 0;
      f.args.assertIndependentClosure = async () => {
        if (++closures === 4) await f.store.write('gcp-terraform-input-identity.json', { schemaVersion: 999 });
      };
    }
    await expect(f.open()).rejects.toThrow();
  }
});

test('initial cleanup binds original immutable authorization and all21 identities without health or public journals', async () => {
  const f = await fixture(),
    origin = await f.open();
  try {
    const proof = await readInitialGcpCleanupOrigin(origin, f.i);
    expect(proof.owned.addresses).toHaveLength(21);
    expect(proof.owned.complete).toBe(true);
    expect(origin.executionAuthorized).toBe(false);
    expect(proof.original.kind).toBe('initial-gcp-qualification-cleanup');
    expect(Object.isFrozen(proof.owned.resources)).toBe(true);
    for (const name of [
      'gcp-tf-deploy-original-authorization.json',
      'gcp-tf-public-deployment.json',
      'gcp-tf-public-ownership.json',
    ])
      await expect(f.store.read(name)).rejects.toThrow();
  } finally {
    origin.close();
  }
});

for (const mode of ['unsubmitted', 'closure', 'approval', 'foreign'] as const)
  test(`initial cleanup refuses invalid original provenance: ${mode}`, async () => {
    const f = await fixture();
    f.change(mode);
    if (mode === 'approval') f.args.approvedPlanHash = `sha256:${'0'.repeat(64)}`;
    if (mode === 'foreign') f.replaceOriginalId();
    await expect(f.open()).rejects.toThrow();
  });

test('interrupted initial apply permits only the identified owning subset for cleanup', async () => {
  const f = await fixture();
  f.change('interrupted');
  f.owned.fields[f.owned.addresses[0]] = null;
  f.owned.live.delete(f.owned.scope[0].selfLink);
  const origin = await f.open();
  try {
    const proof = await readInitialGcpCleanupOrigin(origin, f.i);
    expect(proof.owned.complete).toBe(false);
    expect(proof.owned.addresses).toHaveLength(20);
  } finally {
    origin.close();
  }
});

test('initial cleanup rejects copied capability, closure changes and retired origin', async () => {
  const f = await fixture(),
    origin = await f.open();
  await expect(readInitialGcpCleanupOrigin({ ...origin }, f.i)).rejects.toThrow();
  f.change('closure');
  await expect(readInitialGcpCleanupOrigin(origin, f.i)).rejects.toThrow();
  origin.close();
  await expect(readInitialGcpCleanupOrigin(origin, f.i)).rejects.toThrow();
});

test('initial cleanup permits scoped credential renewal but refuses an endpoint change', async () => {
  const f = await fixture(),
    origin = await f.open();
  try {
    f.environment.XCSH_API_TOKEN = 'synthetic-renewed';
    await readInitialGcpCleanupOrigin(origin, f.i);
    f.environment.XCSH_API_URL = 'https://other.example.test/';
    await expect(readInitialGcpCleanupOrigin(origin, f.i)).rejects.toThrow();
  } finally {
    origin.close();
  }
});

test('initial cleanup rejects replacement of original authorization with identical bytes', async () => {
  const f = await fixture(),
    origin = await f.open();
  try {
    const path = join(f.store.directory, 'immutable-gcp-initial-authorization.json');
    const bytes = await Bun.file(path).arrayBuffer();
    await rename(path, `${path}.original`);
    await writeFile(path, Buffer.from(bytes), { mode: 0o400 });
    await expect(readInitialGcpCleanupOrigin(origin, f.i)).rejects.toThrow();
  } finally {
    origin.close();
  }
});
