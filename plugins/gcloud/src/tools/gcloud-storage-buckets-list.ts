import { listArgs } from '../gcloud/arguments';
import type { GcloudExecApi } from '../gcloud/exec';
import { execGcloudJson } from '../gcloud/exec';
import { formatBucketTable, normalizeBuckets } from '../gcloud/formatters';
import { type PluginInterface, PROJECT_ID_PATTERN } from '../gcloud/types';
import gcloudStorageBucketsListDescription from '../prompts/gcloud-storage-buckets-list.md' with { type: 'text' };
import { detectErrorType, errorResult, makeExecApi, renderError, textResult } from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createGcloudStorageBucketsListTool(
  pi: PluginInterface,
  makeApi: (cwd: string) => GcloudExecApi = makeExecApi,
) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    project: Type.Optional(
      Type.String({ description: 'Explicit Google Cloud project ID. Defaults to gcloud configuration.' }),
    ),
    filter: Type.Optional(Type.String({ description: 'gcloud --filter expression, e.g. "location=US"' })),
    limit: Type.Optional(Type.Number({ description: 'Maximum number of buckets to return (positive integer)' })),
  });

  return {
    name: 'gcloud_storage_buckets_list',
    label: 'Google Cloud Storage Buckets',
    description: gcloudStorageBucketsListDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { project?: string; filter?: string; limit?: number },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'gcloud_storage_buckets_list' as const };

      if (params.project !== undefined && !PROJECT_ID_PATTERN.test(params.project)) {
        return errorResult('Error: project must be a valid Google Cloud project ID.', base);
      }

      if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit <= 0)) {
        return errorResult(`Error: limit must be a positive integer, got "${params.limit}".`, base);
      }

      const api = makeApi(ctx.cwd);
      const args = listArgs('buckets', params);

      try {
        const raw = await execGcloudJson<unknown[]>(api, args, signal);
        const buckets = normalizeBuckets(raw);
        return textResult(`${params.project ? `Project: ${params.project}\n\n` : ''}${formatBucketTable(buckets)}`, {
          ...base,
          ...(params.project ? { project: params.project } : {}),
          buckets,
        });
      } catch (err) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
