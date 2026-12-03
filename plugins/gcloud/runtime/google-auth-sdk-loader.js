import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const packed = JSON.parse(await readFile(new URL('./vendor/google-auth-sdk/bundle.json', import.meta.url), 'utf8'));
if (
  packed.version !== '11.3.4' ||
  typeof packed.source !== 'string' ||
  createHash('sha256').update(packed.source).digest('hex') !==
    'dbf372453367f1af4fbf832c8894f6e6cd1573c4921191e39f7fe3c361bb2687'
)
  throw new Error('Original packaged Google auth SDK differs');
const sdk = await import(`data:text/javascript;base64,${Buffer.from(packed.source).toString('base64')}`);
export const UserRefreshClient = sdk.UserRefreshClient;
