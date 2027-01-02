import { resolveProject } from '../glab/config';
import type { GlabExecApi } from '../glab/exec';
import { execGlabJson, GlabAuthError } from '../glab/exec';
import { formatIssueDetail } from '../glab/formatters';
import type { GlabIssue } from '../glab/types';
import glabIssueViewDescription from '../prompts/glab-issue-view.md' with { type: 'text' };
import { issueViewArgs } from './command-args';
import type { PluginHost, ToolUpdateCallback } from './plugin-host';
import { detectErrorType, errorResult, makeExecApi, textResult } from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createGlabIssueViewTool(pi: PluginHost, makeApi: (cwd: string) => GlabExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    issue: Type.Union([Type.Number(), Type.String()], { description: 'Issue IID number or full URL' }),
    project: Type.Optional(Type.String()),
    comments: Type.Optional(Type.Boolean({ default: true })),
  });

  return {
    name: 'glab_issue_view',
    label: 'GitLab Issue',
    description: glabIssueViewDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { issue: number | string; project?: string; comments?: boolean },
      signal: AbortSignal | undefined,
      _onUpdate: ToolUpdateCallback | undefined,
      ctx: { cwd: string },
    ) {
      const api = makeApi(ctx.cwd);
      const project = await resolveProject(params.project, ctx.cwd, signal);
      if (!project) {
        return errorResult('Select a GitLab.com project by path or use a checkout with a GitLab.com origin.', {
          errorType: 'setup_required',
        });
      }

      const args = issueViewArgs(params, project);

      try {
        const issue = await execGlabJson<GlabIssue>(api, args, signal);
        return textResult(formatIssueDetail(issue), {
          tool: 'glab_issue_view',
          issue,
          host: 'gitlab.com',
          project,
          commandArgs: args,
        });
      } catch (err) {
        if (err instanceof GlabAuthError)
          return errorResult((err as Error).message, { errorType: detectErrorType(err) });
        throw err;
      }
    },
  };
}
