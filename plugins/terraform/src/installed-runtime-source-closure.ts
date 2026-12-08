import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import { assertRecoveredClosedGcpCreateSource, type ClosedGcpCreateRecovery } from './closed-gcp-create-recovery';
import {
  assertCompletedCleanupSource,
  type CompletedCleanupSource,
  completedCleanupExecutorLock,
} from './completed-cleanup-executor';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import { type AbsentGcpCreateSource, assertAbsentGcpCreateSource } from './unreleased-gcp-create';

export interface OriginalInstalledRuntimeGroup {
  readonly directory: string;
  readonly inputs: Readonly<Record<string, OriginalInputBinding>>;
}

/** Physical parent closure permits inspection of owned nested sources. Capture
 * failure remains a refusal and never retires credentials or clears a lock. */
export async function closeInstalledOriginalRuntimeSources(input: {
  readonly active: number;
  readonly executionDirectory: string;
  readonly groups: readonly OriginalInstalledRuntimeGroup[];
  readonly originalCreate?: ClosedGcpCreateRecovery;
  readonly absenceSource?: AbsentGcpCreateSource;
  readonly completedCleanup?: CompletedCleanupSource;
  readonly closeCapture: () => Promise<void>;
  readonly retainCaptureSources?: () => Promise<void>;
  readonly retire: () => void;
}) {
  if (!Number.isSafeInteger(input.active) || input.active !== 0)
    throw new Error('Original installed executor remains in flight');
  const originalCreate = input.originalCreate;
  const absenceSource = input.absenceSource;
  if (absenceSource) {
    if (!originalCreate) throw new Error('Original reader recovery required for absence verification closure');
    assertAbsentGcpCreateSource(
      absenceSource,
      absenceSource.owner,
      absenceSource.deployment,
      absenceSource.createReceipt,
    );
    if (absenceSource.originalInputs['deployment.json'].path !== join(input.executionDirectory, 'deployment.json'))
      throw new Error('Original absence verification closure directory differs');
  }
  if (originalCreate) {
    assertRecoveredClosedGcpCreateSource(originalCreate, input.executionDirectory);
    await originalCreate.assertIndependentClosure();
  }
  const completedCleanup = input.completedCleanup;
  if (completedCleanup) {
    if (!originalCreate || absenceSource) throw new Error('Original cleanup executor recovery source required');
    assertCompletedCleanupSource(completedCleanup, input.executionDirectory);
    await completedCleanup.assertOriginal();
  }
  const lockName = completedCleanup
    ? completedCleanupExecutorLock
    : absenceSource
      ? '.terraform-absence-verification-executor-lock'
      : originalCreate
        ? '.terraform-cleanup-executor-lock'
        : '.terraform-executor-lock';
  const monitors: Awaited<ReturnType<typeof monitorOriginalInputs>>[] = [];
  try {
    for (const group of input.groups) {
      if (
        Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
        group.inputs.claim.path !== join(group.directory, 'claim.json') ||
        group.inputs.lifetime.path !== join(group.directory, 'lifetime.json')
      )
        throw new Error('Original installed runtime group bindings required');
      const monitor = await monitorOriginalInputs(group.inputs);
      monitors.push(monitor);
      await monitor.assertOriginal();
      await assertExecutorProcessGroupAbsent(group.directory);
      await monitor.assertOriginal();
    }
    const failures: unknown[] = [];
    try {
      await input.closeCapture();
    } catch (error) {
      failures.push(error);
    }
    // Retain independent reader bindings even when capture acceptance failed.
    try {
      await input.retainCaptureSources?.();
    } catch (error) {
      failures.push(error);
    }
    try {
      await lstat(join(input.executionDirectory, lockName, 'capture-unresolved.json'));
      failures.push(new Error('Original installed capture remains unresolved'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failures.push(error);
    }
    for (const monitor of monitors) {
      try {
        await monitor.assertOriginal();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length)
      throw new AggregateError(failures, 'Original installed source closure and capture remain unresolved');
    await originalCreate?.assertIndependentClosure();
    await completedCleanup?.assertOriginal();
    input.retire();
  } finally {
    for (const monitor of monitors) monitor.close();
  }
}
