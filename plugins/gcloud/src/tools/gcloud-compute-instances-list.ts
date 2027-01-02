import { listArgs } from '../gcloud/arguments';
import type { GcloudExecApi } from '../gcloud/exec';
import { execGcloudJson } from '../gcloud/exec';
import { formatInstanceTable, normalizeInstances } from '../gcloud/formatters';
import { type PluginInterface, PROJECT_ID_PATTERN, ZONE_PATTERN } from '../gcloud/types';
import gcloudComputeInstancesListDescription from '../prompts/gcloud-compute-instances-list.md' with { type: 'text' };
import { detectErrorType, errorResult, makeExecApi, renderError, textResult } from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createGcloudComputeInstancesListTool(
  pi: PluginInterface,
  makeApi: (cwd: string) => GcloudExecApi = makeExecApi,
) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    project: Type.Optional(
      Type.String({ description: 'Explicit Google Cloud project ID. Defaults to gcloud configuration.' }),
    ),
    zone: Type.Optional(Type.String({ description: 'Restrict results to a zone, e.g. "us-central1-a"' })),
    filter: Type.Optional(Type.String({ description: 'gcloud --filter expression, e.g. "status=RUNNING"' })),
    limit: Type.Optional(Type.Number({ description: 'Maximum number of instances to return (positive integer)' })),
  });

  return {
    name: 'gcloud_compute_instances_list',
    label: 'Google Cloud Compute Instances',
    description: gcloudComputeInstancesListDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { project?: string; zone?: string; filter?: string; limit?: number },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'gcloud_compute_instances_list' as const };

      if (params.project !== undefined && !PROJECT_ID_PATTERN.test(params.project)) {
        return errorResult('Error: project must be a valid Google Cloud project ID.', base);
      }

      if (params.zone !== undefined && !ZONE_PATTERN.test(params.zone)) {
        return errorResult('Error: expected a gcloud zone like "us-central1-a".', base);
      }

      if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
        return errorResult(`Error: limit must be a positive integer, got "${params.limit}".`, base);
      }

      const api = makeApi(ctx.cwd);
      const args = listArgs('instances', params);

      try {
        const raw = await execGcloudJson<unknown[]>(api, args, signal);
        const instances = normalizeInstances(raw);
        return textResult(
          `${params.project ? `Project: ${params.project}\n\n` : ''}${formatInstanceTable(instances)}`,
          { ...base, ...(params.project ? { project: params.project } : {}), instances },
        );
      } catch (err) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
