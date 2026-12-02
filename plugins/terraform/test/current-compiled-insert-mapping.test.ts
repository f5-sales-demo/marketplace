import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { operationFixture, requestFixture, scope, traceFixture } from './fixtures/gcp-insert.fixture';

test('shipped current insert parser and body validator agree on the pinned Google pair', async () => {
  const runtime = await import(join(import.meta.dir, '../runtime/index.js'));
  const binding = {
    terraformVersion: '1.17.3',
    providerLockSha256: '115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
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
