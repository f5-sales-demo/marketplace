/** Element at `index`, with a failure that names the missing position. */
export function at<T>(items: readonly T[], index: number): T {
  const value = items[index];
  if (value === undefined) throw new Error(`expected item ${index}, found ${items.length}`);
  return value;
}
