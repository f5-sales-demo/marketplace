import { execGcloudJson, type GcloudExecApi, GcloudExecError } from './exec';
import { PROJECT_ID_PATTERN } from './types';

export function projectIdentityArgs(project: string, account?: string) {
  return [
    'projects',
    'describe',
    project,
    `--project=${project}`,
    ...(account ? [`--account=${account}`] : []),
    '--format=json(projectId,projectNumber,lifecycleState)',
  ];
}

export async function readProjectIdentity(api: GcloudExecApi, project: string, signal?: AbortSignal, account?: string) {
  if (!PROJECT_ID_PATTERN.test(project)) throw new GcloudExecError('Invalid explicit GCP project');
  const value = await execGcloudJson<Record<string, unknown>>(api, projectIdentityArgs(project, account), signal);
  if (
    value?.projectId !== project ||
    typeof value.projectNumber !== 'string' ||
    !/^\d+$/.test(value.projectNumber) ||
    (value.lifecycleState !== undefined && typeof value.lifecycleState !== 'string')
  ) {
    throw new GcloudExecError('Project identity mismatch');
  }
  return { project, projectNumber: value.projectNumber, lifecycleState: value.lifecycleState };
}
