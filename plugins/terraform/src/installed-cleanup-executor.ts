import { isAbsolute, resolve } from 'node:path';
import { assertRecoveredClosedGcpCreateSource, type ClosedGcpCreateRecovery } from './closed-gcp-create-recovery';
import type { Executor } from './runner';
import { type SignalFreeExecutionPolicy, signalFreeGcpCleanupExecutor } from './signal-free-executor';

interface InstalledCleanupExecutorOptions {
  readonly directory: string;
  readonly originalCreate: ClosedGcpCreateRecovery;
  readonly python: SignalFreeExecutionPolicy['python'];
  readonly terraform: SignalFreeExecutionPolicy['executable'];
  readonly originalStartMs: number;
  readonly originalDeadlineMs: number;
  assertInputs(): Promise<void>;
  assertInputIdentity?(): Promise<void>;
  assertFinalInputs?(): Promise<void>;
  readonly beforeRelease?: SignalFreeExecutionPolicy['beforeRelease'];
  readonly finalCapture: SignalFreeExecutionPolicy['finalCapture'];
}
/** The installed cleanup transport preserves the original workspace/output
 * identity and uses a separate physical lock. The shared runner owns reviewed
 * delete-only authorization; this source capability grants no cloud ownership. */
export function createInstalledCleanupExecutor(options: InstalledCleanupExecutorOptions): Executor {
  const directory = options.directory;
  if (
    !isAbsolute(directory) ||
    resolve(directory) !== directory ||
    typeof options.assertInputs !== 'function' ||
    (options.assertInputIdentity !== undefined && typeof options.assertInputIdentity !== 'function') ||
    (options.assertFinalInputs !== undefined && typeof options.assertFinalInputs !== 'function')
  )
    throw new Error('Original cleanup workspace and source input guards required');
  assertRecoveredClosedGcpCreateSource(options.originalCreate, directory);
  const assertInputs = options.assertInputs.bind(options);
  const assertIdentity = options.assertInputIdentity?.bind(options);
  const assertFinal = options.assertFinalInputs?.bind(options) ?? assertInputs;
  const executionPolicy: SignalFreeExecutionPolicy = {
    python: options.python,
    executable: options.terraform,
    originalStartMs: options.originalStartMs,
    originalDeadlineMs: options.originalDeadlineMs,
    assertOriginal: assertInputs,
    ...(assertIdentity ? { assertOriginalIdentity: assertIdentity, assertFinalInputs: assertFinal } : {}),
    ...(options.beforeRelease ? { beforeRelease: options.beforeRelease } : {}),
    finalCapture: options.finalCapture,
  };
  const applyExecute = signalFreeGcpCleanupExecutor(executionPolicy, options.originalCreate);
  const readExecute = signalFreeGcpCleanupExecutor({ ...executionPolicy, timeoutMs: 60000 }, options.originalCreate);
  let active = false,
    retired = false;
  return async (invocation) => {
    if (active || retired) throw new Error('Original cleanup executor remains active or retired');
    if (
      invocation.cwd !== directory ||
      !['version', 'init', 'validate', 'plan', 'show', 'output', 'apply'].includes(invocation.args[0]) ||
      invocation.args.some((arg) => arg.startsWith('-chdir') || arg.startsWith('-state=') || arg === '-auto-approve') ||
      (invocation.args[0] === 'plan' && !invocation.args.includes('-destroy')) ||
      (invocation.args[0] === 'apply' && invocation.args.at(-1) !== 'saved.tfplan')
    )
      throw new Error('Cleanup invocation escaped its original delete-only runner workspace');
    invocation.signal?.throwIfAborted();
    active = true;
    try {
      await assertIdentity?.();
      await options.originalCreate.assertIndependentClosure();
      const result = await (invocation.args[0] === 'apply' ? applyExecute : readExecute)(invocation);
      await assertFinal();
      if (result.code !== 0) await assertIdentity?.();
      await options.originalCreate.assertIndependentClosure();
      return result;
    } catch (error) {
      retired = true;
      throw error;
    } finally {
      active = false;
    }
  };
}
