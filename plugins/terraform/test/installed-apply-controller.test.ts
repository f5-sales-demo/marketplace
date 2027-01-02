import { expect, test } from 'bun:test';
import {
  assertOriginalApplyCallback,
  createInstalledApplyController,
  type OriginalApplyCallbackContext,
  originalAccessClosureDeadline,
} from '../src/installed-apply-controller';
import { createInstalledCaptureContext } from '../src/installed-capture-context';
import type { InstalledGcpCapture } from '../src/installed-runtime';
import { admitFinalReaderReserve, assertFinalReaderReserve as reserveCheck } from '../src/reader-final-reserve';
import type { ExecutionCaptureAdmission, FinalExecutionCapture } from '../src/signal-free-executor';

let fixturePid = 1234;
function fixture(start = 1000, failPrepare = false) {
  let now = start,
    inputFailure: unknown,
    prepareCalls = 0,
    starts = 0,
    finals = 0,
    closes = 0;
  const events: Record<string, unknown>[] = [];
  const pid = ++fixturePid;
  const identity = { pid, group: pid, start: '100', boot: '11111111-2222-3333-4444-555555555555' };
  const file = { dev: '1', ino: '2', uid: '1000', nlink: '1', mode: '33024', size: '64', mtimeNs: '1', ctimeNs: '1' };
  const parent = { dev: '1', ino: '3', uid: '1000', mode: '16832' };
  const context = createInstalledCaptureContext({
    owner: {
      provider: 'gcp',
      engine: 'terraform',
      account: 'example-project',
      region: 'us-central1',
      deploymentId: 'original',
    },
    executionDirectory: '/example/original',
    budget: { start, deadline: start + 7200000 },
    environment: {
      GOOGLE_APPLICATION_CREDENTIALS: '/example/adc',
      XCSH_API_URL: 'https://tenant.example.test',
      XCSH_API_TOKEN: 'synthetic-private-context',
    },
    authentication: { accountSha256: 'c'.repeat(64), audienceSha256: 'd'.repeat(64), snapshotSha256: 'a'.repeat(64) },
    inputs: {
      adc: { path: '/example/adc', sha256: 'a'.repeat(64), expectedIdentity: file, expectedParentIdentity: parent },
      platform: {
        path: '/example/platform',
        sha256: 'b'.repeat(64),
        expectedIdentity: { ...file, ino: '4' },
        expectedParentIdentity: parent,
      },
    },
    assertInputs: async () => {
      if (inputFailure) throw inputFailure;
    },
    assertWithinDeadline: async () => {
      if (now >= start + 7200000) throw new Error('original deadline');
    },
    readProviderInputs: async () => ({}),
  });
  let before: OriginalApplyCallbackContext | undefined, after: OriginalApplyCallbackContext | undefined;
  const worker: InstalledGcpCapture = {
    prepare: async (original) => {
      expect(original).toBe(context);
      prepareCalls++;
      if (failPrepare) throw new Error('preflight failed');
      now += 20000;
    },
    start: async (_admission, callback) => {
      starts++;
      before = callback;
    },
    assertOriginal: async () => {},
    finalCapture: async (_capture, _reserve, callback) => {
      finals++;
      after = callback;
    },
    closeAfterExecutorExit: async () => {
      closes++;
    },
  };
  const control = createInstalledApplyController(context, worker, {
    clock: () => now,
    persist: async (event) => {
      events.push(event);
    },
  });
  const admission = (): ExecutionCaptureAdmission => ({
    directory: '/example/original',
    args: ['apply'],
    identity,
    stdoutPath: '/example/stdout',
    stderrPath: '/example/stderr',
    originalStartMs: start,
    originalDeadlineMs: start + 7200000,
    startupDeadlineMs: now + 15000,
    output: {} as ExecutionCaptureAdmission['output'],
  });
  const final = (value: ExecutionCaptureAdmission): FinalExecutionCapture => ({
    identity: value.identity,
    pid: value.identity.pid,
    invocationStartedMs: start,
    finalStartedMs: now,
    finalDeadlineMs: now + 300000,
    finishedMs: now,
    originalDeadlineMs: start + 7200000,
    stdoutPath: value.stdoutPath,
    stderrPath: value.stderrPath,
    submitted: true,
    actualExitCode: 0,
    originalGroupClosed: true,
    signalsSent: false,
  });
  return {
    control,
    worker,
    context,
    identity,
    admission,
    final,
    events,
    setNow: (value: number) => {
      now = value;
    },
    now: () => now,
    counts: () => ({ prepareCalls, starts, finals, closes }),
    callbacks: () => ({ before, after }),
    failInputs: (error: unknown) => {
      inputFailure = error;
    },
  };
}

