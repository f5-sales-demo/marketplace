import { expect, test } from 'bun:test';

const start = async (input: {
  isFinishing(): boolean;
  assertBefore(): Promise<void>;
  startWindow(): Promise<unknown>;
}) => {
  const module = await import('../src/installed-provider-scheduling');
  return module.startScheduledInstalledProviderWindow(input);
};

test('a final handoff during an awaited before guard cannot start a new provider window', async () => {
  let finishing = false,
    windows = 0;
  const entered = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  const pending = start({
    isFinishing: () => finishing,
    assertBefore: async () => {
      entered.resolve();
      await release.promise;
    },
    startWindow: async () => {
      windows++;
      throw new Error('Original provider window parent already closed');
    },
  });
  try {
    await entered.promise;
    finishing = true;
    release.resolve();
    expect(await pending).toBe(false);
    expect(windows).toBe(0);
  } finally {
    release.resolve();
  }
});

test('a scheduled window still requires its before guard and starts exactly once', async () => {
  const events: string[] = [];
  expect(
    await start({
      isFinishing: () => false,
      assertBefore: async () => {
        events.push('guard');
      },
      startWindow: async () => {
        events.push('window');
      },
    }),
  ).toBe(true);
  expect(events).toEqual(['guard', 'window']);
});

test('a source integrity refusal remains the original failure and cannot start a window', async () => {
  const original = new Error('Original source inputs changed');
  let windows = 0;
  await expect(
    start({
      isFinishing: () => false,
      assertBefore: async () => {
        throw original;
      },
      startWindow: async () => {
        windows++;
      },
    }),
  ).rejects.toBe(original);
  expect(windows).toBe(0);
});
