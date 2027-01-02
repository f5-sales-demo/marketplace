import type { PipelineReportData } from '../pipeline-report/types';
import { type CommandEvidence, commandEvidenceText, commandScope } from '../sf/command-evidence';
import {
  SfAuthError,
  type SfExecApi,
  SfNoDefaultOrgError,
  SfNotFoundError,
  SfProcessNotStartedError,
  SfProviderError,
  SfQueryError,
  SfSessionExpiredError,
} from '../sf/exec';
import { sanitize } from '../sf/sanitize';
import type { SfOrg, SfQueryResult, SfRawResult } from '../sf/types';
import type { WriteReceipt } from './sf-write';

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export type SfErrorType =
  | 'cli_missing'
  | 'auth_required'
  | 'session_expired'
  | 'no_default_org'
  | 'invalid_query'
  | 'permission_denied'
  | 'network'
  | 'rate_limited'
  | 'exec_error';

export interface SfToolDetails {
  tool:
    | 'sf_query'
    | 'sf_org_display'
    | 'sf_pipeline_report'
    | 'sf_help'
    | 'sf_exec'
    | 'sf_describe'
    | 'sf_create_record'
    | 'sf_update_record';
  write?: WriteReceipt;
  action?: string;
  commandEvidence?: CommandEvidence;
  validation?: { state: 'passed' | 'rejected'; diagnostics: string[] };
  orgs?: SfOrg[];
  queryResult?: SfQueryResult;
  queryDescription?: string;
  described?: import('../sf/describe').SfSObjectDescription;
  pipelineReport?: PipelineReportData;
  errorType?: SfErrorType;
  cliWarnings?: string[];
  queryEvidence?: unknown;
  describeEvidence?: unknown;
  orgEvidence?: Record<string, unknown>;
  pipelineEvidence?: unknown;
}

// ---------------------------------------------------------------------------
// Result helpers
// ---------------------------------------------------------------------------

export function textResult(text: string, details: SfToolDetails) {
  return { content: [{ type: 'text' as const, text }], details };
}

export function errorResult(text: string, details: SfToolDetails) {
  return { content: [{ type: 'text' as const, text }], isError: true, details };
}

export function rethrowCancellation(err: unknown): void {
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'ToolAbortError')) throw err;
}

export function detectErrorType(err: unknown): SfErrorType {
  if (err instanceof SfNotFoundError) return 'cli_missing';
  if (err instanceof SfAuthError) return 'auth_required';
  if (err instanceof SfSessionExpiredError) return 'session_expired';
  if (err instanceof SfNoDefaultOrgError) return 'no_default_org';
  if (err instanceof SfQueryError) return 'invalid_query';
  if (err instanceof SfProviderError) return err.kind;
  return 'exec_error';
}

