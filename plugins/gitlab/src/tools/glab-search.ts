import { resolveProject } from '../glab/config';
import type { GlabExecApi } from '../glab/exec';
import { execGlabJson, GlabAuthError, GlabExecError } from '../glab/exec';
import { formatIssueTable } from '../glab/formatters';
import { executeGraphQL, graphqlSearchArgs } from '../glab/graphql';
import { gitLabHost, gitLabRepoUrl } from '../glab/scope';
import type { GlabIssue, GraphQLIssueNode } from '../glab/types';
import glabSearchDescription from '../prompts/glab-search.md' with { type: 'text' };
import type { PluginHost, ToolUpdateCallback } from './plugin-host';
import { detectErrorType, errorResult, makeExecApi, renderError, textResult } from './shared';

/**
 * `makeApi` is injected by tests so a validation case can assert what the tool lets
 * through without spawning the real CLI.
 */
export function createGlabSearchTool(pi: PluginHost, makeApi: (cwd: string) => GlabExecApi = makeExecApi) {
  const { Type } = pi.typebox;

  const parameters = Type.Object({
    query: Type.String({ description: 'Search text to find across issue titles, descriptions, labels, and comments' }),
    project: Type.Optional(Type.String()),
    state: Type.Optional(
      Type.Union([Type.Literal('opened'), Type.Literal('closed'), Type.Literal('all')], {
        description: 'Filter by issue state',
      }),
    ),
    labels: Type.Optional(Type.Array(Type.String())),
    limit: Type.Optional(Type.Number({ default: 20, maximum: 100 })),
  });

  return {
    name: 'glab_search',
    label: 'GitLab Search',
    description: glabSearchDescription,
    parameters,
    async execute(
      _toolCallId: string,
      params: { query: string; project?: string; state?: string; labels?: string[]; limit?: number },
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

      const limit = Math.min(params.limit ?? 20, 100);
      let issues: GlabIssue[] = [];
      let restSucceeded = false;
      let graphqlSucceeded = false;
      const warnings: string[] = [];
      const graphqlArgs = graphqlSearchArgs(project, params.query, limit, params.state);
      let failure: unknown;

      const restArgs = [
        'issue',
        'list',
        '--output',
        'json',
        '--repo',
        gitLabRepoUrl(project),
        '--search',
        params.query,
        '--per-page',
        String(limit),
      ];
      if (params.state === 'closed') restArgs.push('--closed');
      else if (params.state === 'all') restArgs.push('--all');
      if (params.labels?.length) restArgs.push('--label', params.labels.join(','));

      try {
        const rows = await execGlabJson<GlabIssue[]>(api, restArgs, signal);
        if (!Array.isArray(rows)) throw new GlabExecError('GitLab REST did not return an issue list.');
        issues = rows;
        restSucceeded = true;
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err instanceof GlabAuthError)
          return errorResult((err as Error).message, { errorType: detectErrorType(err) });
        failure = err;
        warnings.push('REST issue search unavailable; returned evidence may be incomplete.');
      }

      let graphqlNodes: GraphQLIssueNode[] = [];
      try {
        const graphql = await executeGraphQL(api, graphqlArgs, signal);
        graphqlNodes = graphql.nodes;
        graphqlSucceeded = true;
        if (graphql.partial) warnings.push('GraphQL reported errors alongside its returned project issues.');
      } catch (err) {
        if (signal?.aborted) throw err;
        failure ??= err;
        warnings.push('GraphQL comment search unavailable; returned evidence covers REST only.');
      }
      if (!restSucceeded && !graphqlSucceeded)
        return errorResult(`GitLab search sources failed. ${renderError(failure)}`, {
          tool: 'glab_search',
          errorType: detectErrorType(failure),
          host: gitLabHost,
          project,
          commands: [restArgs, graphqlArgs],
        });

      if (graphqlNodes.length > 0) {
        const seenIids = new Set(issues.map((i) => i.iid));
        for (const node of graphqlNodes) {
          const iid = parseInt(node.iid, 10);
          if (seenIids.has(iid)) continue;
          seenIids.add(iid);
          const lowerQuery = params.query.toLowerCase();
          const inTitle = node.title.toLowerCase().includes(lowerQuery);
          const inComments = node.notes.nodes.some((n) => n.body.toLowerCase().includes(lowerQuery));
          const matchesLabels = params.labels?.every((label) => node.labels.nodes.some(({ title }) => title === label));
          if ((inTitle || inComments) && matchesLabels !== false) {
            issues.push({
              id: iid,
              iid,
              title: node.title,
              description: '',
              state: ['open', 'opened'].includes(node.state.toLowerCase()) ? 'opened' : 'closed',
              labels: node.labels.nodes.map((l) => l.title),
              assignees: node.assignees.nodes.map((a) => ({ username: a.username, name: a.username })),
              author: { username: '', name: '' },
              milestone: null,
              created_at: node.updatedAt,
              updated_at: node.updatedAt,
              web_url: `https://gitlab.com/${project}/-/issues/${iid}`,
              references: { full: `${project}#${iid}` },
              issue_type: 'issue',
            });
          }
        }
      }

      if (issues.length > limit) warnings.push('Combined sources exceeded the requested result limit.');
      const items = issues.slice(0, limit);
      return textResult(formatIssueTable(items), {
        tool: 'glab_search',
        partial: warnings.length > 0,
        warnings,
        sources: { rest: restSucceeded, graphql: graphqlSucceeded },
        items,
        total: items.length,
        host: gitLabHost,
        limit,
        commands: [restArgs, graphqlArgs],
        project,
        query: params.query,
      });
    },
  };
}
