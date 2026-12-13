import { chmod, lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SetupError } from './source';

/** The ARTEX-owned home directory: service checkout, state and the stored credential. */
export const DEFAULT_ARTEX_HOME = join('.xcsh', 'artex');

export interface StoredCredential {
  version: 1;
  url: string;
  proxy?: string;
  password: string;
  updatedAt: string;
}

export function artexHome(environment: Record<string, string | undefined>): string {
  const configured = environment.ARTEX_HOME?.trim();
  return configured ? configured : join(homedir(), DEFAULT_ARTEX_HOME);
}

export function credentialPath(home: string): string {
  return join(home, 'credentials.json');
}

export function pendingModelKeyPath(home: string): string {
  return join(home, 'state', 'pending-model-key.json');
}

export interface ModelKeyStore {
  set(provider: string, credential: { type: 'api_key'; key: string }): Promise<void>;
  close?(): void;
}

/** Save a successfully tested interactive key through xcsh, then erase its short-lived handoff. */
export async function consumePendingModelKey(home: string, openStore: () => Promise<ModelKeyStore>): Promise<boolean> {
  const path = pendingModelKeyPath(home);
  let file: Awaited<ReturnType<typeof lstat>>;
  try {
    file = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  if (!file.isFile() || (file.mode & 0o077) !== 0) {
    await unlink(path);
    throw new SetupError('The pending model key handoff was not a private regular file.');
  }
  let record: { key?: unknown; createdAt?: unknown };
  try {
    record = JSON.parse(await readFile(path, 'utf8')) as { key?: unknown; createdAt?: unknown };
  } catch {
    await unlink(path);
    throw new SetupError('The pending model key handoff was invalid.');
  }
  const createdAt = typeof record.createdAt === 'string' ? Date.parse(record.createdAt) : NaN;
  if (
    typeof record.key !== 'string' ||
    !record.key ||
    !Number.isFinite(createdAt) ||
    createdAt > Date.now() + 60_000 ||
    Date.now() - createdAt > 5 * 60_000
  ) {
    await unlink(path);
    throw new SetupError('The pending model key handoff was invalid or expired.');
  }
  const storage = await openStore();
  try {
    await storage.set('abliteration', { type: 'api_key', key: record.key });
  } finally {
    storage.close?.();
  }
  await unlink(path);
  return true;
}

/** Read the credential ARTEX setup owns; a malformed or empty file is not a credential. */
export async function readStoredCredential(home: string): Promise<StoredCredential | undefined> {
  let raw: string;
  try {
    raw = await readFile(credentialPath(home), 'utf8');
  } catch {
    return undefined;
  }
  try {
    const value = JSON.parse(raw) as Partial<StoredCredential>;
    if (typeof value.password !== 'string' || !value.password) return undefined;
    if (typeof value.url !== 'string' || !value.url) return undefined;
    return value as StoredCredential;
  } catch {
    return undefined;
  }
}

/** Persist the credential at mode 0600 by rename, so a partial write is never readable. */
export async function writeStoredCredential(home: string, credential: Omit<StoredCredential, 'version' | 'updatedAt'>) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const record: StoredCredential = {
    version: 1,
    url: credential.url,
    ...(credential.proxy ? { proxy: credential.proxy } : {}),
    password: credential.password,
    updatedAt: new Date().toISOString(),
  };
  const target = credentialPath(home);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, target);
}

/**
 * A password from the process environment wins; otherwise the credential ARTEX setup
 * stored is used, so a fresh session needs no exported variable.
 */
export async function resolvePassword(
  home: string,
  environment: Record<string, string | undefined>,
): Promise<{ password?: string; source: 'environment' | 'store' | 'none' }> {
  if (environment.ARTEX_PASSWORD) return { password: environment.ARTEX_PASSWORD, source: 'environment' };
  const stored = await readStoredCredential(home);
  if (stored) return { password: stored.password, source: 'store' };
  return { source: 'none' };
}
