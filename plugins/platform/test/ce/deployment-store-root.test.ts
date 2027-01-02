import { expect, test } from 'bun:test';
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCeDeploymentStore } from '../../src/ce/deployment-store-root';

const owner = {
  provider: 'gcp' as const,
  engine: 'terraform' as const,
  account: 'example-project',
  region: 'northamerica-northeast1',
  deploymentId: 'example-campaign',
};
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ce-normal-home-'));
  const home = join(root, 'home'),
    state = join(root, 'private-state');
  await mkdir(join(home, '.local'), { recursive: true, mode: 0o700 });
  await mkdir(state, { mode: 0o700 });
  const route = join(home, '.local/state');
  await symlink(state, route);
  return { root, home, state, route };
}
test('normal home state alias opens canonical private storage without changing the managed route', async () => {
  const f = await fixture();
  try {
    const before = await lstat(f.route, { bigint: true });
    const link = await readlink(f.route);
    const store = await openCeDeploymentStore({}, owner, f.home);
    expect(store.directory.startsWith(`${join(f.state, 'xcsh/ce-deployments')}/`)).toBe(true);
    expect(JSON.parse(await readFile(join(store.directory, 'owner.json'), 'utf8')).owner).toEqual(owner);
    await store.verify();
    const after = await lstat(f.route, { bigint: true });
    expect(after.ino).toBe(before.ino);
    expect(after.uid).toBe(before.uid);
    expect(await readlink(f.route)).toBe(link);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('explicit storage alias remains refused rather than silently resolving caller input', async () => {
  const f = await fixture();
  try {
    await expect(
      openCeDeploymentStore({ XCSH_CE_DEPLOYMENTS_DIR: join(f.route, 'explicit') }, owner, f.home),
    ).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('explicit state alias remains refused while a canonical explicit state is supported', async () => {
  const f = await fixture();
  try {
    await expect(openCeDeploymentStore({ XDG_STATE_HOME: f.route }, owner, f.home)).rejects.toThrow();
    const store = await openCeDeploymentStore({ XDG_STATE_HOME: f.state }, owner, f.home);
    expect(store.directory.startsWith(`${f.state}/`)).toBe(true);
    await store.verify();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('resolved canonical original storage never follows a later redirected home alias', async () => {
  const f = await fixture();
  try {
    const store = await openCeDeploymentStore({}, owner, f.home);
    const original = store.directory;
    const other = join(f.root, 'other-state');
    await mkdir(other, { mode: 0o700 });
    await rm(f.route);
    await symlink(other, f.route);
    await store.verify();
    expect(store.directory).toBe(original);
    const current = await openCeDeploymentStore({}, owner, f.home);
    expect(current.directory).not.toBe(original);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
