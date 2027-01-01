import { sanitizeAzureArgv, sanitizeAzureOutput, sanitizeAzureText } from '../az/evidence';
import { type AzExecApi, detectAzError } from '../az/exec';
import type { PluginInterface } from '../az/types';
import azExecDescription from '../prompts/az-exec.md' with { type: 'text' };
import { RESOURCE_GRAPH_ENV } from './az-resource-graph-query';
import { detectErrorType, errorResult, makeExecApi, textResult } from './shared';

const MAX_OUTPUT_LENGTH = 50000;

// `az` is spawned argv-style (Bun.spawn(['az', ...args])) with NO shell, so shell
// metacharacters are inert — the argv boundary is the real command-injection control
// (per OWASP / CISA guidance). We therefore do NOT filter shell metacharacters, which
// would only break valid Azure CLI `--query` (JMESPath) syntax such as `||`, backtick
// literals, and pipes. The one genuine hygiene concern is a NUL/control byte, which
// malforms an execve argv.
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentionally matching control bytes for argv hygiene
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

export function hasControlChars(arg: string): boolean {
  return CONTROL_CHAR_PATTERN.test(arg);
}

export function hasResourceGraphQueryFlagMisuse(args: string[]): boolean {
  const graphIndex = args.findIndex((arg, index) => arg === 'graph' && args[index + 1] === 'query');
  if (
    graphIndex < 0 ||
    args.some(
      (arg) => arg === '-q' || arg.startsWith('-q=') || arg === '--graph-query' || arg.startsWith('--graph-query='),
    )
  ) {
    return false;
  }
  const queryIndex = args.indexOf('--query');
  const inlineQuery = args.find((arg) => arg.startsWith('--query='))?.slice('--query='.length);
  const candidate = queryIndex >= 0 ? args[queryIndex + 1] : inlineQuery;
  if (!candidate) return false;
  return /\b(?:Resources|ResourceContainers)\b[\s\S]*\|[\s\S]*\b(?:where|project|extend|summarize|take|limit|join)\b|=~/i.test(
    candidate,
  );
}

// Read-only-by-default guardrail. `az` verbs are conventional; we block clearly
// mutating verbs so writes must go through an explicit, confirmed path (the
// cli-operator agent). Reads (list*, show, get*, check*, ...) pass by default.
export const MUTATING_VERBS: ReadonlySet<string> = new Set([
  'create',
  'new',
  'delete',
  'remove',
  'purge',
  'update',
  'set',
  'add',
  'start',
  'stop',
  'restart',
  'deallocate',
  'redeploy',
  'reset',
  'regenerate',
  'renew',
  'rotate',
  'move',
  'invoke',
  'execute',
  'enable',
  'disable',
  'attach',
  'detach',
  'approve',
  'reject',
  'cancel',
  'revoke',
  'grant',
  'assign',
  'unassign',
  'lock',
  'unlock',
  'register',
  'unregister',
  'scale',
  'migrate',
  'failover',
  'restore',
  'deploy',
  'install',
  'uninstall',
  'upgrade',
  'publish',
  'import',
  'upload',
  'activate',
  'deactivate',
  'associate',
  'disassociate',
  'generate',
]);

// Every argument that is not itself a flag. We deliberately do NOT try to exclude
// "flag values" (the `foo` in `-n foo`): telling value-taking flags apart from
// boolean switches (`--debug`, `--yes`, ...) without the full az grammar is
// error-prone, and any mistake lets a destructive verb slip through a switch
// (e.g. `group --debug delete`) or a leading global flag
// (e.g. `--subscription X group delete`). For a read-only *security* guardrail we
// fail safe and treat every non-flag token as a candidate verb.
export function getPositionals(args: string[]): string[] {
  return args.filter((arg) => !arg.startsWith('-'));
}

// The command verb, for display only: the last positional token before the first
// flag (e.g. `network routeserver peering list-learned-routes -g rg`
// -> `list-learned-routes`).
export function findVerb(args: string[]): string | null {
  let verb: string | null = null;
  for (const arg of args) {
    if (arg.startsWith('-')) break;
    verb = arg;
  }
  return verb;
}

