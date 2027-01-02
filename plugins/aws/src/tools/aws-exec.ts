import { scopeArgs } from '../aws/arguments';
import { awsArgvEvidence, sanitizeAwsOutput } from '../aws/evidence';
import type { AwsExecApi } from '../aws/exec';
import { detectAwsError } from '../aws/exec';
import { awsScopeFlag, readAwsIdentity } from '../aws/scope';
import type { PluginInterface } from '../aws/types';
import awsExecDescription from '../prompts/aws-exec.md' with { type: 'text' };
import { buildAwsArgs, findMutation, getPositionals } from './aws-exec-guard';
import {
  awsResultEvidence,
  detectErrorType,
  errorResult,
  hasControlChars,
  invalidScope,
  makeExecApi,
  renderError,
  resolveToolScope,
  scopeText,
  textResult,
} from './shared';

const MAX_OUTPUT_LENGTH = 50000;

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createAwsExecTool(pi: PluginInterface, makeApi: (cwd: string) => AwsExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    args: Type.Array(Type.String({ description: 'Individual argument (do NOT include "aws" itself)' }), {
      description:
        'aws service, operation, and flags as an array, e.g. ["ec2", "describe-instances", "--output", "json"]',
    }),
  });

  return {
    name: 'aws_exec',
    label: 'AWS CLI Execute',
    description: awsExecDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { args: string[] },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'aws_exec' as const };
      const args = params.args ?? [];

      if (args.length === 0) {
        return errorResult('Error: args array must not be empty. Provide an aws service and operation.', base);
      }

      // `aws` is spawned argv-style with NO shell, so shell metacharacters are inert
      // (the argv boundary is the real injection control). We therefore do NOT strip
      // metacharacters — doing so would break valid `--query` (JMESPath) syntax such
      // as `||`, backtick literals, and pipes. Only NUL/control bytes, which malform
      // an execve argv, are rejected.
      if (args.some(hasControlChars))
        return errorResult('Error: an argument contains a control character and cannot be passed to aws.', base);

      const mutation = findMutation(args);
      if (mutation.blocked)
        return errorResult(sanitizeAwsOutput(`Error: ${mutation.reason}`, awsArgvEvidence(args).values), base);

      const [service, operation] = getPositionals(args);
      // Credential-returning operations can project secret values into unlabelled text.
      if (
        /^(?:secretsmanager:(?:batch-)?get-secret-value|sts:get-(?:session|federation)-token|ecr(?:-public)?:get-(?:login-password|authorization-token)|sso:get-role-credentials|eks:get-token|codeartifact:get-authorization-token|ec2:get-password-data|lightsail:get-instance-access-details)$/.test(
          `${service}:${operation}`,
        ) ||
        (service === 'ssm' && /^get-parameter/.test(operation) && args.includes('--with-decryption'))
      ) {
        return errorResult(
          'Use the AWS CLI outside xcsh for commands that return credentials or decrypted secrets.',
          base,
        );
      }

      const api = makeApi(ctx.cwd);
      const requested = { profile: awsScopeFlag(args, '--profile'), region: awsScopeFlag(args, '--region') };
      const invalid = invalidScope(requested);
      if (invalid) return errorResult(invalid, base);

      let evidence: ReturnType<typeof awsResultEvidence> | undefined;
      try {
        // Preserve literal caller argv. An explicit scope can be independently verified
        // for ordinary signed AWS calls. Custom endpoints and unsigned calls have no
        // verified AWS account claim.
        const scoped =
          Boolean(requested.profile || requested.region) &&
          !args.some((arg) => /^(?:--endpoint-url(?:=|$)|--no-sign-request$)/.test(arg)) &&
          ![service, operation].includes('help');
        const chosen = scoped ? await resolveToolScope(api, requested, signal) : undefined;
        const identity = chosen ? await readAwsIdentity(api, chosen.commandScope, signal) : undefined;
        const scope = chosen && identity ? { ...chosen.display, accountId: identity.Account } : requested;
        const region = chosen?.commandScope.region;
        const builtArgs = buildAwsArgs([...args, ...(!requested.region && region ? scopeArgs({ region }) : [])]);
        signal?.throwIfAborted();
        const result = await api.exec('aws', builtArgs, { signal });
        signal?.throwIfAborted();
        evidence = awsResultEvidence(result, builtArgs);
        if (result.exitCode !== 0) {
          const error = detectAwsError(evidence.stderr || evidence.fullOutput, result.exitCode);
          return errorResult(`AWS command failed (exit ${result.exitCode}): ${renderError(error)}`, {
            ...base,
            ...evidence,
            scope,
            errorType: detectErrorType(error),
          });
        }

        const fullOutput = evidence.fullOutput;
        const preview =
          fullOutput.length > MAX_OUTPUT_LENGTH
            ? `${fullOutput.slice(0, MAX_OUTPUT_LENGTH)}\n\n[Output truncated at ${MAX_OUTPUT_LENGTH} characters]`
            : fullOutput;
        const partial =
          Boolean(evidence.stderr) ||
          args.some((arg) => /^--(?:no-paginate|max-items(?:=|$))/.test(arg)) ||
          /"(?:NextToken|NextMarker|ContinuationToken|IsTruncated)"\s*:\s*(?:"[^"]+"|true)/i.test(fullOutput);
        return textResult([scopeText(scope), preview].filter(Boolean).join('\n'), {
          ...base,
          ...evidence,
          scope,
          modelPreviewTruncated: preview !== fullOutput,
          partial,
        });
      } catch (error) {
        signal?.throwIfAborted();
        return errorResult(`Error: ${renderError(error)}`, {
          ...base,
          ...evidence,
          errorType: detectErrorType(error),
        });
      }
    },
  };
}
