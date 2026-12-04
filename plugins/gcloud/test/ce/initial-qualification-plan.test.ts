import { expect, test } from 'bun:test';
import { fingerprint } from '../../src/ce/discovery';
import { planInitialGcpQualification } from '../../src/ce/initial-qualification-plan';
import { initialQualificationPlanFixture as fixture } from './initial-qualification-plan-fixtures';

test('initial saved review binds all21 actual absences and exact creates in immutable Platform storage without apply', async () => {
  const f = await fixture();
  const plan = await planInitialGcpQualification(f.runtime as never, f.i, f.sources);
  expect(plan.review.kind).toBe('initial-gcp-terraform-ha-review');
  expect(plan.review.absences.addresses).toHaveLength(21);
  expect(plan.review.savedPlan.changes).toHaveLength(21);
  expect(plan.review.approval).toBe('required');
  expect(plan.review.executionAuthorized).toBe(false);
  expect(plan.review.publicationQualified).toBe(false);
  expect(f.seen).toEqual({ cloud: 17, platform: 3, plan: 1, apply: 0 });
  const stored = JSON.parse((await f.store.readImmutableBytes(plan.record)).toString());
  expect(stored).toEqual(plan.review);
  const { planHash, ...body } = stored;
  expect(planHash).toBe(fingerprint(body));
});
test('foreign cloud presence or unknown observation refuses before creating a saved plan', async () => {
  for (const failure of ['present', 'unavailable']) {
    const f = await fixture();
    f.runtime.api.exec = async () =>
      failure === 'present'
        ? { exitCode: 0, stdout: JSON.stringify({ id: '123', selfLink: 'https://example.test/foreign' }), stderr: '' }
        : { exitCode: 1, stdout: '', stderr: 'permission denied' };
    await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow();
    expect(f.seen.plan).toBe(0);
    expect(f.seen.apply).toBe(0);
  }
});
test('changed F5 context or stored original intent refuses before plan', async () => {
  for (const failure of ['context', 'intent', 'lock']) {
    const f = await fixture();
    if (failure === 'context') f.environment.XCSH_API_URL = 'https://other.example.test/';
    if (failure === 'intent') {
      const saved = (await f.store.read('gcp-terraform-input-identity.json')) as Record<string, unknown>;
      saved.intentFingerprint = fingerprint('wrong');
      await f.store.write('gcp-terraform-input-identity.json', saved);
    }
    if (failure === 'lock') {
      const saved = (await f.store.read('gcp-terraform-session-inputs.json')) as {
        inputs: { expectedLockSha256: string };
      };
      saved.inputs.expectedLockSha256 = fingerprint('wrong');
      await f.store.write('gcp-terraform-session-inputs.json', saved);
    }
    await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow();
    expect(f.seen.plan).toBe(0);
    expect(f.seen.apply).toBe(0);
  }
});
test('saved plans with missing, extra, replaced or wrong-engine resources cannot become a review', async () => {
  for (const failure of ['missing', 'extra', 'replace', 'engine', 'configuration', 'lock']) {
    const f = await fixture();
    if (failure === 'missing') f.receipt.changes.pop();
    if (failure === 'extra')
      f.receipt.changes.push({
        address: 'google_compute_instance.foreign',
        type: 'google_compute_instance',
        actions: ['create'],
      });
    if (failure === 'replace') f.receipt.changes[0].actions = ['delete', 'create'];
    if (failure === 'engine') f.receipt.engine = 'native' as never;
    if (failure === 'configuration') f.receipt.configurationSha256 = 'b'.repeat(64);
    if (failure === 'lock') f.receipt.providerLockSha256 = 'b'.repeat(64);
    await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow();
    expect(f.seen.apply).toBe(0);
  }
});
test('failed current prerequisite prevents planning and cannot be replaced by prior readiness', async () => {
  const f = await fixture();
  f.preflight.checks.iam = 'unavailable';
  await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow('prerequisites');
  expect(f.seen.plan).toBe(0);
  expect(f.seen.apply).toBe(0);
});

test('unknown saved-plan schema refuses current qualification review', async () => {
  const f = await fixture();
  f.receipt.schemaVersion = 2 as never;
  await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow('schema');
});
test('credential rotation during planning refuses an immutable review', async () => {
  const f = await fixture();
  f.runtime.session.plan = async () => {
    f.environment.XCSH_API_TOKEN = 'rotated-synthetic-value';
    return structuredClone(f.receipt);
  };
  await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow('changed');
  expect(f.seen.apply).toBe(0);
});
test('consumed initial or public authorization requires recovery rather than a new plan', async () => {
  for (const name of ['immutable-gcp-initial-authorization.json', 'gcp-tf-deploy-original-authorization.json']) {
    const f = await fixture();
    if (name.startsWith('immutable-'))
      await f.store.writeImmutableBytes(name, Buffer.from(JSON.stringify({ schemaVersion: 1, consumed: true })));
    else await f.store.write(name, { schemaVersion: 1, consumed: true });
    await expect(planInitialGcpQualification(f.runtime as never, f.i, f.sources)).rejects.toThrow('resume');
    expect(f.seen.plan).toBe(0);
    expect(f.seen.apply).toBe(0);
  }
});
