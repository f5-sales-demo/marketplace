/** Settle both operations before a dependent command can start or its owner can close sources. */
export async function prepareOriginalInputs<First, Second>(
  prepareFirst: () => Promise<First>,
  prepareSecond: () => Promise<Second>,
  failureMessage: string,
): Promise<readonly [First, Second]> {
  const [first, second] = await Promise.allSettled([prepareFirst(), prepareSecond()]);
  if (first.status === 'rejected' && second.status === 'rejected')
    throw new AggregateError([first.reason, second.reason], failureMessage);
  if (first.status === 'rejected') throw first.reason;
  if (second.status === 'rejected') throw second.reason;
  return [first.value, second.value];
}

/** An issuer may share a pending check of its own exact source. A subsequent
 * check starts fresh after either settlement. Never share across references. */
export function sharePendingOriginalRead<Value>(read: () => Promise<Value>): () => Promise<Value> {
  let pending: Promise<Value> | undefined;
  return () =>
    (pending ??= read().finally(() => {
      pending = undefined;
    }));
}
