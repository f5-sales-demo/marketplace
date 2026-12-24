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