test('preflight completes outside the startup gate and dynamic callback retains original context, identity and budget', async () => {
  const run = fixture();
  await Promise.all([run.control.prepare?.(run.context), run.control.prepare?.(run.context)]);
  expect(run.counts().prepareCalls).toBe(1);
  expect(run.now()).toBe(21000);
  const admission = run.admission();
  await run.control.start(admission);
  const callback = run.callbacks().before;
  if (!callback) throw new Error('Original callback required');
  expect(callback.original).toBe(run.context);
  expect(callback.execution.identity).toEqual(run.identity);
  expect(callback.original.budget.start).toBe(1000);
  await assertOriginalApplyCallback(callback);
  await expect(assertOriginalApplyCallback({ ...callback })).rejects.toThrow('Original');
  expect(JSON.stringify(run.events)).not.toContain('synthetic-private-context');
  await expect(run.control.start(admission)).rejects.toThrow('already');
});
test('unprepared or wrong-budget execution refuses before worker start', async () => {
  const run = fixture();
  await expect(run.control.start(run.admission())).rejects.toThrow('prepared');
  await run.control.prepare?.(run.context);
  await expect(run.control.start({ ...run.admission(), originalStartMs: 1001 })).rejects.toThrow('budget');
  expect(run.counts().starts).toBe(0);
});
test('failed preparation is retained and cannot silently retry', async () => {
  const run = fixture(1000, true);
  await expect(run.control.prepare?.(run.context)).rejects.toThrow('preflight failed');
  await expect(run.control.prepare?.(run.context)).rejects.toThrow('preflight failed');
  expect(run.counts().prepareCalls).toBe(1);
  expect(run.events.some((e) => e.phase === 'prepare-failed')).toBe(true);
});
test('final callback uses original five-minute reserve after operation expiry without renewing it', async () => {
  const real = 7201001;
  const start = real - 7200001;
  const run = fixture(start);
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  run.setNow(real);
  const finished = run.final(admission);
  const reserve = admitFinalReaderReserve(
    {
      identity: run.identity,
      originalStartMs: start,
      originalDeadlineMs: start + 7200000,
      finalStartedMs: real,
      finalDeadlineMs: real + 300000,
      assertOriginal: async () => {},
    },
    { clock: run.now },
  );
  await run.control.finalCapture(finished, reserve);
  const callback = run.callbacks().after;
  if (!callback) throw new Error('Original final callback required');
  await assertOriginalApplyCallback(callback);
  expect(callback.original).toBe(run.context);
  expect(callback.reserve).toBe(reserve);
  expect(callback.original.budget.deadline).toBe(start + 7200000);
  expect(await originalAccessClosureDeadline(callback, callback)).toBe(real + 300000);
  run.setNow(real + 300001);
  await expect(originalAccessClosureDeadline(callback, callback)).rejects.toThrow('acknowledged group closure');
  await expect(originalAccessClosureDeadline(callback, { ...callback })).rejects.toThrow('closure callback differs');
  const unissued = Object.create(callback) as OriginalApplyCallbackContext;
  await expect(originalAccessClosureDeadline(callback, unissued)).rejects.toThrow('required for group closure proof');
  await expect(assertOriginalApplyCallback(callback)).rejects.toThrow('reserve is exhausted');
  await expect(run.control.finalCapture(finished, reserve)).rejects.toThrow('already');
  await run.control.closeAfterExecutorExit();
  expect(run.counts().closes).toBe(1);
});
test('wrong final identity and unresolved group cannot redirect or dispose original capture', async () => {
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  await expect(
    run.control.finalCapture({ ...run.final(admission), identity: { ...run.identity, start: '101' } }),
  ).rejects.toThrow('identity');
  await expect(run.control.closeAfterExecutorExit()).rejects.toThrow('closure');
  expect(run.counts().closes).toBe(0);
});

