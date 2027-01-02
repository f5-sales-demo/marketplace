import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import { decodeEvidenceObject } from './evidence-json';
import { readOwnedInstalledInput } from './installed-runtime';
import { assertSameOriginalInput } from './original-input-monitor';

const cleanupLock = '.terraform-cleanup-executor-lock';
export const completedCleanupExecutorLock = '.terraform-completed-cleanup-executor-lock';
const sources = new WeakMap<CompletedCleanupSource, string>();

export interface CompletedCleanupSource {
  assertOriginal(): Promise<void>;
}

/** Bind the original empty state and failed lock before admitting a separate verification executor. */
export async function openCompletedCleanupSource(
  directory: string,
  terraformVersion: string,
): Promise<CompletedCleanupSource | undefined> {
  const lock = join(directory, cleanupLock);
  const marker = join(lock, 'capture-unresolved.json');
  try {
    await lstat(marker);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const state = join(directory, 'terraform.tfstate');
  const inputs = await Promise.all(
    [marker, join(lock, 'claim.json'), join(lock, 'lifetime.json'), state].map((path) =>
      readOwnedInstalledInput(path, 16 * 1024 * 1024),
    ),
  );
  const raw = decodeEvidenceObject(inputs[3].bytes);
  if (
    raw.version !== 4 ||
    raw.terraform_version !== terraformVersion ||
    typeof raw.lineage !== 'string' ||
    !raw.lineage.trim() ||
    typeof raw.serial !== 'number' ||
    !Number.isSafeInteger(raw.serial) ||
    raw.serial < 0 ||
    !Array.isArray(raw.resources) ||
    raw.resources.length !== 0
  )
    throw new Error('Original empty completed cleanup state required');
  const assertOriginal = async () => {
    await assertExecutorProcessGroupAbsent(lock);
    await Promise.all(
      inputs.map(async ({ binding }) => {
        const current = await readOwnedInstalledInput(binding.path, 16 * 1024 * 1024);
        assertSameOriginalInput(binding, current.binding);
      }),
    );
  };
  await assertOriginal();
  const source = Object.freeze({ assertOriginal });
  sources.set(source, directory);
  return source;
}

export function assertCompletedCleanupSource(source: CompletedCleanupSource, directory: string) {
  if (sources.get(source) !== directory) throw new Error('Original completed cleanup source required');
}
