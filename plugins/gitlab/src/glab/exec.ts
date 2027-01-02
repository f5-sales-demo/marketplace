import { glabArgvEvidence, sanitizeGlabOutput } from './evidence';

export interface GlabExecResult {
  stdout: string;
  stderr: string;
  code: number;
  killed: boolean;
}

export interface GlabExecApi {
  cwd: string;
  exec(command: string, args: string[], options?: { signal?: AbortSignal; cwd?: string }): Promise<GlabExecResult>;
}

export class GlabExecError extends Error {
  result?: GlabExecResult;

  constructor(
    message: string,
    public readonly code = 1,
  ) {
    super(message);
    this.name = 'GlabExecError';
  }
}

export class GlabAuthError extends GlabExecError {
  constructor(message: string, code = 1) {
    super(`GitLab auth error: ${message}. Run: xcsh plugin setup gitlab`, code);
    this.name = 'GlabAuthError';
  }
}

export class GlabNotFoundError extends GlabExecError {
  constructor(message: string, code = 1) {
    super(`GitLab resource not found (404): ${message}`, code);
    this.name = 'GlabNotFoundError';
  }
}

export class GlabPermissionError extends GlabExecError {
  constructor(message: string, code = 1) {
    super(`GitLab permission denied: ${message}`, code);
    this.name = 'GlabPermissionError';
  }
}

export class GlabNetworkError extends GlabExecError {
  constructor(message: string, code = 1) {
    super(`GitLab network error: ${message}`, code);
    this.name = 'GlabNetworkError';
  }
}

export class GlabRateLimitError extends GlabExecError {
  constructor(message: string, code = 1) {
    super(`GitLab API rate limit reached: ${message}`, code);
    this.name = 'GlabRateLimitError';
  }
}

export function detectGlabError(
  stderr: string,
  stdout: string,
  code: number,
  opts?: { args?: readonly string[] },
): GlabExecError {
  const raw = (stderr || stdout).trim();
  const message = sanitizeGlabOutput(raw, glabArgvEvidence(opts?.args ?? []).secrets);
  if (/\b403\b|forbidden|insufficient.scope|permission denied/i.test(raw))
    return new GlabPermissionError(message, code);
  if (/\b401\b|auth.*(?:failed|required)|not logged in|not authenticated|invalid token|token expired/i.test(raw))
    return new GlabAuthError(message, code);
  if (/\b429\b|rate limit/i.test(raw)) return new GlabRateLimitError(message, code);
  if (/\b404\b|not found|could not resolve project/i.test(raw)) return new GlabNotFoundError(message, code);
  if (/network|connect(?:ion|ing)?|timed? ?out|tls handshake|no such host/i.test(raw))
    return new GlabNetworkError(message, code);
  return new GlabExecError(`glab command failed (exit ${code}): ${message}`, code);
}

export async function execGlab(pi: GlabExecApi, args: string[], signal?: AbortSignal): Promise<GlabExecResult> {
  if (signal?.aborted) throw new Error('Command was cancelled');
  const result = await pi.exec('glab', args, { signal, cwd: pi.cwd });
  if (signal?.aborted || (result.killed && !result.stdout && result.code !== 0))
    throw new Error('Command was cancelled');

  const { secrets } = glabArgvEvidence(args);
  for (const name of ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN', 'CI_JOB_TOKEN']) {
    const value = process.env[name];
    if (value) secrets.push(value);
  }
  const sanitized = {
    ...result,
    stdout: sanitizeGlabOutput(result.stdout, secrets),
    stderr: sanitizeGlabOutput(result.stderr, secrets),
  };
  if (result.code !== 0) {
    const error = detectGlabError(sanitized.stderr, sanitized.stdout, result.code);
    error.result = sanitized;
    throw error;
  }
  return sanitized;
}

export async function execGlabJson<T = unknown>(pi: GlabExecApi, args: string[], signal?: AbortSignal): Promise<T> {
  const result = await execGlab(pi, args, signal);
  try {
    return JSON.parse(result.stdout) as T;
  } catch {
    throw new GlabExecError('The GitLab CLI returned invalid JSON.');
  }
}
