import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Restrict an existing store before reading it, or create a private one. */
export function ensurePrivateDirectory(root: string): void {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!lstatSync(root).isDirectory()) throw new Error('ARTEX state directory is not a regular directory');
  chmodSync(root, 0o700);
}

/** Write raw run and receipt evidence without exposing partial or permissive files. */
export function writePrivateJson(root: string, name: string, value: unknown): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.json$/.test(name)) throw new Error('invalid ARTEX state filename');
  ensurePrivateDirectory(root);
  const target = join(root, name);
  const temporary = join(root, `.${name}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
    renameSync(temporary, target);
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
  return target;
}
