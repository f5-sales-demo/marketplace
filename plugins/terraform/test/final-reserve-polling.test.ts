import { expect, test } from 'bun:test';
import { runIsolatedClockFixture } from './isolated-clock-fixture';

test('final reserve polling preserves full admission, closing byte checks and actual file refusals within the fixed window', async () => {
  const result = await runIsolatedClockFixture('final-reserve-polling.fixture.ts');
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toContain('5 pass');
  expect(result.stderr).toContain('0 fail');
}, 60000);
