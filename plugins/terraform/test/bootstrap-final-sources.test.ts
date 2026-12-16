import { expect, test } from 'bun:test';
import { collectOriginalBootstrapFinalSources } from '../src/bootstrap-final-sources';

test('all original node sources fit one unchanged final reserve under delayed I/O', async () => {
  let now = 0;
  const deadline = 60;
  let waiting: Array<() => void> = [];
  let scheduled = false;
  const sample = () =>
    new Promise<void>((resolve) => {
      waiting.push(resolve);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(() => {
          const batch = waiting;
          waiting = [];
          scheduled = false;
          now += 30;
          for (const done of batch) done();
        });
      }
    });
  const nodes = ['original-a', 'original-b', 'original-c'];
  const outcomes = await collectOriginalBootstrapFinalSources(
    nodes.map((node) => async () => {
      if (now >= deadline) throw new Error('Original final reserve exhausted');
      await sample();
      if (now >= deadline) throw new Error('Original final reserve exhausted');
      return node;
    }),
  );
  expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
  expect(outcomes.map((outcome) => outcome.status === 'fulfilled' && outcome.value)).toEqual(nodes);
  expect(deadline).toBe(60);
  expect(now).toBeLessThan(deadline);
});

test('an original identity refusal is retained while all other original sources finish', async () => {
  const failure = new Error('Original token identity changed');
  const completed: string[] = [];
  const outcomes = await collectOriginalBootstrapFinalSources(
    ['a', 'b', 'c'].map((node) => async () => {
      if (node === 'b') throw failure;
      await Promise.resolve();
      completed.push(node);
      return node;
    }),
  );
  expect(outcomes).toHaveLength(3);
  expect(outcomes[1]).toEqual({ status: 'rejected', reason: failure });
  expect(completed.sort()).toEqual(['a', 'c']);
  expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(2);
});
