import sfExecDescription from '../prompts/sf-exec.md' with { type: 'text' };
import { type CommandCatalog, CommandValidationError } from '../sf/command-catalog';
import type { SfExecApi } from '../sf/exec';
import { redactSalesforceEchoes } from '../sf/sanitize';
import { createCommandCatalog, executeValidatedCommand } from '../sf/validated-command';
import type { PluginHost, ToolUpdateCallback } from './plugin-host';
import { findMutation } from './sf-exec-guard';
import { errorResult, hasControlChars, makeExecApi, textResult, withCommandEvidence } from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createSfExecTool(
  pi: PluginHost,
  makeApi: (cwd: string) => SfExecApi = makeExecApi,
  catalog?: CommandCatalog,
) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    args: Type.Array(Type.String({ description: 'Individual argument (do NOT include "sf")' }), {
      description: 'sf subcommand and flags as an array, e.g. ["org", "list", "--json"]',
    }),
  });

  return withCommandEvidence({
    name: 'sf_exec',
    label: 'Salesforce CLI Execute',
    description: sfExecDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { args: string[] },
      signal: AbortSignal | undefined,
      _onUpdate: ToolUpdateCallback | undefined,
      ctx: { cwd: string },
    ) {
      const base = { tool: 'sf_exec' as const };
      const args = params.args ?? [];
      if (args.length === 0) {
        return errorResult('Error: args array must not be empty.', base);
      }
      for (const a of args) {
        if (hasControlChars(a)) {
          return errorResult('Error: an argument contains a control character.', base);
        }
      }
      const mutation = findMutation(args);
      if (mutation.blocked) {
        return errorResult(
          `Error: ${mutation.reason}. sf_exec is read-only by default and only runs commands on its confirmed allowlist. Run write operations through an explicitly confirmed path, not sf_exec.`,
          base,
        );
      }

      const api = makeApi(ctx.cwd);
      let result: Awaited<ReturnType<typeof executeValidatedCommand>>;
      try {
        result = await executeValidatedCommand(catalog ?? createCommandCatalog(api), api, args, signal);
      } catch (error) {
        if (error instanceof CommandValidationError)
          return errorResult(redactSalesforceEchoes(error.message, args), {
            ...base,
            validation: { state: 'rejected', diagnostics: [redactSalesforceEchoes(error.message, args)] },
          });
        throw error;
      }
      return {
        ...textResult(result.stdout || '(no output)', { ...base, validation: { state: 'passed', diagnostics: [] } }),
        content: [
          { type: 'text' as const, text: result.stdout || '(no output)' },
          ...(result.stderr ? [{ type: 'text' as const, text: `CLI warnings:\n${result.stderr}` }] : []),
        ],
      };
    },
  });
}
