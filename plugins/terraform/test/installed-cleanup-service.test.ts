/** Real storage/recovery/service ownership; synthetic credential and executor effects. */
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertRecoveredClosedGcpCreateSource } from '../src/closed-gcp-create-recovery';
import { createCeTerraformService } from '../src/service';
import { closedReaderGroupFixture } from './closed-reader-group-fixture';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
async function fixture() {
  const f = await closedReaderGroupFixture();
  let calls = 0,
    closed = 0;
  const service = createCeTerraformService(async () => ({ storage: async () => f.store }) as never, {
    resolveRuntime: async (request) => {
      if (!request.cleanupSource) throw new Error('Original cleanup source missing');
      assertRecoveredClosedGcpCreateSource(request.cleanupSource, f.directory);
      const policy = {
        accountSha256: hash('original-principal'),
        audienceSha256: hash('synthetic-client'),
        qualificationSha256: hash('qualified-source'),
        acquire: async () => {
          const bytes = JSON.stringify({
            type: 'authorized_user',
            client_id: 'synthetic-client',
            client_secret: 'synthetic-secret',
            refresh_token: 'synthetic-refresh',
          });
          const snapshotPath = join(f.store.directory, 'cleanup-adc.json');
          await writeFile(snapshotPath, bytes, { mode: 0o400, flag: 'wx' });
          const verifiedAt = Date.now();
          return {
            schemaVersion: 1 as const,
            kind: 'google-adc-snapshot' as const,
            owner: f.owner,
            snapshotPath,
            snapshotSha256: hash(bytes),
            accountSha256: policy.accountSha256,
            audienceSha256: policy.audienceSha256,
            qualificationSha256: policy.qualificationSha256,
            authenticationReceiptSha256: hash('synthetic-auth'),
            verifiedAt,
            expiresNoEarlierThan: verifiedAt + 3600000,
            assertOriginal: async () => {},
            closeAfterExecutorExit: async () => {
              closed++;
            },
          };
        },
      };
      return {
        googleAdc: policy,
        execute: async (invocation) => {
          expect(invocation.cwd).toBe(f.directory);
          expect(invocation.env.GOOGLE_APPLICATION_CREDENTIALS).toBe(join(f.store.directory, 'cleanup-adc.json'));
          calls++;
          return { code: 0, stdout: 'synthetic source effect' };
        },
      };
    },
  });
  return { ...f, service, calls: () => calls, closes: () => closed };
}
test('installed service opens cleanup execution only from recovered original create readers and retires it without replay', async () => {
  const f = await fixture();
  try {
    const open = Reflect.get(f.service, 'openGcpCleanupExecution');
    if (typeof open !== 'function') throw new Error('Installed cleanup execution capability absent');
    const cleanup = await open(f.owner, f.deployment, f.receipt);
    try {
      expect(cleanup.executionAuthorized).toBe(false);
      expect(cleanup.readerReference).toEqual(await f.retention.readReference());
      expect(f.calls()).toBe(0);
      const session = await cleanup.openSession();
      if (!session.readApplyCheckpoint) throw new Error('Original checkpoint reader unavailable');
      expect((await session.readApplyCheckpoint(f.receipt)).state).toBe('applied');
      await expect(session.plan({})).rejects.toThrow();
      expect(f.calls()).toBe(0);
      const env = await cleanup.googleAdcEnvironment();
      expect((await cleanup.execute({ cwd: f.directory, args: ['version', '-json'], env })).code).toBe(0);
      expect(f.calls()).toBe(1);
    } finally {
      await cleanup.close();
    }
    expect(f.closes()).toBe(1);
    await expect(cleanup.execute({ cwd: f.directory, args: ['version', '-json'], env: {} })).rejects.toThrow();
    expect(f.calls()).toBe(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('wrong original receipt refuses cleanup before runtime selection or credential acquisition', async () => {
  const f = await fixture();
  try {
    const open = Reflect.get(f.service, 'openGcpCleanupExecution');
    if (typeof open !== 'function') throw new Error('Installed cleanup execution capability absent');
    await expect(open(f.owner, f.deployment, { ...f.receipt, planSha256: '0'.repeat(64) })).rejects.toThrow();
    expect(f.calls()).toBe(0);
    expect(f.closes()).toBe(0);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
