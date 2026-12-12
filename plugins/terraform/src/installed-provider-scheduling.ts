export interface InstalledProviderWindowSchedule {
  isFinishing(): boolean;
  assertBefore(): Promise<unknown>;
  startWindow(): Promise<unknown>;
}

/** Scheduling only; the supplied original source still owns every admission. */
export async function startScheduledInstalledProviderWindow(input: InstalledProviderWindowSchedule): Promise<boolean> {
  const isFinishing = input.isFinishing,
    assertBefore = input.assertBefore,
    startWindow = input.startWindow;
  if (isFinishing()) return false;
  await assertBefore();
  if (isFinishing()) return false;
  await startWindow();
  return true;
}