test('late startup completion cannot publish a successful before callback', async () => {
  const run = fixture();
  run.worker.start = async () => {
    run.setNow(50000);
  };
  const events: Record<string, unknown>[] = [];
  const control = createInstalledApplyController(run.context, run.worker, {
    clock: run.now,
    persist: async (e) => {
      events.push(e);
    },
  });
  await control.prepare?.(run.context);
  const admission = run.admission();
  await expect(control.start(admission)).rejects.toThrow('startup deadline');
  expect(events.some((e) => e.phase === 'before-complete')).toBe(false);
});
test('preparation failure and failed evidence retention both survive', async () => {
  const run = fixture(1000, true);
  const control = createInstalledApplyController(run.context, run.worker, {
    clock: run.now,
    persist: async (e) => {
      if (e.phase === 'prepare-failed') throw new Error('retention failed');
    },
  });
  try {
    await control.prepare?.(run.context);
    throw new Error('failure expected');
  } catch (error) {
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map((e) => (e as Error).message)).toEqual([
      'preflight failed',
      'retention failed',
    ]);
  }
});

test('final capture still runs when its original journal write fails', async () => {
  const real = 7201001,
    start = real - 7200001,
    run = fixture(start);
  const control = createInstalledApplyController(run.context, run.worker, {
    clock: run.now,
    persist: async (e) => {
      if (e.phase === 'final-start') throw new Error('final retention failed');
    },
  });
  await control.prepare?.(run.context);
  const admission = run.admission();
  await control.start(admission);
  run.setNow(real);
  const finished = run.final(admission);
  const reserve = admitFinalReaderReserve(
    {
      identity: run.identity,
      originalStartMs: start,
      originalDeadlineMs: start + 7200000,
      finalStartedMs: real,
      finalDeadlineMs: real + 300000,
      assertOriginal: async () => {},
    },
    { clock: run.now },
  );
  await expect(control.finalCapture(finished, reserve)).rejects.toThrow('final retention failed');
  expect(run.counts().finals).toBe(1);
});

test('foreign execution workspace refuses before capture worker receives admission', async () => {
  const run = fixture();
  await run.control.prepare?.(run.context);
  await expect(run.control.start({ ...run.admission(), directory: '/example/foreign' })).rejects.toThrow('workspace');
  expect(run.counts().starts).toBe(0);
});

test('capture worker receives the immutable admitted execution snapshot', async () => {
  const run = fixture();
  let received: ExecutionCaptureAdmission | undefined;
  run.worker.start = async (admission) => {
    received = admission;
  };
  const control = createInstalledApplyController(run.context, run.worker, { clock: run.now, persist: async () => {} });
  await control.prepare?.(run.context);
  const admission = run.admission();
  await control.start(admission);
  expect(received).not.toBe(admission);
  expect(Object.isFrozen(received)).toBe(true);
  expect(Object.isFrozen(received?.identity)).toBe(true);
  expect(Object.isFrozen(received?.args)).toBe(true);
});

test('missing final reserve refuses before worker or final lifecycle is claimed', async () => {
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  await expect(run.control.finalCapture(run.final(admission))).rejects.toThrow('reserve required');
  expect(run.counts().finals).toBe(0);
  expect(run.events.some((event) => event.phase === 'final-start')).toBe(false);
});

test('failed final authorization retains failures without invoking guest work', async () => {
  const real = 7201001,
    start = real - 7200001,
    run = fixture(start);
  let original = true;
  const control = createInstalledApplyController(run.context, run.worker, {
    clock: run.now,
    persist: async (event) => {
      run.events.push(event);
      if (event.phase === 'final-start') throw new Error('journal unavailable');
    },
  });
  await control.prepare?.(run.context);
  const admission = run.admission();
  await control.start(admission);
  run.setNow(real);
  const reserve = admitFinalReaderReserve(
    {
      identity: run.identity,
      originalStartMs: start,
      originalDeadlineMs: start + 7200000,
      finalStartedMs: real,
      finalDeadlineMs: real + 300000,
      assertOriginal: async () => {
        if (!original) throw new Error('reserve ownership changed');
      },
    },
    { clock: run.now },
  );
  original = false;
  try {
    await control.finalCapture(run.final(admission), reserve);
    throw new Error('failure expected');
  } catch (error) {
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors.map((value) => (value as Error).message)).toContain('journal unavailable');
    expect((error as AggregateError).errors.map((value) => (value as Error).message)).toContain(
      'reserve ownership changed',
    );
  }
  expect(run.counts().finals).toBe(0);
  expect(run.events.some((event) => event.phase === 'final-failed')).toBe(true);
});

