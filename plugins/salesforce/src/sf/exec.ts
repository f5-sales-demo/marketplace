import { recordSalesforceCommand } from './command-evidence';
import { redactSalesforceEchoes } from './sanitize';
import type { SfJsonResult, SfRawResult } from './types';

export type { SfRawResult } from './types';

export class SfProcessNotStartedError extends Error {}

export class SfNotFoundError extends SfProcessNotStartedError {
  constructor() {
    super(
      'Salesforce CLI (sf) is unavailable in this xcsh session. Run sf --help in the launch shell. ' +
        'Restart xcsh from that shell if PATH changed, or use /reload-plugins if sf is now on the current PATH. ' +
        'For installation, run xcsh plugin setup salesforce.',
    );
    this.name = 'SfNotFoundError';
  }
}

export class SfAuthError extends Error {
  constructor() {
    super('No authenticated Salesforce orgs found. Run: xcsh plugin setup salesforce');
    this.name = 'SfAuthError';
  }
}

export class SfSessionExpiredError extends Error {
  constructor() {
    super('Salesforce session expired. Run: xcsh plugin setup salesforce');
    this.name = 'SfSessionExpiredError';
  }
}

export class SfNoDefaultOrgError extends Error {
  constructor() {
    super('Authenticated orgs exist but no default is set. Run: xcsh plugin setup salesforce');
    this.name = 'SfNoDefaultOrgError';
  }
}

export class SfExecError extends Error {
  constructor(
    message: string,
    readonly exitCode: number,
  ) {
    super(`sf CLI error (exit ${exitCode}): ${message}`);
    this.name = 'SfExecError';
  }
}

export type SfProviderFailure = 'permission_denied' | 'network' | 'rate_limited';

export class SfProviderError extends SfExecError {
  constructor(
    message: string,
    exitCode: number,
    readonly kind: SfProviderFailure,
    readonly retryAfterMs?: number,
  ) {
    super(message, exitCode);
    this.name = 'SfProviderError';
  }
}

export function retryAfterMsFromHeaders(text: string, now = Date.now()): number | undefined {
  const retryAfter = text.match(/(?:^|\r?\n)retry-after:\s*([^\r\n]+)/i)?.[1]?.trim();
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = text.match(/(?:^|\r?\n)x-ratelimit-reset:\s*(\d+)/i)?.[1];
  return reset ? Math.max(0, Number(reset) * 1000 - now) : undefined;
}

// The line sf emits between the caret block and its explanation of what went wrong.
const QUERY_ERROR_LOCATOR = /^ERROR at Row:\d+:Column:\d+$/m;

const DESCRIBE_HINT =
  'Field and object names vary by org — confirm them with sf_describe before retrying, e.g. sf_describe {sobject: "Opportunity", match: "competitor"}.';

/**
 * Put the actionable sentence first.
 *
 * sf formats a query error as `<soql window>\n<caret>\nERROR at Row:R:Column:C\n<explanation>`,
 * where the explanation ("No such column 'X' on entity 'Y'") is the only part that says what to
 * fix — and it comes LAST, so a host UI that truncates tool output shows the caret block and
 * hides the answer. That is exactly how this surfaced: the agent saw a bare caret block, could
 * not tell which column was rejected, and shelled out to reverse-engineer the schema by hand.
 *
 * The original block is retained after the hint; nothing is discarded, only reordered.
 */
const GROUPING_REJECTION = /\bcan ?not be grouped\b/i;
const GROUPING_HINT =
  'Use sf_describe on the object containing the rejected field in the same org. ' +
  'Use fields whose metadata has groupable: true in GROUP BY. To group by a label, choose a verified groupable key and fetch labels separately.';

function formatQueryError(raw: string): string {
  const detail = raw.trim();
  const locator = QUERY_ERROR_LOCATOR.exec(detail);
  const explanation = locator ? detail.slice(locator.index + locator[0].length).trim() : '';
  const hint = GROUPING_REJECTION.test(explanation || detail) ? GROUPING_HINT : DESCRIBE_HINT;
  if (!locator || !explanation) return `${detail}\n\n${hint}`;
  return `${explanation} [${locator[0]}]\n\n${hint}\n\n${detail}`;
}

export class SfQueryError extends SfExecError {
  constructor(
    message: string,
    readonly query: string,
  ) {
    super(formatQueryError(message), 1);
    this.name = 'SfQueryError';
  }
}

/**
 * sf error identifiers that mean "the SOQL itself is wrong", all of which are fixed by looking up
 * the org's real schema. Captured from a live org: a bad column is INVALID_FIELD, a bad object is
 * INVALID_TYPE, a bad operator is INVALID_QUERY_FILTER_OPERATOR, bad syntax is MALFORMED_QUERY.
 */
const QUERY_ERROR_CODES: ReadonlySet<string> = new Set([
  'MALFORMED_QUERY',
  'INVALID_FIELD',
  'INVALID_TYPE',
  'INVALID_QUERY_FILTER_OPERATOR',
]);

