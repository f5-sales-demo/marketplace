/** All independent original node reads share their caller's unchanged reserve.
 * Preserve every refusal and wait for all admitted readers before capture closes. */
export function collectOriginalBootstrapFinalSources<T>(
  collectors: ReadonlyArray<() => Promise<T>>,
): Promise<PromiseSettledResult<T>[]> {
  return Promise.allSettled(collectors.map((collect) => Promise.resolve().then(collect)));
}
