import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { operationFixture, requestFixture, scope, traceFixture } from './fixtures/gcp-insert.fixture';

test('shipped current insert parser and body validator agree on the pinned Google pair', async () => {
  const runtime = await import(join(import.meta.dir, '../runtime/index.js'));
  const binding = {
    terraformVersion: '1.17.3',
    providerLockSha256: 'e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff',
  };
  const parser = new runtime.GoogleHttpRpcTraceParser(scope, binding);
  const candidates = parser.push(Buffer.from(traceFixture(requestFixture(), operationFixture(), '8.12.0')));
  parser.finish();
  expect(candidates).toHaveLength(1);
  const bodies = parser.consumeBodies(candidates[0]);
  const identity = runtime.inspectOriginalGcpInsertBodies(bodies, binding);
  expect(identity.nodeName).toBe('example-node');
  expect(identity.targetId).toBe('18446744073709551613');
  expect(identity.originalInsertQualified).toBe(false);
  expect(identity.applyRpcQualified).toBe(false);
  expect(() => runtime.inspectOriginalGcpInsertBodies({ ...bodies }, binding)).toThrow(
    'original parser-issued HTTP body capability',
  );
  expect(() =>
    runtime.inspectOriginalGcpInsertBodies(bodies, { ...binding, providerLockSha256: '0'.repeat(64) }),
  ).toThrow('Current installed GCP runtime');
});
