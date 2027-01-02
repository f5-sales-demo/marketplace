import { join } from 'node:path';
import type { InstalledCaptureContext } from './installed-capture-context';
import { readOwnedInstalledInput } from './installed-runtime';
import { assertSameOriginalInput, type OriginalInputBinding } from './original-input-monitor';
import {
  assertOriginalTerraformPlanProjection,
  type OriginalTerraformPlanProjection,
  terraformPlanAttemptArchive,
} from './runner';

/** Bind original files while the source is active. This closure-only read
 * proof survives runner retirement and cannot revive execution authority. */
export async function bindOriginalTerraformPlanInputs(
  context: InstalledCaptureContext,
  plan: OriginalTerraformPlanProjection,
  allowAppliedDestroyArchive = false,
): Promise<(closed?: boolean) => Promise<void>> {
  await assertOriginalTerraformPlanProjection(plan);
  if (plan.directory !== context.executionDirectory || (await context.readOriginalPlanSource?.()) !== plan)
    throw new Error('Original durable plan context required');
  if (allowAppliedDestroyArchive && plan.receipt.operation !== 'destroy')
    throw new Error('Reviewed destroy archive requires an original destroy plan');
  const bindings: OriginalInputBinding[] = [];
  const originalBytes = new Map<string, Buffer>();
  for (const [name, sha256] of [
    ['saved.tfplan', plan.receipt.planSha256],
    ['main.tf.json', plan.receipt.configurationSha256],
    ['.terraform.lock.hcl', plan.receipt.providerLockSha256],
  ] as const) {
    const file = await readOwnedInstalledInput(join(context.executionDirectory, name));
    if (file.binding.sha256 !== sha256) throw new Error('Original durable plan input differs');
    bindings.push(file.binding);
    if (allowAppliedDestroyArchive) originalBytes.set(name, file.bytes);
  }
  let archive: ReturnType<typeof terraformPlanAttemptArchive> | undefined;
  if (allowAppliedDestroyArchive) {
    const savedPlan = originalBytes.get('saved.tfplan');
    if (!savedPlan) throw new Error('Original reviewed destroy plan required');
    const files = new Map([
      ['saved.tfplan', savedPlan],
      ['plan-receipt.json', Buffer.from(JSON.stringify({ state: 'applied', receipt: plan.receipt }))],
    ]);
    for (const name of ['main.tf.json', 'deployment.json', '.terraform.lock.hcl', 'deployment.tfrc']) {
      const bytes = originalBytes.get(name) ?? (await readOwnedInstalledInput(join(plan.directory, name))).bytes;
      files.set(name, bytes);
    }
    archive = terraformPlanAttemptArchive(plan.directory, files);
  }
  let archived: OriginalInputBinding[] | undefined;
  return async (closed = false) => {
    if (closed && archive && !archived) {
      const inventory = await readOwnedInstalledInput(join(archive.path, 'inventory.json')).catch((error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw error;
      });
      if (inventory) {
        const file = await readOwnedInstalledInput(join(archive.path, 'saved.tfplan'));
        if (!inventory.bytes.equals(archive.inventory) || file.binding.sha256 !== plan.receipt.planSha256)
          throw new Error('Original applied destroy archive differs');
        archived = [inventory.binding, file.binding];
      }
    }
    // Only the retired delete capture may use its applied plan archive. The
    // configuration and provider lock are checked at their original paths.
    for (const binding of closed && archived ? [...bindings.slice(1), ...archived] : bindings) {
      const file = await readOwnedInstalledInput(binding.path);
      assertSameOriginalInput(binding, file.binding);
    }
  };
}
