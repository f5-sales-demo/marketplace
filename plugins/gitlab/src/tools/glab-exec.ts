import { glabArgvEvidence } from '../glab/evidence';
import type { GlabExecApi } from '../glab/exec';
import { execGlab, GlabExecError } from '../glab/exec';
import { gitLabHost } from '../glab/scope';
import glabExecDescription from '../prompts/glab-exec.md' with { type: 'text' };
import { findMutation } from './glab-exec-guard';
import { bindRawGlabScope } from './glab-raw-scope';
import type { PluginHost, ToolUpdateCallback } from './plugin-host';
import { detectErrorType, errorResult, hasControlChars, makeExecApi, renderError, textResult } from './shared';

const GLAB_EXEC_MAX_OUTPUT = 50000;

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createGlabExecTool(pi: PluginHost, makeApi: (cwd: string) => GlabExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    args: Type.Array(Type.String({ description: 'Individual argument (do NOT include "glab")' }), {
      description: 'glab subcommand and flags as an array, e.g. ["issue", "list", "--output", "json"]',
    }),
  });

  return {
    name: 'glab_exec',
    label: 'GitLab CLI Execute',
    description: glabExecDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { args: string[] },
      signal: AbortSignal | undefined,
      _onUpdate: ToolUpdateCallback | undefined,
      ctx: { cwd: string },
    ) {
      const args = params.args ?? [];
      if (args.length === 0) {
        return errorResult('Error: args array must not be empty.', { tool: 'glab_exec' });
      }
      for (const a of args) {
        if (hasControlChars(a)) {
          return errorResult('Error: an argument contains a control character.', { tool: 'glab_exec' });
        }
      }
      const mutation = findMutation(args);
      if (mutation.blocked) {
        return errorResult(
          'Error: glab_exec accepts recognized read-only operations. Run writes through an explicitly confirmed path.',
          { tool: 'glab_exec' },
        );
      }

      const bound = await bindRawGlabScope(args, ctx.cwd, signal);
      const api = makeApi(bound.cwd);
      const commandArgs = glabArgvEvidence(bound.args).safe;
      let result: Awaited<ReturnType<typeof execGlab>>;
      try {
        result = await execGlab(api, bound.args, signal);
      } catch (error) {
        if (signal?.aborted || (error instanceof Error && error.message === 'Command was cancelled')) throw error;
        const failed = error instanceof GlabExecError ? error.result : undefined;
        return errorResult(renderError(error), {
          ...(failed?.stdout ? { fullOutput: failed.stdout, partial: true } : {}),
          ...(failed?.stderr ? { stderr: failed.stderr } : {}),
          tool: 'glab_exec',
          host: gitLabHost,
          commandArgs,
          errorType: detectErrorType(error),
        });
      }
      let out = result.stdout;
      const fullOutput = out;
      if (out.length > GLAB_EXEC_MAX_OUTPUT) {
        out = `${out.slice(0, GLAB_EXEC_MAX_OUTPUT)}\n\n[Output truncated]`;
      }
      return textResult(out, {
        tool: 'glab_exec',
        fullOutput,
        stderr: result.stderr,
        host: gitLabHost,
        commandArgs,
        modelPreviewTruncated: out !== fullOutput,
      });
    },
  };
}
