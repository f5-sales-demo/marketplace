import { instanceArgs, jsonArgs, normalizeProfile } from '../aws/arguments';
import { sanitizeAwsValue } from '../aws/evidence';
import type { AwsExecApi } from '../aws/exec';
import { detectAwsError, parseAwsJsonOutput } from '../aws/exec';
import { formatInstanceTable, normalizeReservations } from '../aws/formatters';
import type { AwsScope } from '../aws/scope';
import type { AwsEc2Instance, PluginInterface } from '../aws/types';
import { INSTANCE_ID_PATTERN } from '../aws/types';
import awsEc2DescribeDescription from '../prompts/aws-ec2-describe-instances.md' with { type: 'text' };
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

// Strict shape for an EC2 `--filters` element. Anchored so a value cannot start
// with a dash (which the aws CLI would read as a flag → argument injection) and
// so only known-safe characters appear on either side of the Name/Values pair.
const EC2_FILTER_PATTERN = /^Name=[A-Za-z0-9:._/-]+,Values=[A-Za-z0-9:._/,*-]+$/;

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createAwsEc2DescribeInstancesTool(
  pi: PluginInterface,
  makeApi: (cwd: string) => AwsExecApi = makeExecApi,
) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    profile: Type.Optional(
      Type.String({ description: 'Named AWS profile. Omit to use the selected CLI credentials.' }),
    ),
    region: Type.Optional(Type.String({ description: 'AWS region, e.g. us-east-1' })),
    instanceIds: Type.Optional(Type.Array(Type.String(), { description: 'Instance IDs, e.g. i-0123456789abcdef0' })),
    filters: Type.Optional(
      Type.Array(Type.String(), { description: 'Filters, e.g. Name=instance-state-name,Values=running' }),
    ),
  });

  return {
    name: 'aws_ec2_describe_instances',
    label: 'AWS EC2 Instances',
    description: awsEc2DescribeDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: AwsScope & { instanceIds?: string[]; filters?: string[] },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'aws_ec2_describe_instances' as const };

      const requested = { profile: normalizeProfile(params.profile), region: params.region };
      const invalid = invalidScope(requested);
      if (invalid) return errorResult(invalid, base);

      if (params.instanceIds) {
        for (const id of params.instanceIds) {
          if (!INSTANCE_ID_PATTERN.test(id)) {
            return errorResult(`Error: invalid instance ID. Expected a form like "i-0123456789abcdef0".`, base);
          }
        }
      }

      if (params.filters) {
        for (const filter of params.filters) {
          if (!EC2_FILTER_PATTERN.test(filter)) {
            return errorResult(
              'Error: invalid filter. Expected the form "Name=<name>,Values=<v1,v2,...>", e.g. "Name=instance-state-name,Values=running".',
              base,
            );
          }
        }
      }

      const api = makeApi(ctx.cwd);
      try {
        const { result, ...evidence } = await scopedAwsCommand(
          api,
          requested,
          (scope) => jsonArgs(instanceArgs({ ...params, ...scope })),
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
        const raw = parseAwsJsonOutput<Record<string, unknown>>(result.stdout);
        const instances = sanitizeAwsValue(normalizeReservations(raw)) as AwsEc2Instance[];
        const partial = Boolean(raw.NextToken || evidence.stderr);
        return textResult([scopeText(evidence.scope), formatInstanceTable(instances)].filter(Boolean).join('\n'), {
          ...base,
          ...evidence,
          instances,
          partial,
        });
      } catch (err) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
