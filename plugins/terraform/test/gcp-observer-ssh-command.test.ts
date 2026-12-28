import { test } from 'bun:test';

test('observer SSH proof shares only pending work and refuses publication after retirement', async () => {
  const child = Bun.spawn(
    [process.execPath, new URL('./fixtures/observer-ssh-command.fixture.ts', import.meta.url).pathname],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (code !== 0) throw new Error(stdout + stderr);
});
