import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const packed = JSON.parse(await readFile(new URL('./vendor/google-auth-sdk/bundle.json', import.meta.url), 'utf8'));
if (
  packed.version !== '11.3.4' ||
  typeof packed.source !== 'string' ||
  createHash('sha256').update(packed.source).digest('hex') !==
    'f458e32c827f4c3b19fc291aeaf76aee8b1acf8b3385bad562f6706e71ede0ad'
)
  throw new Error('Original packaged Google auth SDK differs');
const sdk = await import(`data:text/javascript;base64,${Buffer.from(packed.source).toString('base64')}`);
export const UserRefreshClient = sdk.UserRefreshClient;
