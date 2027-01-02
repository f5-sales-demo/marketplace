import { expect, test } from 'bun:test';

test('observer peer publication retains the proof within capture and requires the final checks', async () => {
  const child = Bun.spawn(
    [process.execPath, new URL('./fixtures/observer-peer-publication.fixture.ts', import.meta.url).pathname],
    {
      stdout: 'ignore',
      stderr: 'pipe',
    },
  );
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  expect(code, stderr).toBe(0);
});
