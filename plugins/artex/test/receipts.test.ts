import { expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Receipt, ReceiptStore } from '../src/receipts';
import { makeRunId } from '../src/runs';

test('remediation receipts are private, atomic and replace permissive files', () => {
  const root = mkdtempSync(join(tmpdir(), 'artex-receipt-test-'));
  try {
    const store = new ReceiptStore(root);
    const runId = makeRunId(1_700_000_000_000, new Uint8Array(10).fill(5));
    const receipt: Receipt = {
      version: 1,
      runId,
      createdAt: '2026-12-15T00:00:00Z',
      namespace: 'lab',
      target: 'https://lab.example',
      host: 'lab.example',
      loadBalancer: {
        name: 'lab-lb',
        path: '/api/config/namespaces/lab/http_loadbalancers/lab-lb',
        priorSpec: {},
        priorMetadata: {},
      },
      objects: [],
      suites: ['api'],
      before: [],
    };
    chmodSync(root, 0o775);
    const file = store.save(receipt);
    expect(statSync(root).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    chmodSync(root, 0o775);
    chmodSync(file, 0o664);
    store.save({ ...receipt, target: 'https://changed.example' });
    expect(statSync(root).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8')).target).toBe('https://changed.example');
    expect(readdirSync(root)).toEqual([`${runId}.json`]);
    expect(() => store.save({ ...receipt, runId: '../escape' })).toThrow('invalid ARTEX state filename');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
