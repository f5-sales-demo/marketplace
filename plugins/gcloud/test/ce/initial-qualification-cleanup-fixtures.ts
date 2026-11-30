import { applyInitialGcpQualification } from '../../src/ce/initial-qualification-apply';
import { openInitialGcpCleanupOrigin } from '../../src/ce/initial-qualification-cleanup-origin';
import { planInitialGcpQualification } from '../../src/ce/initial-qualification-plan';
import { initialQualificationPlanFixture } from './initial-qualification-plan-fixtures';
import { observerOwnershipFixture } from './observer-ownership-fixtures';

export async function initialCleanupFixture() {
  const f = await initialQualificationPlanFixture();
  let checkpoint = 'applied',
    closed = true;
  Object.assign(f.runtime.session, {
    assertApplyReady: async () => {},
    assertApplied: async () => {},
    readApplyCheckpoint: async () => ({ schemaVersion: 1, planSha256: f.receipt.planSha256, state: checkpoint }),
  });
  const plan = await planInitialGcpQualification(f.runtime as never, f.i, f.sources);
  await applyInitialGcpQualification(f.runtime as never, f.i, plan.record, plan.review.planHash, f.sources);
  const owned = observerOwnershipFixture(f.i);
  Object.assign(owned.receipt, f.receipt);
  Object.assign(f.runtime, { api: owned.runtime.api, observePlatform: owned.runtime.observePlatform });
  Object.assign(f.runtime.session, owned.runtime.session, {
    readStateIdentity: async () => ({ sha256: 'd'.repeat(64), lineage: 'original', serial: 1 }),
  });
  const args = {
    runtime: f.runtime as never,
    intent: f.i,
    review: plan.record,
    approvedPlanHash: plan.review.planHash,
    assertIndependentClosure: async () => {
      if (!closed) throw new Error('Original reader remains live');
    },
  };
  return {
    ...f,
    plan,
    owned,
    args,
    replaceOriginalId: () => {
      const row = owned.live.get(owned.scope[0].selfLink);
      if (!row) throw new Error('Synthetic original identity required');
      row.id = '99999';
    },
    change: (mode: string) => {
      if (mode === 'unsubmitted') checkpoint = 'planned';
      if (mode === 'closure') closed = false;
      if (mode === 'interrupted') checkpoint = 'applying';
    },
    open: () => openInitialGcpCleanupOrigin(args),
  };
}
