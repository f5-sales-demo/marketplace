import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const XCSH_PROVIDER_VERSION = '15.17.23';
export const XCSH_PROVIDER_LOCK_SHA256 = 'd8f52ca5be2c561ff6a1972b86167f9c40a8510f4250b1a403ed82698f3088a5';

/** Load the immutable XC provider lock shared by cloud-specific lifecycle translators. */
export async function loadXcshProviderLock(): Promise<string> {
  const value = await readFile(new URL('../locks/xcsh-provider.hcl', import.meta.url), 'utf8');
  if (createHash('sha256').update(value).digest('hex') !== XCSH_PROVIDER_LOCK_SHA256)
    throw new Error('Published XC provider lock changed');
  return value;
}
