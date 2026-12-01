import { expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admitCeContextDirectory } from '../../src/ce/state-directory';

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ce-context-route-')));
  const home = join(root, 'home'),
    config = join(root, 'original-config'),
    directory = join(config, 'xcsh/contexts');
  await mkdir(home, { mode: 0o700 });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(
    join(directory, 'example-context.json'),
    '{"apiUrl":"https://example.test","apiToken":"synthetic-fixture"}',
    { mode: 0o600 },
  );
  const route = join(home, '.config');
  await symlink(config, route);
  return { root, home, config, directory, route };
}
test('ordinary context route admits original canonical storage without changing credential bytes', async () => {
  const f = await fixture();
  let admission: Awaited<ReturnType<typeof admitCeContextDirectory>> | undefined;
  try {
    const before = await readFile(join(f.directory, 'example-context.json'));
    admission = await admitCeContextDirectory({}, f.home);
    expect(admission.path).toBe(f.directory);
    await admission.assertOriginal();
    expect(await readFile(join(admission.path, 'example-context.json'))).toEqual(before);
    expect(await realpath(f.route)).toBe(f.config);
  } finally {
    admission?.close();
    await rm(f.root, { recursive: true, force: true });
  }
});
test('explicit aliased and noncanonical config inputs refuse; canonical explicit input is supported', async () => {
  const f = await fixture();
  let admission: Awaited<ReturnType<typeof admitCeContextDirectory>> | undefined;
  try {
    for (const path of [f.route, '', `${f.config}/`, `${f.config}/../original-config`])
      await expect(admitCeContextDirectory({ XDG_CONFIG_HOME: path }, f.home)).rejects.toThrow();
    admission = await admitCeContextDirectory({ XDG_CONFIG_HOME: f.config }, f.home);
    expect(admission.path).toBe(f.directory);
    await admission.assertOriginal();
  } finally {
    admission?.close();
    await rm(f.root, { recursive: true, force: true });
  }
});
test('redirected ordinary context route permanently retires original admission even after restoration', async () => {
  const f = await fixture();
  let admission: Awaited<ReturnType<typeof admitCeContextDirectory>> | undefined;
  try {
    admission = await admitCeContextDirectory({}, f.home);
    const other = join(f.root, 'other-config');
    await mkdir(join(other, 'xcsh/contexts'), { recursive: true, mode: 0o700 });
    await unlink(f.route);
    await symlink(other, f.route);
    await expect(admission.assertOriginal()).rejects.toThrow();
    await unlink(f.route);
    await symlink(f.config, f.route);
    await expect(admission.assertOriginal()).rejects.toThrow();
  } finally {
    admission?.close();
    await rm(f.root, { recursive: true, force: true });
  }
});
test('context admission never creates missing configuration or credential directories', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ce-missing-context-')));
  try {
    await expect(admitCeContextDirectory({}, root)).rejects.toThrow();
    expect(await Bun.file(join(root, '.config')).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('unsafe context directory remains refused before credentials are admitted', async () => {
  const f = await fixture();
  try {
    await chmod(f.directory, 0o777);
    await expect(admitCeContextDirectory({}, f.home)).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
