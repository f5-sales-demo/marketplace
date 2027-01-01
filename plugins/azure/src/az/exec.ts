import { jsonArgs } from './arguments';
import { sanitizeAzureOutput } from './evidence';
import { azureFailure } from './status';
import type { AzRawResult } from './types';

export class AzExecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AzExecError';
  }
}

export class AzAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AzAuthError';
  }
}

export class AzSessionExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AzSessionExpiredError';
  }
}

export class AzNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AzNotFoundError';
  }
}

export function detectAzError(stderr: string, exitCode: number): Error {
  const { reason } = azureFailure(stderr);
  const details = sanitizeAzureOutput(stderr).trim();
  const setup = 'Run: xcsh plugin setup azure';
  if (reason === 'not_authenticated') return new AzAuthError(`${details}\n${setup}`);
  if (reason === 'expired' || /not yet valid/i.test(stderr)) return new AzSessionExpiredError(`${details}\n${setup}`);
  if (reason === 'permission_denied')
    return new AzExecError(`Azure denied this read. Check permissions on the selected scope.\n${details}`);
  if (reason === 'rate_limited')
    return new AzExecError(`Azure throttled this read. Retry after the advised delay.\n${details}`);
  if (reason === 'network') return new AzExecError(`Check HTTPS connectivity to Azure and retry.\n${details}`);
  return new AzExecError(details || `Azure CLI exited with code ${exitCode}`);
}

export function parseAzJsonOutput<T>(raw: string): T {
  try {
    if (!raw || raw.trim().length === 0) {
      throw new AzExecError('Empty output from az CLI');
    }
    return JSON.parse(raw) as T;
  } catch (err) {
    if (err instanceof AzExecError) throw err;
    throw new AzExecError('Failed to parse az CLI output as JSON');
  }
}

export interface AzExecApi {
  exec(
    command: string,
    args: string[],
    options?: { signal?: AbortSignal; env?: Record<string, string> },
  ): Promise<AzRawResult>;
}

export async function execAzJson<T>(api: AzExecApi, args: string[], signal?: AbortSignal): Promise<T> {
  const fullArgs = jsonArgs(args);
  const result = await api.exec('az', fullArgs, { signal });
  if (result.exitCode !== 0) {
    throw detectAzError(result.stderr, result.exitCode);
  }
  return parseAzJsonOutput<T>(sanitizeAzureOutput(result.stdout));
}

export async function execAzRaw(api: AzExecApi, args: string[], signal?: AbortSignal): Promise<AzRawResult> {
  const result = await api.exec('az', args, { signal });
  if (result.exitCode !== 0) {
    throw detectAzError(result.stderr, result.exitCode);
  }
  return result;
}

export function withAzCancellation(api: AzExecApi, signal?: AbortSignal): AzExecApi {
  if (!signal) return api;
  return {
    async exec(command, args, options) {
      signal.throwIfAborted();
      const result = await api.exec(command, args, { ...options, signal });
      signal.throwIfAborted();
      return result;
    },
  };
}