/**
 * `errorCode` is the sf payload's `name` field. It is NOT optional decoration: sf puts the error
 * identifier there and nowhere else, so the `message` scans below never fire on a real payload —
 * they exist only for the raw-stderr path (execSfRaw), which has no structured code to read.
 */
export function detectSfError(message: string, exitCode: number, query?: string, errorCode?: string): Error {
  const lower = message.toLowerCase();
  const code = (errorCode ?? '').toUpperCase();
  const diagnostic = [code, message].join('\n');
  if (/request[_ -]?limit[_ -]?exceeded|rate limit|too many requests|\b429\b/i.test(diagnostic))
    return new SfProviderError(message, exitCode, 'rate_limited', retryAfterMsFromHeaders(message));
  if (/invalid_session_id|session expired|expired credentials|expired access token|invalid_grant/i.test(diagnostic))
    return new SfSessionExpiredError();
  if (/insufficient[_ ]access|permission denied|access denied|forbidden|\b403\b/i.test(diagnostic))
    return new SfProviderError(message, exitCode, 'permission_denied');
  if (
    /network|enotfound|econn(?:reset|refused)|etimedout|timed? out|failed to connect|could not connect|connection (?:refused|reset)/i.test(
      diagnostic,
    )
  )
    return new SfProviderError(message, exitCode, 'network');
  if (/no default org|no default environment|NoDefaultEnvError/i.test(diagnostic)) return new SfNoDefaultOrgError();
  if (/no orgs found|no authorization information|not authenticated|AuthInfoCreationError/i.test(diagnostic))
    return new SfAuthError();
  const isQueryError =
    QUERY_ERROR_CODES.has(code) ||
    lower.includes('malformed_query') ||
    lower.includes('invalid_field') ||
    GROUPING_REJECTION.test(message);
  if (isQueryError && query !== undefined) {
    return new SfQueryError(message, query);
  }
  return new SfExecError(message, exitCode);
}

export function parseSfJsonOutput(raw: string): SfJsonResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SfExecError('Failed to parse sf CLI JSON output', 1);
  }
  if (!parsed || typeof parsed !== 'object' || typeof (parsed as SfJsonResult).status !== 'number') {
    throw new SfExecError('Invalid sf CLI JSON response: numeric status is required', 1);
  }
  return parsed as SfJsonResult;
}

export interface SfExecApi {
  /** Decorators that change argv record the actual invocation at their transport boundary. */
  readonly recordsCommands?: boolean;
  exec(command: string, args: string[], options?: { signal?: AbortSignal; stdin?: string }): Promise<SfRawResult>;
}

export async function execSfJson(
  api: SfExecApi,
  args: string[],
  signal?: AbortSignal,
  query?: string,
): Promise<SfJsonResult> {
  const argv = [...args, '--json'];
  if (!api.recordsCommands) recordSalesforceCommand(argv);
  const active = signal && !signal.aborted ? signal : undefined;
  const result = redactSalesforceEchoes(await api.exec('sf', argv, { signal }), argv);
  active?.throwIfAborted();
  if (!result.stdout.trim() && result.exitCode !== 0) {
    throw detectSfError(result.stderr || 'Salesforce CLI returned no output', result.exitCode, query);
  }
  const parsed = parseSfJsonOutput(result.stdout);
  if (parsed.status !== 0 || result.exitCode !== 0) {
    throw detectSfError(
      [parsed.message, result.stderr].filter(Boolean).join('\n') ||
        `Salesforce command failed (${parsed.name ?? parsed.status})`,
      parsed.status || result.exitCode,
      query,
      parsed.name,
    );
  }
  return result.stderr ? { ...parsed, warnings: [...(parsed.warnings ?? []), result.stderr] } : parsed;
}

export async function execSfRaw(api: SfExecApi, args: string[], signal?: AbortSignal): Promise<SfRawResult> {
  if (!api.recordsCommands) recordSalesforceCommand(args);
  const active = signal && !signal.aborted ? signal : undefined;
  const result = redactSalesforceEchoes(await api.exec('sf', args, { signal }), args);
  active?.throwIfAborted();
  const queryIndex = args.indexOf('--query');
  const query = queryIndex >= 0 ? args[queryIndex + 1] : args.find((arg) => arg.startsWith('--query='))?.slice(8);
  let structured: SfJsonResult | undefined;
  try {
    structured = parseSfJsonOutput(result.stdout);
  } catch {
    /* Plain help and CLI output remain supported. */
  }
  if (structured && structured.status !== 0)
    throw detectSfError(
      [structured.message, result.stderr].filter(Boolean).join('\n') || 'Salesforce command failed',
      structured.status,
      query,
      structured.name,
    );
  if (result.exitCode !== 0) {
    if (args.includes('--json')) {
      let parsed: SfJsonResult | undefined;
      try {
        parsed = parseSfJsonOutput(result.stdout);
      } catch {
        /* Retain raw CLI diagnostics. */
      }
      if (parsed)
        throw detectSfError(parsed.message || result.stderr || result.stdout, result.exitCode, query, parsed.name);
    }
    throw detectSfError(result.stderr || result.stdout, result.exitCode, query);
  }
  return result;
}
