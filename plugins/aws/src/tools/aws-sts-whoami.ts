import { identityArgs, jsonArgs, normalizeProfile } from '../aws/arguments';
import { sanitizeAwsValue } from '../aws/evidence';
import type { AwsExecApi } from '../aws/exec';
import { detectAwsError } from '../aws/exec';
import { formatIdentityDetail } from '../aws/formatters';
import { type AwsScope, decodeAwsIdentity } from '../aws/scope';
import type { AwsIdentity, PluginInterface } from '../aws/types';
import awsStsWhoamiDescription from '../prompts/aws-sts-whoami.md' with { type: 'text' };
import {
  awsResultEvidence,
  detectErrorType,
  errorResult,
  invalidScope,
  makeExecApi,
  renderError,
  resolveToolScope,
  scopeText,
  textResult,
} from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createAwsStsWhoamiTool(pi: PluginInterface, makeApi: (cwd: string) => AwsExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    profile: Type.Optional(
      Type.String({
        description:
          'Named AWS profile. Omit, use an empty string, or use spaces for the existing default profile. Control characters and unsafe nonblank names are rejected.',
      }),
    ),
    region: Type.Optional(Type.String({ description: 'AWS region. Omit to use the selected profile region.' })),
  });

  return {
    name: 'aws_sts_whoami',
    label: 'AWS Caller Identity',
    description: awsStsWhoamiDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: AwsScope,
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'aws_sts_whoami' as const };

      const requested = { profile: normalizeProfile(params.profile), region: params.region };
      const invalid = invalidScope(requested);
      if (invalid) return errorResult(invalid, base);

      const api = makeApi(ctx.cwd);
      try {
        const { commandScope, display } = await resolveToolScope(api, requested, signal);
        const args = jsonArgs(identityArgs(commandScope.profile, commandScope.region));
        const result = await api.exec('aws', args, { signal });
        signal?.throwIfAborted();
        const evidence = awsResultEvidence(result, args);
        if (result.exitCode !== 0) {
          const error = detectAwsError(result.stderr || result.stdout, result.exitCode);
          return errorResult(`Error: ${renderError(error)}`, {
            ...base,
            ...evidence,
            errorType: detectErrorType(error),
          });
        }
        const identity = sanitizeAwsValue(decodeAwsIdentity(result.stdout)) as AwsIdentity;
        const scope = { ...display, accountId: identity.Account };
        return textResult([formatIdentityDetail(identity), scopeText(scope)].filter(Boolean).join('\n'), {
          ...base,
          ...evidence,
          identity,
          scope,
          partial: Boolean(evidence.stderr),
        });
      } catch (err) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(err)}`, { ...base, errorType: detectErrorType(err) });
      }
    },
  };
}
