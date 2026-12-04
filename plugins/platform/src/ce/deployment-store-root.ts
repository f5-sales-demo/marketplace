import { homedir } from 'node:os';
import { join } from 'node:path';
import { CeDeploymentStore } from './deployment-store';
import type { CeOwner } from './runtime';
import { admitCeStateDirectory } from './state-directory';

/** Resolve the ordinary home state route once; explicit storage stays canonical.
 * The returned store uses its original canonical path after admission closes. */
export async function openCeDeploymentStore(
  environment: Record<string, string | undefined>,
  owner: CeOwner,
  home = homedir(),
): Promise<CeDeploymentStore> {
  if (environment.XCSH_CE_DEPLOYMENTS_DIR !== undefined)
    return CeDeploymentStore.open(environment.XCSH_CE_DEPLOYMENTS_DIR, owner);
  const state = await admitCeStateDirectory(environment, home);
  try {
    await state.assertOriginal();
    const store = await CeDeploymentStore.open(join(state.path, 'xcsh', 'ce-deployments'), owner);
    await state.assertOriginal();
    return store;
  } finally {
    state.close();
  }
}
