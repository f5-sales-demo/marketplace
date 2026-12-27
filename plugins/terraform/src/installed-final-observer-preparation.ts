/** Start the factory's observer once and keep its admission independent of completion.
 * The access stage owns admission, guest rounds consume the initialized source,
 * and factory closure drains both even if a later coordinator guard refuses. */
export function createInstalledFinalObserverPreparation<Access extends { initialize(): Promise<unknown> }>() {
  let admission: Promise<Access> | undefined;
  let initialization: Promise<Access> | undefined;
  return Object.freeze({
    start(open: () => Promise<Access>) {
      if (admission) throw new Error('Original final observer preparation already claimed');
      admission = open();
      initialization = admission.then(async (access) => {
        await access.initialize();
        return access;
      });
      void initialization.catch(() => undefined);
    },
    admitted() {
      if (!admission) throw new Error('Original final observer admission unavailable');
      return admission;
    },
    initialized() {
      if (!initialization) throw new Error('Original final observer initialization unavailable');
      return initialization;
    },
    async drain() {
      await initialization?.catch(() => undefined);
    },
  });
}
