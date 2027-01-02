import { bindCleanupObservationConcurrency } from '../ce/bounded-cleanup-observations';
import { withGcloudCommandGroups } from '../gcloud/command-groups';
import { safeOutput } from '../gcloud/evidence';
import {
  GcloudAuthError,
  type GcloudExecApi,
  GcloudNetworkError,
  GcloudNotFoundError,
  GcloudPermissionError,
  GcloudRateLimitError,
  GcloudSessionExpiredError,
} from '../gcloud/exec';
import type { GcloudBucket, GcloudConfig, GcloudInstance, GcloudProject, GcloudRawResult } from '../gcloud/types';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type GcloudErrorType =
  | 'auth_required'
  | 'session_expired'
  | 'not_found'
  | 'permission_denied'
  | 'rate_limited'
  | 'network'
  | 'exec_error';

export interface GcloudToolDetails {
  fullOutput?: string;
  stderr?: string;
  project?: string;
  modelPreviewTruncated?: boolean;
  tool: string;
  action?: string;
  config?: GcloudConfig;
  projects?: GcloudProject[];
  instances?: GcloudInstance[];
  buckets?: GcloudBucket[];
  errorType?: GcloudErrorType;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

export interface GcloudToolResult {
  content: Array<{ type: 'text'; text: string }>;
  details: GcloudToolDetails | undefined;
  isError?: true;
}

export function textResult(text: string, details?: GcloudToolDetails): GcloudToolResult {
  return { content: [{ type: 'text' as const, text }], details };
}

export function errorResult(text: string, details?: GcloudToolDetails): GcloudToolResult {
  return { content: [{ type: 'text' as const, text }], isError: true, details };
}

export function detectErrorType(err: unknown): GcloudErrorType {
  if (err instanceof GcloudRateLimitError) return 'rate_limited';
  if (err instanceof GcloudNetworkError) return 'network';
  if (err instanceof GcloudAuthError) return 'auth_required';
  if (err instanceof GcloudSessionExpiredError) return 'session_expired';
  if (err instanceof GcloudPermissionError) return 'permission_denied';
  if (err instanceof GcloudNotFoundError) return 'not_found';
  return 'exec_error';
}

export function renderError(err: unknown): string {
  return safeOutput(err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Argv hygiene (shared with the gcloud_exec guard — later task)
// ---------------------------------------------------------------------------

// Blocks ASCII C0 control characters and DEL (0x7f), but allows tab (0x09),
// LF (0x0A), and CR (0x0D) so multi-line `--filter`/`--format` expressions
// survive intact. Uses a charCode scan (not a regex) so no control-char literal
// appears in source and no lint suppression is needed.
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

export function makeExecApi(cwd: string): GcloudExecApi {
  return bindCleanupObservationConcurrency(
    withGcloudCommandGroups({
      async exec(command: string, args: string[], options?: { signal?: AbortSignal }): Promise<GcloudRawResult> {
        const signal = options?.signal;
        signal?.throwIfAborted();
        const child = Bun.spawn([command, ...args], {
          cwd,
          env: { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: '1' },
          stdin: 'ignore',
          stdout: 'pipe',
          stderr: 'pipe',
          signal,
        });
        if (!child.stdout || !child.stderr) {
          return { stdout: '', stderr: 'Failed to capture output', exitCode: 1 };
        }
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
          child.exited,
        ]);
        signal?.throwIfAborted();
        return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: exitCode ?? 1 };
      },
    }),
    3,
  );
}
