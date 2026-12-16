import { expect, test } from 'bun:test';
import { fingerprint } from '../../src/ce/discovery';
import { applyInitialGcpQualification } from '../../src/ce/initial-qualification-apply';
import { planInitialGcpQualification } from '../../src/ce/initial-qualification-plan';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';

async function fixture() {
  const f = await initialQualificationPlanFixture();
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: async () => ({
      schemaVersion: 1 as const,
      planSha256: f.receipt.planSha256,
      state: 'applied' as const,
    }),
  });
  const plan = await planInitialGcpQualification(f.runtime as never, f.i, f.sources);
  return { ...f, plan };
}
test('exact original initial review consumes durable authorization once and never replays a resume', async () => {
  const f = await fixture();
  const result = await applyInitialGcpQualification(
    f.runtime as never,
    f.i,
    f.plan.record,
    f.plan.review.planHash,
    f.sources,
  );
  expect(result.state).toBe('applied-qualification-pending');
  expect(result.publicationQualified).toBe(false);
  expect(f.seen.apply).toBe(1);
  const resumed = await applyInitialGcpQualification(
    f.runtime as never,
    f.i,
    f.plan.record,
    f.plan.review.planHash,
    f.sources,
  );
  expect(resumed.executionSubmitted).toBe(false);
  expect(resumed.resumeRequired).toBe(true);
  expect(f.seen.apply).toBe(1);
});
test('wrong approval, owning engine or current binding refuses before submission', async () => {
  for (const change of ['approval', 'engine', 'credential', 'policy', 'funding', 'documents'] as const) {
    const f = await fixture();
    const approved = change === 'approval' ? fingerprint('wrong') : f.plan.review.planHash;
    if (change === 'engine') f.i.engine = 'native';
    if (change === 'credential') f.environment.XCSH_API_TOKEN = 'changed-synthetic-value';
    if (change === 'policy') f.policy.normalizedSha256 = fingerprint('changed-policy');
    if (change === 'funding') f.funding.policySha256 = fingerprint('changed-funding');
    if (change === 'documents') f.sources.byol = async () => ({ authorizationHash: fingerprint('changed-document') });
    await expect(
      applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, approved, f.sources),
    ).rejects.toThrow();
    expect(f.seen.apply).toBe(0);
  }
});
test('stale original review cannot obtain initial create authority', async () => {
  const f = await fixture();
  const review = structuredClone(f.plan.review);
  review.createdAt = new Date(Date.now() - 600000).toISOString();
  const { planHash: _, ...body } = review;
  review.planHash = fingerprint(body);
  const record = await f.store.writeImmutableBytes('immutable-stale-review.json', Buffer.from(JSON.stringify(review)));
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, record, review.planHash, f.sources),
  ).rejects.toThrow('stale');
  expect(f.seen.apply).toBe(0);
});
test('a resource that appears after review prevents create submission', async () => {
  const f = await fixture();
  f.runtime.api.exec = async () => ({ exitCode: 1, stdout: '', stderr: 'permission denied' });
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources),
  ).rejects.toThrow();
  expect(f.seen.apply).toBe(0);
});
test('failed original readiness cannot consume an initial authorization or submit', async () => {
  const f = await fixture();
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {
      throw new Error('Original capture readiness failed');
    },
  });
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources),
  ).rejects.toThrow('readiness');
  expect(f.seen.apply).toBe(0);
  await expect(f.store.read('immutable-gcp-initial-authorization.json')).rejects.toThrow();
});
test('interrupted original apply retains consumed authority and resume performs inspection only', async () => {
  const f = await fixture();
  f.runtime.session.apply = async () => {
    f.seen.apply++;
    throw new Error('Interrupted original apply');
  };
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources),
  ).rejects.toThrow('Interrupted');
  expect(f.seen.apply).toBe(1);
  const resumed = await applyInitialGcpQualification(
    f.runtime as never,
    f.i,
    f.plan.record,
    f.plan.review.planHash,
    f.sources,
  );
  expect(resumed.executionSubmitted).toBe(false);
  expect(f.seen.apply).toBe(1);
});

test('credential change inside original readiness refuses before consuming authority', async () => {
  const f = await fixture();
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {
      f.environment.XCSH_API_TOKEN = 'readiness-rotated-synthetic';
    },
  });
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources),
  ).rejects.toThrow('changed');
  expect(f.seen.apply).toBe(0);
  await expect(f.store.read('immutable-gcp-initial-authorization.json')).rejects.toThrow();
});

test('initial apply resume rejects replacement of its original immutable authorization', async () => {
  const f = await fixture();
  await applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources);
  const { rename, writeFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const path = join(f.store.directory, 'immutable-gcp-initial-authorization.json');
  const bytes = await Bun.file(path).arrayBuffer();
  await rename(path, `${path}.original`);
  await writeFile(path, Buffer.from(bytes), { mode: 0o400 });
  await expect(
    applyInitialGcpQualification(f.runtime as never, f.i, f.plan.record, f.plan.review.planHash, f.sources),
  ).rejects.toThrow();
  expect(f.seen.apply).toBe(1);
});
