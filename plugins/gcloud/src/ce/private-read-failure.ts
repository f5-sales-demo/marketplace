import { createHash } from 'node:crypto';

/** Native details belong only in owner-only causal failure receipts. */
export function privateGcpReadFailure(
  message: string,
  source: string,
  result: { exitCode: number; stdout: string; stderr: string },
): Error {
  const digest = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
  return new Error(message, {
    cause: new Error(
      JSON.stringify({
        source,
        exitCode: result.exitCode,
        stdoutSha256: digest(result.stdout),
        stderrSha256: digest(result.stderr),
        stderr: result.stderr.slice(0, 8192),
        stderrTruncated: result.stderr.length > 8192,
      }),
    ),
  });
}
