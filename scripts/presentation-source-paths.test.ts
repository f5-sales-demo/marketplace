import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existingSourcePaths } from './presentation-tracker.mjs';

test('source fingerprints exclude directories and directory links while retaining real files and file links', async () => {
  const root = await mkdtemp(join(tmpdir(), 'presentation-source-types-'));
  try {
    await mkdir(join(root, 'dependencies'));
    await writeFile(join(root, 'source.ts'), 'export const source = true;');
    await symlink(join(root, 'dependencies'), join(root, 'node_modules'), 'dir');
    await symlink(join(root, 'source.ts'), join(root, 'source-link.ts'), 'file');
    const files = existingSourcePaths(root, [
      'source.ts',
      'node_modules',
      'dependencies',
      'source-link.ts',
      'missing.ts',
      'source.ts',
    ]);
    expect(files).toEqual(['source-link.ts', 'source.ts']);
    expect(files.map((path) => readFileSync(join(root, path), 'utf8'))).toEqual([
      'export const source = true;',
      'export const source = true;',
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
