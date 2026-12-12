import { expect, test } from 'bun:test';
import { fingerprint } from '../../src/ce/discovery';
import {
  applyInitialGcpQualificationCleanup,
  planInitialGcpQualificationCleanup,
} from '../../src/ce/initial-qualification-cleanup';
import type { InitialGcpQualificationRuntime } from '../../src/ce/initial-qualification-plan';
import { initialCleanupFixture } from './initial-qualification-cleanup-fixtures';

async function fixture() {
  const f = await initialCleanupFixture(),
    origin = await f.open();
  let attempts = 0,
    plans = 0,
    checkpoint = 'planned',
    serial = 1;
  const state = () => ({ sha256: (serial === 1 ? 'd' : 'e').repeat(64), lineage: 'original', serial });
  const current = () =>
    Object.fromEntries(
      Object.entries(f.owned.fields).map(([a, value]) => [
        a,
        (value && f.owned.live.has(String(value.self_link))) || (a.startsWith('xcsh_') && value) ? value : null,
      ]),
    );
  const runtime = {
    ...f.runtime,
    session: {
      ...f.runtime.session,
      readStateIdentity: async () => state(),
      readPlannedResourceFields: async () => current(),
      planDestroy: async () => {
        plans++;
        const addresses = Object.keys(current()).filter((a) => current()[a]);
        return {
          ...f.receipt,
          operation: 'destroy',
          planSha256: fingerprint(`destroy-${plans}`).slice(7),
          noChanges: addresses.length === 0,
          changes: addresses.map((address) => ({ address, type: address.split('.')[0], actions: ['delete'] })),
        };
      },
      readApplyCheckpoint: async (r: { planSha256: string }) => ({
        schemaVersion: 1,
        planSha256: r.planSha256,
        state: checkpoint,
      }),
      apply: async () => {
        attempts++;
        checkpoint = 'applied';
        serial++;
        f.owned.live.clear();
        for (const a of Object.keys(f.owned.fields)) f.owned.fields[a] = null;
      },
    },
  } as unknown as InitialGcpQualificationRuntime;
  const plan = () => planInitialGcpQualificationCleanup(runtime, f.i, origin, f.policy);
  const apply = (record: Awaited<ReturnType<typeof plan>>['record'], hash: string) =>
    applyInitialGcpQualificationCleanup(runtime, f.i, origin, f.policy, record, hash);
  return {
    ...f,
    origin,
    runtime,
    planCleanup: plan,
    applyCleanup: apply,
    attempts: () => attempts,
    plans: () => plans,
    stateChanged: () => {
      serial++;
    },
    interrupted: () => {
      runtime.session.apply = async () => {
        attempts++;
        checkpoint = 'applying';
        throw new Error('Interrupted cleanup');
      };
    },
  };
}

test('initial reviewed typed cleanup proves21 absences, empty destroy, stable state and two resumes without submission', async () => {
  const f = await fixture();
  try {
    const p = await f.planCleanup();
    expect(p.review.remaining).toHaveLength(21);
    const result = await f.applyCleanup(p.record, p.review.planHash);
    expect(result.state).toBe('done');
    expect(result.absentObjects).toBe(21);
    expect(result.publicationQualified).toBe(false);
    const plans = f.plans();
    for (let n = 0; n < 2; n++) {
      const resumed = await f.applyCleanup(p.record, p.review.planHash);
      expect(resumed.executionSubmitted).toBe(false);
      expect(resumed.state).toBe('done');
    }
    expect(f.attempts()).toBe(1);
    expect(f.plans()).toBe(plans);
  } finally {
    f.origin.close();
  }
});

for (const mode of ['approval', 'state', 'replacement', 'closure', 'projection'] as const)
  test(`initial delete-only cleanup refuses changed reviewed input before submission: ${mode}`, async () => {
    const f = await fixture();
    try {
      const p = await f.planCleanup();
      if (mode === 'state') f.stateChanged();
      if (mode === 'replacement') f.replaceOriginalId();
      if (mode === 'closure') f.change('closure');
      if (mode === 'projection') f.runtime.session.readPlannedResourceFields = async () => ({ foreign: {} }) as never;
      await expect(
        f.applyCleanup(p.record, mode === 'approval' ? fingerprint('wrong') : p.review.planHash),
      ).rejects.toThrow();
      expect(f.attempts()).toBe(0);
    } finally {
      f.origin.close();
    }
  });

