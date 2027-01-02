import { jsonArgs } from './arguments';
import { safeOutput } from './evidence';
import type { GcloudRawResult } from './types';

// ---------------------------------------------------------------------------
// Error taxonomy
// ---------------------------------------------------------------------------

export class GcloudExecError extends Error {
  evidence?: GcloudRawResult;

  constructor(
    message: string,
    public readonly exitCode = 1,
  ) {
    super(message);
    this.name = 'GcloudExecError';
  }
}

export class GcloudAuthError extends GcloudExecError {
  constructor(message: string, exitCode = 1) {
    super(message, exitCode);
    this.name = 'GcloudAuthError';
  }
}

export class GcloudSessionExpiredError extends GcloudExecError {
  constructor(message: string, exitCode = 1) {
    super(message, exitCode);
    this.name = 'GcloudSessionExpiredError';
  }
}

export class GcloudNotFoundError extends GcloudExecError {
  constructor(message: string, exitCode = 1) {
    super(message, exitCode);
    this.name = 'GcloudNotFoundError';
  }
}

export class GcloudPermissionError extends GcloudExecError {
  constructor(message: string, exitCode = 1) {
    super(message, exitCode);
    this.name = 'GcloudPermissionError';
  }
}

export class GcloudRateLimitError extends GcloudExecError {
  constructor(
    message: string,
    exitCode: number,
    public readonly retryAfterMs?: number,
  ) {
    super(message, exitCode);
    this.name = 'GcloudRateLimitError';
  }
}

export class GcloudNetworkError extends GcloudExecError {
  constructor(message: string, exitCode: number) {
    super(message, exitCode);
    this.name = 'GcloudNetworkError';
  }
}

export function retryAfterMsFromHeaders(text: string, now = Date.now()): number | undefined {
  const retryAfter = text.match(/(?:^|\r?\n)retry-after:\s*([^\r\n]+)/i)?.[1]?.trim();
  if (retryAfter && /^\d+$/.test(retryAfter)) {
    const delay = Number(retryAfter) * 1000;
    return Number.isSafeInteger(delay) && delay <= 8.64e15 - now ? delay : undefined;
  }
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = text.match(/(?:^|\r?\n)x-ratelimit-reset:\s*(\d+)/i)?.[1];
  const time = Number(reset) * 1000;
  return reset && Number.isSafeInteger(time) && time <= 8.64e15 ? Math.max(0, time - now) : undefined;
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/** Classify from provider output and retain only sanitized corrective guidance. */
export function detectGcloudError(stderr: string, exitCode: number, argv: readonly string[] = []): GcloudExecError {
  const message = safeOutput(stderr.trim(), argv);
  if (/rate.?limit|too many requests|resource_exhausted|throttl|\b429\b/i.test(stderr)) {
    return new GcloudRateLimitError(message, exitCode, retryAfterMsFromHeaders(stderr));
  }
  if (
    /reauthentication (?:required|failed)|invalid_grant|token (?:has been )?expired|credential(?:s)? expired|token.*revoked/i.test(
      stderr,
    )
  ) {
    return new GcloudSessionExpiredError(`${message}\nRun: xcsh plugin setup gcloud`, exitCode);
  }
  if (
    /no active account|do not currently have an active account|does not have any valid credentials|\b401\b/i.test(
      stderr,
    )
  ) {
    return new GcloudAuthError(`${message}\nRun: xcsh plugin setup gcloud`, exitCode);
  }
  if (/permission_denied|does not have permission|permission denied|forbidden|\b403\b/i.test(stderr)) {
    return new GcloudPermissionError(message, exitCode);
  }
  if (/gcloud auth login/i.test(stderr)) {
    return new GcloudAuthError(`${message}\nRun: xcsh plugin setup gcloud`, exitCode);
  }
  if (/not_found|was not found|does not exist|\b404\b/i.test(stderr)) {
    return new GcloudNotFoundError(message, exitCode);
  }
  if (/connection|network|timed? ?out|timeout|could not resolve|temporary failure|ssl|certificate/i.test(stderr)) {
    return new GcloudNetworkError(message, exitCode);
  }
  return new GcloudExecError(message || 'gcloud command failed without diagnostic output', exitCode);
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

export function parseGcloudJsonOutput<T>(raw: string): T {
  try {
    if (!raw || raw.trim().length === 0) {
      throw new GcloudExecError('Empty output from gcloud CLI');
    }
    return JSON.parse(raw) as T;
  } catch (err) {
    if (err instanceof GcloudExecError) throw err;
    throw new GcloudExecError('Failed to parse gcloud CLI output');
  }
}

// ---------------------------------------------------------------------------
// Exec helpers
// ---------------------------------------------------------------------------

export interface GcloudExecApi {
  exec(command: string, args: string[], options?: { signal?: AbortSignal }): Promise<GcloudRawResult>;
}

export async function execGcloudJson<T>(api: GcloudExecApi, args: string[], signal?: AbortSignal): Promise<T> {
  const result = await execGcloudRaw(api, jsonArgs(args), signal);
  return parseGcloudJsonOutput<T>(result.stdout);
}

export async function execGcloudRaw(
  api: GcloudExecApi,
  args: string[],
  signal?: AbortSignal,
): Promise<GcloudRawResult> {
  signal?.throwIfAborted();
  const result = await api.exec('gcloud', args, { signal });
  signal?.throwIfAborted();
  const evidence = {
    stdout: safeOutput(result.stdout, args),
    stderr: safeOutput(result.stderr, args),
    exitCode: result.exitCode,
  };
  if (result.exitCode !== 0) {
    const error = detectGcloudError(result.stderr || result.stdout, result.exitCode, args);
    error.evidence = evidence;
    throw error;
  }
  return evidence;
}
