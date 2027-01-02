import { awsArgvEvidence, sanitizeAwsOutput, sanitizeAwsText } from '../aws/evidence';
import {
  AwsAccessDeniedError,
  AwsAuthError,
  type AwsExecApi,
  AwsNotFoundError,
  AwsSessionExpiredError,
  AwsThrottlingError,
} from '../aws/exec';
import { type AwsScope, configuredAwsRegion, readAwsIdentity, selectedAwsScope } from '../aws/scope';
import {
  type AwsBucket,
  type AwsEc2Instance,
  type AwsIdentity,
  type AwsRawResult,
  type AwsS3Object,
  REGION_PATTERN,
  RESOURCE_NAME_PATTERN,
} from '../aws/types';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type AwsErrorType =
  | 'auth_required'
  | 'session_expired'
  | 'not_found'
  | 'throttled'
  | 'access_denied'
  | 'exec_error';

export interface AwsToolDetails {
  fullOutput?: string;
  stderr?: string;
  command?: string[];
  scope?: AwsScope & { accountId?: string };
  partial?: boolean;
  modelPreviewTruncated?: boolean;
  tool: string;
  action?: string;
  identity?: AwsIdentity;
  buckets?: AwsBucket[];
  objects?: AwsS3Object[];
  instances?: AwsEc2Instance[];
  errorType?: AwsErrorType;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

export function textResult(text: string, details?: AwsToolDetails) {
  return { content: [{ type: 'text' as const, text }], details };
}

export function errorResult(text: string, details?: AwsToolDetails) {
  return { content: [{ type: 'text' as const, text }], isError: true, details };
}

export function detectErrorType(err: unknown): AwsErrorType {
  if (err instanceof AwsAuthError) return 'auth_required';
  if (err instanceof AwsSessionExpiredError) return 'session_expired';
  if (err instanceof AwsThrottlingError) return 'throttled';
  if (err instanceof AwsAccessDeniedError) return 'access_denied';
  if (err instanceof AwsNotFoundError) return 'not_found';
  return 'exec_error';
}

export function renderError(err: unknown): string {
  if (err instanceof Error && ['AbortError', 'ToolAbortError'].includes(err.name)) throw err;
  return sanitizeAwsOutput(err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Argv hygiene (shared with the aws_exec guard — later task)
// ---------------------------------------------------------------------------

// Blocks ASCII C0 control characters and DEL (0x7f), but allows tab (0x09),
// LF (0x0A), and CR (0x0D) so multi-line `--query`/filter expressions survive
// intact. Uses a charCode scan (not a regex) so no control-char literal appears
// in source and no lint suppression is needed.
export function hasControlChars(arg: string): boolean {
  for (let i = 0; i < arg.length; i++) {
    const c = arg.charCodeAt(i);
    if (c <= 8 || c === 11 || c === 12 || (c >= 14 && c <= 31) || c === 127) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Exec API factory
// ---------------------------------------------------------------------------

export function makeExecApi(cwd: string): AwsExecApi {
  return {
    async exec(command: string, args: string[], options?: { signal?: AbortSignal }): Promise<AwsRawResult> {
      const signal = options?.signal;
      const child = Bun.spawn([command, ...args], {
        cwd,
        env: { ...process.env, AWS_PAGER: '', AWS_CLI_AUTO_PROMPT: 'off' },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        ...(signal && !signal.aborted ? { signal } : {}),
      });
      if (!child.stdout || !child.stderr) {
        return { stdout: '', stderr: 'Failed to capture output', exitCode: 1 };
      }
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: exitCode ?? 1 };
    },
  };
}

export function invalidScope(scope: AwsScope) {
  if (scope.profile !== undefined && !RESOURCE_NAME_PATTERN.test(scope.profile))
    return 'Error: invalid AWS profile. Supply a profile name using alphanumeric characters, dots, underscores, colons, slashes, or hyphens.';
  if (scope.region !== undefined && !REGION_PATTERN.test(scope.region))
    return 'Error: invalid region. Expected a form like "us-east-1".';
}

export async function resolveToolScope(api: AwsExecApi, requested: AwsScope, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const selected = selectedAwsScope();
  const region = await configuredAwsRegion(api, requested, signal);
  if (JSON.stringify(selected) !== JSON.stringify(selectedAwsScope()))
    throw new Error('AWS CLI scope changed while resolving the profile and region. Retry with an explicit scope.');
  const commandScope = { ...requested, region };
  return { commandScope, display: { profile: requested.profile ?? selected.profile, region } };
}

export function awsResultEvidence(result: AwsRawResult, args: string[]) {
  const { command, values } = awsArgvEvidence(['aws', ...args]);
  const stderr = sanitizeAwsOutput(result.stderr, values);
  return { command, fullOutput: sanitizeAwsOutput(result.stdout, values), ...(stderr ? { stderr } : {}) };
}

export function scopeText(scope: AwsToolDetails['scope']) {
  return [
    scope?.accountId && `Account: ${scope.accountId}`,
    scope?.profile && `Profile: ${sanitizeAwsText(scope.profile)}`,
    scope?.region && `Region: ${sanitizeAwsText(scope.region)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export async function scopedAwsCommand(
  api: AwsExecApi,
  requested: AwsScope,
  build: (scope: AwsScope) => string[],
  signal?: AbortSignal,
) {
  const { commandScope, display } = await resolveToolScope(api, requested, signal);
  const identity = await readAwsIdentity(api, commandScope, signal);
  const args = build(commandScope);
  const result = await api.exec('aws', args, { signal });
  signal?.throwIfAborted();
  const scope = { ...display, accountId: identity.Account };
  return { result, scope, ...awsResultEvidence(result, args) };
}