test('interrupted cleanup retains consumed authority; two resumes inspect without replay and a new delete-only review is required', async () => {
  const f = await fixture();
  try {
    const p = await f.planCleanup();
    f.interrupted();
    const first = await f.applyCleanup(p.record, p.review.planHash);
    expect(first.state).toBe('reconciliation-required');
    for (let n = 0; n < 2; n++) {
      const result = await f.applyCleanup(p.record, p.review.planHash);
      expect(result.executionSubmitted).toBe(false);
      expect(result.state).toBe('reconciliation-required');
    }
    expect(f.attempts()).toBe(1);
  } finally {
    f.origin.close();
  }
});

for (const phase of ['readiness', 'checkpoint'] as const)
  test(`cleanup ${phase} input race cannot consume authority or submit`, async () => {
    const f = await fixture();
    try {
      const p = await f.planCleanup();
      if (phase === 'readiness') {
        f.runtime.session.assertApplyReady = async () => {
          f.stateChanged();
        };
      } else {
        const read = f.runtime.session.readApplyCheckpoint?.bind(f.runtime.session);
        if (!read) throw new Error('Original cleanup fixture checkpoint required');
        f.runtime.session.readApplyCheckpoint = async (receipt) => {
          const checkpoint = await read(receipt);
          f.stateChanged();
          return checkpoint;
        };
      }
      await expect(f.applyCleanup(p.record, p.review.planHash)).rejects.toThrow();
      expect(f.attempts()).toBe(0);
      await expect(
        f.store.read(`immutable-gcp-initial-cleanup-authorization-${p.review.planHash.slice(7)}.json`),
      ).rejects.toThrow();
    } finally {
      f.origin.close();
    }
  });

test('cleanup verifies the reviewed projection on each side of readiness and checkpoint reads', async () => {
  const f = await fixture();
  try {
    const p = await f.planCleanup();
    const session = f.runtime.session;
    const readFields = session.readPlannedResourceFields.bind(session);
    const readCheckpoint = session.readApplyCheckpoint?.bind(session);
    const apply = session.apply.bind(session);
    if (!readCheckpoint) throw new Error('Original cleanup fixture checkpoint required');
    const events: string[] = [];
    session.readPlannedResourceFields = async (...args) => {
      events.push('projection');
      return readFields(...args);
    };
    session.assertApplyReady = async () => {
      events.push('ready');
    };
    session.readApplyCheckpoint = async (...args) => {
      events.push('checkpoint');
      return readCheckpoint(...args);
    };
    session.apply = async (...args) => {
      events.push('apply');
      return apply(...args);
    };
    expect((await f.applyCleanup(p.record, p.review.planHash)).state).toBe('done');
    expect(events.slice(0, events.indexOf('apply') + 1)).toEqual([
      'projection',
      'ready',
      'checkpoint',
      'projection',
      'apply',
    ]);
  } finally {
    f.origin.close();
  }
});

test('cleanup refuses an already consumed runner checkpoint before recording new authority', async () => {
  const f = await fixture();
  try {
    const p = await f.planCleanup();
    f.runtime.session.readApplyCheckpoint = async (r) => ({
      schemaVersion: 1,
      planSha256: r.planSha256,
      state: 'applying',
    });
    await expect(f.applyCleanup(p.record, p.review.planHash)).rejects.toThrow();
    expect(f.attempts()).toBe(0);
  } finally {
    f.origin.close();
  }
});

test('partial VM deletion retains its original disk for a separately reviewed cleanup', async () => {
  const f = await fixture();
  try {
    f.owned.live.delete(f.owned.scope[0].selfLink);
    const p = await f.planCleanup();
    expect(p.review.remaining).toHaveLength(20);
    expect(p.review.remaining.some((a) => a.startsWith('google_compute_disk.'))).toBe(true);
    const result = await f.applyCleanup(p.record, p.review.planHash);
    expect(result.absentObjects).toBe(21);
    expect(f.attempts()).toBe(1);
  } finally {
    f.origin.close();
  }
});

test('stale cleanup review refuses before new authority or execution', async () => {
  const f = await fixture();
  try {
    const p = await f.planCleanup();
    const { planHash: _, ...body } = p.review;
    body.createdAt = new Date(Date.now() - 600000).toISOString();
    const review = { ...body, planHash: fingerprint(body) };
    const record = await f.store.writeImmutableBytes(
      'immutable-stale-initial-cleanup.json',
      Buffer.from(JSON.stringify(review)),
    );
    await expect(f.applyCleanup(record, review.planHash)).rejects.toThrow('stale');
    expect(f.attempts()).toBe(0);
  } finally {
    f.origin.close();
  }
});
