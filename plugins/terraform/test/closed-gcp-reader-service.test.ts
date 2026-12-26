/** Shared service source tests with synthetic credentials and closed-reader effects. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCeTerraformService } from '../src/service';
import { closedCreateReaderFixture } from './closed-gcp-create-reader-fixtures';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
async function fixture(failClose = false) {
  const f = await closedCreateReaderFixture();
  let closed = false,
    executed = 0;
  const capture = {
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('Original factory not closed');
      await f.input.capture.assertIndependentClosure();
    },
    readReference: () => f.retention.readReference(),
  };
  const policy = {
    accountSha256: hash('original-principal'),
    audienceSha256: hash('synthetic-client'),
    qualificationSha256: hash('qualified-source'),
    acquire: async ({ directory }: { directory: string }) => {
      const bytes = JSON.stringify({
        type: 'authorized_user',
        client_id: 'synthetic-client',
        client_secret: 'synthetic-secret',
        refresh_token: 'synthetic-refresh',
      });
      const path = join(directory, 'original-adc.json');
      await writeFile(path, bytes, { mode: 0o400 });
      const verifiedAt = Date.now();
      return {
        schemaVersion: 1,
        kind: 'google-adc-snapshot',
        owner: f.owner,
        snapshotPath: path,
        snapshotSha256: hash(bytes),
        accountSha256: policy.accountSha256,
        audienceSha256: policy.audienceSha256,
        qualificationSha256: policy.qualificationSha256,
        authenticationReceiptSha256: hash('synthetic-auth'),
        verifiedAt,
        expiresNoEarlierThan: verifiedAt + 3600000,
        assertOriginal: async () => {},
        closeAfterExecutorExit: async () => {
          closed = true;
          if (failClose) throw new Error('Original capture incomplete');
        },
      };
    },
  };
  const options = {
    googleAdc: policy,
    execute: async () => {
      executed++;
      throw new Error('Unexpected invocation');
    },
    closedGcpCreateReaders: capture,
  };
  const service = createCeTerraformService(async () => ({ storage: async () => f.store }) as never, options as never);
  const session = await service.open(f.owner, f.deployment, true);
  await session.googleAdcEnvironment?.();
  const read = async (receipt = f.receipt) => {
    const operation = Reflect.get(session, 'readClosedGcpCreateReaderReference');
    if (typeof operation !== 'function') throw new Error('Original reader service capability missing');
    return operation(receipt);
  };
  return { ...f, session, read, executed: () => executed, capture, closed: () => closed };
}
test('closed reader service requires original retirement before returning its receipt-bound reference', async () => {
  const f = await fixture();
  try {
    await expect(f.read()).rejects.toThrow();
    await f.session.closeGoogleAdc?.();
    expect(await f.read()).toEqual(await f.retention.readReference());
    expect(f.executed()).toBe(0);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('failed original capture closure still permits independently closed source inspection and keeps its flag', async () => {
  const f = await fixture(true);
  try {
    const lock = join(f.directory, '.terraform-executor-lock');
    await mkdir(lock, { mode: 0o700 });
    const flag = join(lock, 'capture-unresolved.json');
    await writeFile(flag, '{"schemaVersion":1}', { mode: 0o400 });
    await expect(f.session.closeGoogleAdc?.()).rejects.toThrow('Original capture incomplete');
    expect(await f.read()).toEqual(await f.retention.readReference());
    expect(await readFile(flag, 'utf8')).toBe('{"schemaVersion":1}');
    expect(f.executed()).toBe(0);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('a retired service refuses changed reader closure and a different create receipt', async () => {
  const f = await fixture();
  try {
    await f.session.closeGoogleAdc?.();
    await expect(f.read({ ...f.receipt, planSha256: '0'.repeat(64) })).rejects.toThrow();
    f.live();
    await expect(f.read()).rejects.toThrow();
    expect(f.executed()).toBe(0);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('reader capability selection is frozen when the owning service is constructed', async () => {
  const f = await fixture();
  try {
    f.capture.readReference = async () => {
      throw new Error('Substituted reader callback');
    };
    await f.session.closeGoogleAdc?.();
    expect(await f.read()).toEqual(await f.retention.readReference());
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
