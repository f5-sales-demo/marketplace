/** Actual shared storage and runner preparation; synthetic closed-reader/credential effects only. */
import { expect, test } from 'bun:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readClosedGcpCreateReaderReference } from '../src/closed-gcp-create-readers';

import { closedCreateReaderFixture as fixture } from './closed-gcp-create-reader-fixtures';

test('closed original creation returns its exact reader reference without commands or state mutation', async () => {
  const f = await fixture();
  try {
    const before = await readFile(join(f.directory, 'plan-receipt.json'));
    const reference = await readClosedGcpCreateReaderReference(f.input);
    expect(reference).toEqual(await f.retention.readReference());
    expect(await readFile(join(f.directory, 'plan-receipt.json'))).toEqual(before);
    expect(f.reads()).toBe(1);
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
test('failed capture permits original closure inspection while preserving its unresolved flag', async () => {
  const f = await fixture();
  try {
    const lock = join(f.directory, '.terraform-executor-lock');
    await mkdir(lock, { mode: 0o700 });
    const flag = join(lock, 'capture-unresolved.json');
    await writeFile(flag, '{"schemaVersion":1}', { mode: 0o400 });
    await writeFile(join(f.directory, 'plan-receipt.json'), JSON.stringify({ state: 'applying', receipt: f.receipt }), {
      mode: 0o600,
    });
    const reference = await readClosedGcpCreateReaderReference(f.input);
    expect(reference).toEqual(await f.retention.readReference());
    expect(await readFile(flag, 'utf8')).toBe('{"schemaVersion":1}');
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
for (const fault of ['planned', 'receipt', 'owner', 'live'] as const)
  test(`closed original reader inspection rejects invalid authority before publication: ${fault}`, async () => {
    const f = await fixture();
    try {
      if (fault === 'planned')
        await writeFile(
          join(f.directory, 'plan-receipt.json'),
          JSON.stringify({ state: 'planned', receipt: f.receipt }),
          { mode: 0o600 },
        );
      if (fault === 'receipt') f.input.receipt = { ...f.receipt, planSha256: '0'.repeat(64) };
      if (fault === 'owner') f.input.owner = { ...f.owner, account: 'example-foreign-project' } as never;
      if (fault === 'live') f.live();
      await expect(readClosedGcpCreateReaderReference(f.input)).rejects.toThrow();
      expect(f.reads()).toBe(0);
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
test('ownership change during reference retrieval discards the source result', async () => {
  const f = await fixture();
  try {
    const read = f.input.capture.readReference;
    f.input.capture.readReference = async () => {
      const reference = await read();
      f.live();
      return reference;
    };
    await expect(readClosedGcpCreateReaderReference(f.input)).rejects.toThrow();
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
