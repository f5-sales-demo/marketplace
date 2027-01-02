import { assertOriginalApplyLifetime, type OriginalApplyCallbackContext } from './installed-apply-controller';

/** One factory owns the before VM stage. Recheck the actual callback at the
 * front of the queue so pending work cannot start after the handoff. */
export function createInstalledBeforeVmQueue() {
  let tail = Promise.resolve();
  return function runBeforeVm<T>(callback: OriginalApplyCallbackContext, operation: () => Promise<T>): Promise<T> {
    const result = tail.then(async () => {
      if (callback.phase !== 'before') throw new Error('Original before VM callback required');
      await assertOriginalApplyLifetime(callback);
      return operation();
    });
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}
