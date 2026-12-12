import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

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
