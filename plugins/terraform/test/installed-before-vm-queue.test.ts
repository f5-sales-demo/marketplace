import { expect, test } from 'bun:test';
import { isOriginalApplyLifetimeEndCause, type OriginalApplyCallbackContext } from '../src/installed-apply-controller';
import { createInstalledBeforeVmQueue } from '../src/installed-before-vm-queue';
import { withApplyInventory } from './fixtures/original-apply-inventory.fixture';

test('before VM insert admission waits for observation without overlapping the single owner', async () => {
  await withApplyInventory(async ({ before }) => {
    const run = createInstalledBeforeVmQueue();
    const observationStarted = Promise.withResolvers<void>();
    const finishObservation = Promise.withResolvers<void>();
    const order: string[] = [];
    const observe = run(before, async () => {
      order.push('observation-started');
      observationStarted.resolve();
      await finishObservation.promise;
      order.push('observation-finished');
    });
    await observationStarted.promise;
    const admit = run(before, async () => {
      order.push('insert-admitted');
      return 'original insert';
    });
    try {
      await Promise.resolve();
      expect(order).toEqual(['observation-started']);
    } finally {
      finishObservation.resolve();
    }
    await observe;
    expect(await admit).toBe('original insert');
    expect(order).toEqual(['observation-started', 'observation-finished', 'insert-admitted']);
  });
}, 60000);

test('before VM work queued at native closure retains the original callback refusal', async () => {
  let before: OriginalApplyCallbackContext | undefined;
  let waiting: Promise<unknown> | undefined;
  let queuedStarted = false;
  const finishObservation = Promise.withResolvers<void>();
  await withApplyInventory(
    async (input) => {
      before = input.before;
      const run = createInstalledBeforeVmQueue();
      const observationStarted = Promise.withResolvers<void>();
      void run(before, async () => {
        observationStarted.resolve();
        await finishObservation.promise;
      });
      await observationStarted.promise;
      waiting = run(before, async () => {
        queuedStarted = true;
      }).then(
        () => undefined,
        (error: unknown) => error,
      );
    },
    true,
    async () => {
      finishObservation.resolve();
      if (!before || !waiting) throw new Error('Original test callback and pending work required');
      expect(isOriginalApplyLifetimeEndCause(await waiting, before)).toBe(true);
      expect(queuedStarted).toBe(false);
    },
  );
}, 60000);
