import { sanitizeGlabOutput, sanitizeGlabText, sanitizeGlabValue } from '../glab/evidence';
import type { GlabExecApi } from '../glab/exec';
import {
  GlabAuthError,
  GlabNetworkError,
  GlabNotFoundError,
  GlabPermissionError,
  GlabRateLimitError,
} from '../glab/exec';
import { GitLabScopeError, gitLabHost } from '../glab/scope';
import { verifyGitLabTransport } from '../glab/transport';
import type { GlabIssue, GlabProject } from '../glab/types';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type GlabErrorType =
  | 'auth_required'
  | 'not_found'
  | 'permission_denied'
  | 'rate_limited'
  | 'network'
  | 'exec_error'
  | 'setup_required'
  | 'scope_error';

export interface GlabToolDetails {
  host?: string;
  commandArgs?: string[];
  commands?: string[][];
  fullOutput?: string;
  modelPreviewTruncated?: boolean;
  partial?: boolean;
  warnings?: string[];
  sources?: { rest: boolean; graphql: boolean };
  tool?: string;
  items?: GlabIssue[];
  issue?: GlabIssue;
  projects?: GlabProject[];
  total?: number;
  project?: string;
  query?: string;
  errorType?: GlabErrorType;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

export function textResult<T extends GlabToolDetails>(text: string, details?: T) {
  return {
    content: [{ type: 'text' as const, text: sanitizeGlabOutput(text) }],
    details: sanitizeGlabValue(details) as T | undefined,
  };
}

export function errorResult<T extends GlabToolDetails>(text: string, details?: T) {
  return { ...textResult(text, details), isError: true };
}

export function detectErrorType(err: unknown): GlabErrorType {
  if (err instanceof GlabAuthError) return 'auth_required';
  if (err instanceof GitLabScopeError) return 'scope_error';
  if (err instanceof GlabPermissionError) return 'permission_denied';
  if (err instanceof GlabNetworkError) return 'network';
  if (err instanceof GlabNotFoundError) return 'not_found';
  if (err instanceof GlabRateLimitError) return 'rate_limited';
  return 'exec_error';
}

export function renderError(err: unknown): string {
  return sanitizeGlabText(err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Argv hygiene (shared with the glab_exec guard — Task 5)
// ---------------------------------------------------------------------------

// Blocks ASCII C0 control characters and DEL (0x7f), but allows tab (0x09),
// LF (0x0A), and CR (0x0D) so multi-line `--jq`/field expressions survive intact.
// Uses a charCode scan (not a regex) so no control-char literal appears in source
// and no lint suppression is needed.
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

export function makeExecApi(cwd: string): GlabExecApi {
  let checked: Promise<void> | undefined;
  async function run(command: string, args: string[], options?: { signal?: AbortSignal; cwd?: string }) {
    // Thread the AbortSignal so a genuine in-flight cancellation actually
    // terminates the child: Bun kills the process, leaving empty stdout + a
    // non-zero exit, which execGlab recognizes as a real cancellation.
    //
    // We must NOT reintroduce the stale-signal false-cancel this call site
    // used to guard against: xcsh can hand us an AbortSignal that already
    // fired in a PRIOR multi-turn tool call, and a stale abort must never
    // cancel a fresh command. So we never pre-check signal.aborted to throw a
    // "cancelled" before running, and we only wire the signal into Bun.spawn
    // while it is still live at spawn time — handing an already-aborted
    // (stale) signal to Bun.spawn would kill the fresh process immediately,
    // resurrecting exactly that false cancel. A signal that aborts *during*
    // the run is still honored and cancels for real.
    const signal = options?.signal;
    const child = Bun.spawn([command, ...args], {
      cwd: options?.cwd ?? cwd,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      ...(signal && !signal.aborted ? { signal } : {}),
      env: { ...process.env, GITLAB_HOST: gitLabHost, GL_HOST: gitLabHost },
    });
    if (!child.stdout || !child.stderr) {
      return { stdout: '', stderr: 'Failed to capture output', code: 1, killed: false };
    }
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return {
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      code: exitCode ?? 0,
      killed: child.killed,
    };
  }
  return {
    cwd,
    async exec(command, args, options) {
      if (command === 'glab' && !args.includes('--help') && args[0] !== 'version') {
        const active = options?.signal && !options.signal.aborted;
        checked ??= verifyGitLabTransport((read) => run(command, read, options));
        await checked;
        if (active) options?.signal?.throwIfAborted();
      }
      return run(command, args, options);
    },
  };
}