test('offline final reserve captures its clock without accepting a copied reserve or renewed deadline', async () => {
  let now = 7201001;
  const options = { clock: () => now };
  const value = {
    identity: { pid: 100009, group: 100009, start: '909', boot: '11111111-2222-3333-4444-555555555555' },
    originalStartMs: 1000,
    originalDeadlineMs: 7201000,
    finalStartedMs: now,
    finalDeadlineMs: now + 300000,
    assertOriginal: async () => {},
  };
  const reserve = admitFinalReaderReserve(value, options);
  options.clock = () => 0;
  await reserveCheck(reserve);
  await expect(reserveCheck({ ...reserve })).rejects.toThrow('admitted original');
  expect(() =>
    admitFinalReaderReserve({ ...value, finalDeadlineMs: value.finalDeadlineMs + 1 }, { clock: () => now }),
  ).toThrow('fixed');
  now = value.finalDeadlineMs;
  await expect(reserveCheck(reserve)).rejects.toThrow('exhausted');
});

test('original operation lifetime remains valid after startup while release and expiry gates stay fixed', async () => {
  const { assertOriginalApplyLifetime } = await import('../src/installed-apply-controller');
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  const callback = run.callbacks().before;
  if (!callback) throw new Error('Original callback required');
  run.setNow(admission.startupDeadlineMs);
  await expect(assertOriginalApplyCallback(callback)).rejects.toThrow('startup deadline');
  await assertOriginalApplyLifetime(callback);
  await expect(assertOriginalApplyLifetime({ ...callback })).rejects.toThrow('Original');
  run.setNow(run.context.budget.deadline);
  await expect(assertOriginalApplyLifetime(callback)).rejects.toThrow('budget exhausted');
});

test('operation lifetime retires at final capture and cannot be obtained from an after callback', async () => {
  const { assertOriginalApplyLifetime } = await import('../src/installed-apply-controller');
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  const before = run.callbacks().before;
  if (!before) throw new Error('Original callback required');
  run.setNow(admission.startupDeadlineMs + 1);
  await assertOriginalApplyLifetime(before);
  const finished = run.final(admission);
  const reserve = admitFinalReaderReserve(
    {
      identity: run.identity,
      originalStartMs: run.context.budget.start,
      originalDeadlineMs: run.context.budget.deadline,
      finalStartedMs: finished.finalStartedMs,
      finalDeadlineMs: finished.finalDeadlineMs,
      assertOriginal: async () => {},
    },
    { clock: run.now },
  );
  await run.control.finalCapture(finished, reserve);
  await expect(assertOriginalApplyLifetime(before)).rejects.toThrow('retired');
  const after = run.callbacks().after;
  if (!after) throw new Error('Original final callback required');
  await expect(assertOriginalApplyLifetime(after)).rejects.toThrow('Original');
  await run.control.closeAfterExecutorExit();
  await expect(assertOriginalApplyLifetime(before)).rejects.toThrow('retired');
});

test('concurrent original startup calls cannot issue two admitted callbacks', async () => {
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  const outcomes = await Promise.allSettled([run.control.start(admission), run.control.start(admission)]);
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.filter((result) => result.status === 'rejected')).toHaveLength(1);
  expect(run.counts().starts).toBe(1);
});

