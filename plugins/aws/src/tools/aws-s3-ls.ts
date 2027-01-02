import { jsonArgs, normalizeProfile, s3Args } from '../aws/arguments';
import { sanitizeAwsValue } from '../aws/evidence';
import type { AwsExecApi } from '../aws/exec';
import { detectAwsError, parseAwsJsonOutput } from '../aws/exec';
import { formatBucketTable, formatS3ObjectTable, normalizeBucket, parseS3LsOutput } from '../aws/formatters';
import type { AwsScope } from '../aws/scope';
import type { AwsBucket, AwsS3Object, PluginInterface } from '../aws/types';
import { S3_URI_PATTERN } from '../aws/types';
import awsS3LsDescription from '../prompts/aws-s3-ls.md' with { type: 'text' };
import {
  detectErrorType,
  errorResult,
  invalidScope,
  makeExecApi,
  renderError,
  scopedAwsCommand,
  scopeText,
  textResult,
} from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createAwsS3LsTool(pi: PluginInterface, makeApi: (cwd: string) => AwsExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    profile: Type.Optional(
      Type.String({ description: 'Named AWS profile. Omit to use the selected CLI credentials.' }),
    ),
    region: Type.Optional(Type.String({ description: 'AWS region. Omit to use the selected profile region.' })),
    target: Type.Optional(Type.String({ description: 'Optional s3://bucket[/prefix] URI. Omit to list all buckets.' })),
  });

  return {
    name: 'aws_s3_ls',
    label: 'AWS S3 List',
    description: awsS3LsDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: AwsScope & { target?: string },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'aws_s3_ls' as const };

      if (params.target !== undefined && !S3_URI_PATTERN.test(params.target)) {
        return errorResult(
          `Error: invalid S3 target. Must be an s3:// URI using lowercase letters, digits, dots, slashes, and hyphens.`,
          base,
        );
      }

      const requested = { profile: normalizeProfile(params.profile), region: params.region };
      const invalid = invalidScope(requested);
      if (invalid) return errorResult(invalid, base);

      const api = makeApi(ctx.cwd);
      try {
        const { result, ...evidence } = await scopedAwsCommand(
          api,
          requested,
          (scope) => (params.target ? s3Args(params.target, scope) : jsonArgs(s3Args(undefined, scope))),
          signal,
        );
        if (result.exitCode !== 0) {
          const error = detectAwsError(result.stderr || result.stdout, result.exitCode);
          return errorResult(`Error: ${renderError(error)}`, {
            ...base,
            ...evidence,
            errorType: detectErrorType(error),
          });
        }

        const scope = scopeText(evidence.scope);
        if (params.target) {
          const objects = sanitizeAwsValue(parseS3LsOutput(result.stdout)) as AwsS3Object[];
          return textResult([scope, formatS3ObjectTable(objects)].filter(Boolean).join('\n'), {
            ...base,
            ...evidence,
            objects,
            partial: Boolean(evidence.stderr),
          });
        }

        const raw = parseAwsJsonOutput<{ Buckets?: Record<string, unknown>[]; ContinuationToken?: string }>(
          result.stdout,
        );
        const buckets = sanitizeAwsValue((raw.Buckets ?? []).map(normalizeBucket)) as AwsBucket[];
        return textResult([scope, formatBucketTable(buckets)].filter(Boolean).join('\n'), {
          ...base,
          ...evidence,
          buckets,
          partial: Boolean(raw.ContinuationToken || evidence.stderr),
        });
      } catch (err) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
