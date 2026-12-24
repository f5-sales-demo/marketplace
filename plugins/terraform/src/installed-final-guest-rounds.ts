/** Let each CE prepare its independent sources while the observer qualifies.
 * Await all owned work even when the observer or an individual node refuses. */
export async function collectInstalledFinalGuestRounds<Node, Observer, Access>(input: {
  readonly nodes: readonly Node[];
  openObserver(): Promise<Observer>;
  prepare(node: Node, index: number): Promise<Access>;
  capture(node: Node, access: Access, observer: Observer, index: number): Promise<void>;
}) {
  const observer = input.openObserver();
  const captures = input.nodes.map(async (node, index) => {
    const access = await input.prepare(node, index);
    await input.capture(node, access, await observer, index);
  });
  const [observerResult, ...results] = await Promise.allSettled([observer, ...captures] as const);
  if (observerResult.status === 'rejected') throw observerResult.reason;
  return results;
}
