import type { CeDeploymentStore } from '../../platform/src/ce/deployment-store';
import type { CeOwner } from '../../platform/src/ce/runtime';
import type { GcpCampaignAccessRequest, GcpCampaignPublicAccess } from './gcp-campaign-access';

export const GCP_CAPTURE_PREPARATION_STAGES = [
  'runtime',
  'ssh-clients',
  'platform-service',
  'storage',
  'keys',
] as const;
export type GcpCapturePreparationStage = (typeof GCP_CAPTURE_PREPARATION_STAGES)[number];
type Store = Pick<CeDeploymentStore, 'directory' | 'owner' | 'verify'>;
interface Dependencies {
  assertRuntime(): Promise<unknown>;
  assertSshClients(): Promise<unknown>;
  platform(): Promise<{ storage(owner: CeOwner): Promise<Store> }>;
  prepare(store: Store, request: GcpCampaignAccessRequest): Promise<Readonly<GcpCampaignPublicAccess>>;
}
export class GcpCapturePreparationUnavailable extends Error {
  readonly code = 'gcp_capture_access_preparation_unavailable';
  constructor(
    readonly stage: GcpCapturePreparationStage,
    original: unknown,
  ) {
    // The original cause remains private. Public tool output uses only the
    // known stage and fixed prerequisites, including across runtime bundles.
    super(`gcp_capture_access_preparation_unavailable:${stage}`, { cause: original });
  }
}
export async function prepareInstalledGcpCaptureAccess(
  originalOwner: CeOwner,
  originalRequest: GcpCampaignAccessRequest,
  deps: Dependencies,
) {
  const owner = structuredClone(originalOwner),
    request = structuredClone(originalRequest);
  if (owner.provider !== 'gcp' || owner.engine !== 'terraform') throw new Error('GCP Terraform access scope required');
  let stage: GcpCapturePreparationStage = 'runtime';
  try {
    await deps.assertRuntime();
    stage = 'ssh-clients';
    await deps.assertSshClients();
    stage = 'platform-service';
    const platform = await deps.platform();
    stage = 'storage';
    const store = await platform.storage(owner);
    stage = 'keys';
    return await deps.prepare(store, request);
  } catch (error) {
    throw new GcpCapturePreparationUnavailable(stage, error);
  }
}