// Mutating if ANY non-flag token is a mutating verb, regardless of position.
// Fail-safe: a flag value that happens to equal a verb (e.g. a resource literally
// named "delete") is blocked rather than risk a destructive false negative — a
// safe, rare failure that JMESPath `--query` values never trigger.
export function findMutatingVerb(args: string[]): string | null {
  return getPositionals(args).find((tok) => MUTATING_VERBS.has(tok)) ?? null;
}

export function isMutating(args: string[]): boolean {
  return findMutatingVerb(args) !== null;
}

// Default to JSON for machine-readable output, but respect a caller-supplied
// --output / -o so `-o table` and `-o tsv` work instead of being overridden.
export function buildAzArgs(args: string[]): string[] {
  const hasOutput = args.some(
    (a) => a === '--output' || a === '-o' || a.startsWith('--output=') || a.startsWith('-o='),
  );
  return hasOutput ? [...args] : [...args, '--output', 'json'];
}

/**
 * `makeApi` exists so a validation test can assert what the tool lets through without
 * spawning the real `az`. Two of them did, which made the suite depend on whether the CLI
 * was installed and how long it took to answer.
 */
export function createAzExecTool(pi: PluginInterface, makeApi: (cwd: string) => AzExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    args: Type.Array(Type.String({ description: 'Individual argument (do NOT include "az" itself)' }), {
      description: 'Command arguments as array, e.g. ["webapp", "list", "--resource-group", "myRG"]',
    }),
  });

  return {
    name: 'az_exec',
    label: 'Azure CLI Execute',
    description: azExecDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { args: string[] },
      signal: AbortSignal | undefined,
      _onUpdate: unknown,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'az_exec' as const };

      if (!params.args || params.args.length === 0) {
        return errorResult('Error: args array must not be empty. Provide az subcommand and flags.', base);
      }

      for (const arg of params.args) {
        if (hasControlChars(arg)) {
          return errorResult('Error: an argument contains a control character and cannot be passed to az.', base);
        }
      }

      if (hasResourceGraphQueryFlagMisuse(params.args)) {
        return errorResult(
          'Error: Resource Graph KQL must use -q/--graph-query. Global --query is reserved for JMESPath output projection; use az_resource_graph_query for typed execution.',
          base,
        );
      }

      const mutatingVerb = findMutatingVerb(params.args);
      if (mutatingVerb !== null) {
        return errorResult(
          `Error: "${mutatingVerb}" is a mutating operation. az_exec is read-only by default. ` +
            'Run write/destructive operations through an explicitly confirmed path (delegate to the ' +
            'azure:cli-operator agent) rather than az_exec.',
          base,
        );
      }

      const api = makeApi(ctx.cwd);
      const args = buildAzArgs(params.args);
      const command = sanitizeAzureArgv(['az', ...args]);

      try {
        const result = await api.exec('az', args, { signal, env: RESOURCE_GRAPH_ENV });
        if (result.exitCode !== 0) {
          const error = detectAzError(result.stderr || result.stdout, result.exitCode);
          return errorResult(`az command failed (exit ${result.exitCode}): ${error.message}`, {
            ...base,
            command,
            errorType: detectErrorType(error),
            ...(result.stdout && result.stderr ? { fullOutput: sanitizeAzureOutput(result.stdout) } : {}),
          });
        }
        const fullOutput = sanitizeAzureOutput(result.stdout);
        const stderr = sanitizeAzureOutput(result.stderr).trim();
        let output = fullOutput;
        if (output.length > MAX_OUTPUT_LENGTH) {
          output = `${output.slice(0, MAX_OUTPUT_LENGTH)}\n\n[Output truncated at ${MAX_OUTPUT_LENGTH} characters]`;
        }
        return textResult(output, {
          ...base,
          command,
          fullOutput,
          ...(stderr ? { stderr } : {}),
          modelPreviewTruncated: output !== fullOutput,
        });
      } catch (err) {
        return errorResult(`Error: ${sanitizeAzureText(err instanceof Error ? err.message : String(err))}`, {
          ...base,
          command,
          errorType: detectErrorType(err),
        });
      }
    },
  };
}