// Local renderer for the central withErrorType wrapper. Kept LOCAL (not imported
// from @f5-sales-demo/xcsh) because that import fails in the compiled plugin.
export function renderError(err: unknown): string {
  return sanitize(err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Argv hygiene (shared with the sf_exec guard)
// ---------------------------------------------------------------------------

// Blocks ASCII C0 control characters and DEL (0x7f), but allows tab (0x09),
// LF (0x0A), and CR (0x0D) so multi-line SOQL/field expressions survive intact.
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

export function makeExecApi(
  cwd: string,
  resolveExecutable: (name: string) => string | undefined = () => undefined,
): SfExecApi {
  return {
    async exec(
      command: string,
      args: string[],
      options?: { signal?: AbortSignal; stdin?: string },
    ): Promise<SfRawResult> {
      // Thread the AbortSignal so a genuine in-flight cancellation actually
      // terminates the child: Bun kills the process, which surfaces as a
      // non-zero exit that execSf* treats as a real failure/cancellation.
      //
      // We must NOT reintroduce the stale-signal false-cancel this call site
      // previously guarded against by refusing the signal entirely: xcsh can
      // hand us an AbortSignal that already fired in a PRIOR multi-turn tool
      // call, and a stale abort must never cancel a fresh sf command (they
      // finish in 1-5s). So we never pre-check signal.aborted to throw a
      // "cancelled" before running, and we only combine the caller signal
      // with the timeout while it is still live at spawn time — handing an already-aborted
      // (stale) signal to Bun.spawn would kill the fresh process immediately,
      // resurrecting exactly that false cancel. A signal that aborts *during*
      // the run is still honored and cancels for real.
      const signal = options?.signal;
      const active = signal && !signal.aborted ? signal : undefined;
      const stdin = options?.stdin;
      let executable = command;
      const timeout = AbortSignal.timeout(30_000);
      let child: Bun.Subprocess<'ignore' | Buffer, 'pipe', 'pipe'>;
      try {
        // Mutation calls must fail closed on an already cancelled tool signal.
        if (stdin !== undefined) signal?.throwIfAborted();
        executable = resolveExecutable(command) ?? command;
        child = Bun.spawn([executable, ...args], {
          cwd,
          stdin: stdin === undefined ? 'ignore' : Buffer.from(stdin),
          stdout: 'pipe',
          stderr: 'pipe',
          signal: active ? AbortSignal.any([active, timeout]) : timeout,
        });
      } catch (error) {
        if (
          command === 'sf' &&
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT' &&
          !Bun.which(executable)
        )
          throw new SfNotFoundError();
        if (stdin !== undefined) throw new SfProcessNotStartedError();
        throw error;
      }
      if (!child.stdout || !child.stderr) {
        return { stdout: '', stderr: 'Failed to capture output', exitCode: 1 };
      }
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (!active?.aborted && timeout.aborted) throw new SfProviderError('Salesforce CLI timed out.', 1, 'network');
      return {
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        exitCode: exitCode ?? 0,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Org normalization (from xcsh sf.ts)
// ---------------------------------------------------------------------------

export function normalizeOrg(raw: Record<string, unknown>): SfOrg {
  return {
    alias: raw.alias as string | undefined,
    username: raw.username as string,
    orgId: (raw.orgId ?? raw.orgid) as string,
    instanceUrl: raw.instanceUrl as string,
    connectedStatus: (raw.connectedStatus ?? 'Unknown') as string,
    isDefault: Boolean(raw.isDefaultUsername) || String(raw.defaultMarker ?? '').includes('(U)'),
    isSandbox: Boolean(raw.isSandbox),
  };
}

function normalizeOrgList(rawOrgs: Record<string, unknown>[]): SfOrg[] {
  return (rawOrgs ?? []).map(normalizeOrg);
}

export function collectAllOrgs(orgList: Record<string, unknown[]>): SfOrg[] {
  const all = [
    ...normalizeOrgList((orgList.nonScratchOrgs ?? []) as Record<string, unknown>[]),
    ...normalizeOrgList((orgList.scratchOrgs ?? []) as Record<string, unknown>[]),
    ...normalizeOrgList((orgList.sandboxes ?? []) as Record<string, unknown>[]),
    ...normalizeOrgList((orgList.devHubs ?? []) as Record<string, unknown>[]),
    ...normalizeOrgList((orgList.other ?? []) as Record<string, unknown>[]),
  ];
  const seen = new Set<string>();
  return all.filter((org) => {
    if (seen.has(org.orgId)) return false;
    seen.add(org.orgId);
    return true;
  });
}

/** Per-call scope also captures context discovery, without mixing concurrent tool calls. */
export function withCommandEvidence<T extends { name: string; execute: (...args: never[]) => Promise<unknown> }>(
  tool: T,
): T {
  const execute = tool.execute.bind(tool) as (
    ...args: unknown[]
  ) => Promise<{ content: { type: string; text?: string }[]; details: SfToolDetails }>;
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      const evidence: CommandEvidence = { commands: [], withheld: 0 };
      const signal = args[2] instanceof AbortSignal && !args[2].aborted ? args[2] : undefined;
      return commandScope.run(evidence, async () => {
        let result: Awaited<ReturnType<typeof execute>>;
        try {
          result = await execute(...args);
        } catch (err) {
          signal?.throwIfAborted();
          rethrowCancellation(err);
          result = errorResult(renderError(err), {
            tool: tool.name as SfToolDetails['tool'],
            errorType: detectErrorType(err),
          });
        }
        signal?.throwIfAborted();
        // Snapshot before returning: late asynchronous work must not mutate delivered evidence.
        const snapshot = { commands: evidence.commands.map((argv) => [...argv]), withheld: evidence.withheld };
        return sanitize({
          ...result,
          content: [...result.content, { type: 'text', text: commandEvidenceText(snapshot) }],
          details: { ...result.details, commandEvidence: snapshot },
        });
      });
    }) as T['execute'],
  };
}
