import { expect, test } from 'bun:test';
import { collectInstalledFinalGuestRounds } from '../src/installed-final-guest-rounds';

test('final CEs prepare independently and each awaits its own access and the observer', async () => {
  const observer = Promise.withResolvers<string>();
  const second = Promise.withResolvers<string>();
  const started: number[] = [];
  const captured: string[] = [];
  const operation = collectInstalledFinalGuestRounds({
    nodes: [1, 2],
    openObserver: () => observer.promise,
    async prepare(node) {
      started.push(node);
      return node === 1 ? 'first' : second.promise;
    },
    async capture(node, access, view) {
      captured.push(`${node}:${access}:${view}`);
    },
  });
  expect(started).toEqual([1, 2]);
  expect(captured).toEqual([]);
  observer.resolve('observer');
  await Bun.sleep(0);
  expect(captured).toEqual(['1:first:observer']);
  second.resolve('second');
  expect((await operation).map((x) => x.status)).toEqual(['fulfilled', 'fulfilled']);
  expect(captured).toEqual(['1:first:observer', '2:second:observer']);
});

test('an observer refusal still drains independent CE preparation', async () => {
  const source = Promise.withResolvers<string>();
  const preparing = Promise.withResolvers<string>();
  const failure = new Error('original observer refused');
  let settled = false;
  const operation = collectInstalledFinalGuestRounds({
    nodes: [1],
    openObserver: () => source.promise,
    prepare: () => preparing.promise,
    async capture() {
      throw new Error('refused observer cannot authorize a guest round');
    },
  }).finally(() => {
    settled = true;
  });
  const refused = operation.catch((error: unknown) => error);
  source.reject(failure);
  await Bun.sleep(0);
  expect(settled).toBe(false);
  preparing.resolve('finished');
  expect(await refused).toBe(failure);
});