test('only exact input-verified original lifetime endings permit transfer bookkeeping', async () => {
  const { assertOriginalApplyLifetime, isOriginalApplyLifetimeEnd } = await import('../src/installed-apply-controller');
  const run = fixture();
  await run.control.prepare?.(run.context);
  const admission = run.admission();
  await run.control.start(admission);
  const before = run.callbacks().before;
  if (!before) throw new Error('Original callback required');
  run.setNow(run.context.budget.deadline);
  let expiry: unknown;
  try {
    await assertOriginalApplyLifetime(before);
  } catch (error) {
    expiry = error;
  }
  expect(isOriginalApplyLifetimeEnd(expiry, before)).toBe(true);
  expect(isOriginalApplyLifetimeEnd(expiry, { ...before })).toBe(false);
  expect(
    isOriginalApplyLifetimeEnd(Object.assign(new Error('expired'), { name: (expiry as Error).name }), before),
  ).toBe(false);
  const changed = new Error('Original executable replaced');
  run.failInputs(changed);
  await expect(assertOriginalApplyLifetime(before)).rejects.toThrow('replaced');
  expect(isOriginalApplyLifetimeEnd(changed, before)).toBe(false);
  run.failInputs(undefined);
  run.setNow(admission.startupDeadlineMs + 1);
  const finished = run.final(admission);
  const reserve = admitFinalReaderReserve(
    {
      identity: run.identity,
      originalStartMs: run.context.budget.start,
      originalDeadlineMs: run.context.budget.deadline,
      finalStartedMs: finished.finalStartedMs,
      finalDeadlineMs: finished.finalDeadlineMs,
      assertOriginal: async () => {},
    },
    { clock: run.now },
  );
  await run.control.finalCapture(finished, reserve);
  run.failInputs(changed);
  await expect(assertOriginalApplyLifetime(before)).rejects.toThrow('replaced');
  expect(isOriginalApplyLifetimeEnd(changed, before)).toBe(false);
  run.failInputs(undefined);
  let retirement: unknown;
  try {
    await assertOriginalApplyLifetime(before);
  } catch (error) {
    retirement = error;
  }
  expect(isOriginalApplyLifetimeEnd(retirement, before)).toBe(true);
  const after = run.callbacks().after;
  if (!after) throw new Error('Original final callback required');
  expect(isOriginalApplyLifetimeEnd(retirement, after)).toBe(false);
  await run.control.closeAfterExecutorExit();
  let closure: unknown;
  try {
    await assertOriginalApplyLifetime(before);
  } catch (error) {
    closure = error;
  }
  expect(isOriginalApplyLifetimeEnd(closure, before)).toBe(false);
});

test('custom capture without durable source inputs retains its unavailable capability', () => {
  const run = fixture();
  expect(run.control.readClosedReaderGroupInputs).toBeUndefined();
});

test('failed submitted capture can seal its original reader source after the reserve ends', async () => {
  const run = fixture();
  let retained = 0;
  const worker: InstalledGcpCapture = {
    ...run.worker,
    finalCapture: async () => {
      throw new Error('Fixture capture failed while the parent was live');
    },
    retainFailedReaderGroupInputs: async () => {
      retained++;
      return true;
    },
  };
  const control = createInstalledApplyController(run.context, worker, {
    clock: run.now,
    persist: async () => {},
  });
  expect(await control.retainFailedReaderGroupInputs?.()).toBe(false);
  await control.prepare?.(run.context);
  const admission = run.admission();
  await control.start(admission);
  const finished = { ...run.final(admission), originalGroupClosed: false, actualExitCode: null };
  const reserve = admitFinalReaderReserve(
    {
      identity: admission.identity,
      originalStartMs: admission.originalStartMs,
      originalDeadlineMs: admission.originalDeadlineMs,
      finalStartedMs: finished.finalStartedMs,
      finalDeadlineMs: finished.finalDeadlineMs,
      assertOriginal: run.context.assertInputs,
    },
    { clock: run.now },
  );
  await expect(control.finalCapture(finished, reserve)).rejects.toThrow('Fixture capture failed');
  run.setNow(finished.finalDeadlineMs + 1);
  expect(await control.retainFailedReaderGroupInputs?.()).toBe(true);
  expect(retained).toBe(1);
  await expect(control.closeAfterExecutorExit()).rejects.toThrow('Original apply executor closure required');
  await expect(control.finalCapture(finished, reserve)).rejects.toThrow('already claimed');
});
