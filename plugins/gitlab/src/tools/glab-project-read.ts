import { resolveProject } from '../glab/config';
import { execGlabJson, type GlabExecApi, GlabExecError } from '../glab/exec';
import { gitLabHost } from '../glab/scope';
import type { PluginHost, ToolContext, ToolUpdateCallback } from './plugin-host';
import { detectErrorType, errorResult, makeExecApi, renderError, textResult } from './shared';

const resources = {
  mr: {
    endpoint: 'merge_requests',
    singular: 'merge request',
    plural: 'merge requests',
    idField: 'iid',
    list: { name: 'glab_mr_list' },
    view: { name: 'glab_mr_view' },
  },
  pipeline: {
    endpoint: 'pipelines',
    singular: 'pipeline',
    plural: 'pipelines',
    idField: 'id',
    list: { name: 'glab_pipeline_list' },
    view: { name: 'glab_pipeline_view' },
  },
} as const;

type Resource = keyof typeof resources;
type Operation = 'list' | 'view';
type Row = Record<string, unknown>;

function jsonRow(value: unknown, idField: string): value is Row {
  return Boolean(
    value && typeof value === 'object' && !Array.isArray(value) && Number.isSafeInteger((value as Row)[idField]),
  );
}

export function createGlabProjectReadTool(
  pi: PluginHost,
  resource: Resource,
  operation: Operation,
  makeApi: (cwd: string) => GlabExecApi = makeExecApi,
) {
  const { Type } = pi.typebox;
  const spec = resources[resource];
  const { name } = spec[operation];
  const projectParameter = Type.Optional(
    Type.String({ description: 'GitLab.com project path, such as group/subgroup/project.' }),
  );
  const parameters =
    operation === 'list'
      ? Type.Object({
          project: projectParameter,
          limit: Type.Optional(Type.Integer({ default: 30, minimum: 1, maximum: 300 })),
        })
      : Type.Object({
          project: projectParameter,
          id: Type.Integer({
            minimum: 1,
            description: resource === 'mr' ? 'Project merge request IID' : 'Pipeline ID',
          }),
        });

  return {
    name,
    label: `GitLab ${operation === 'list' ? spec.plural : spec.singular}`,
    description:
      (operation === 'list' ? `List GitLab.com ${spec.plural}` : `Read a GitLab.com ${spec.singular}`) +
      ' in an explicitly selected project or the project of the current checkout.',
    parameters,
    async execute(
      _toolCallId: string,
      input: { project?: string; id?: number; limit?: number },
      signal: AbortSignal | undefined,
      _onUpdate: ToolUpdateCallback | undefined,
      ctx: ToolContext,
    ) {
      const project = await resolveProject(input.project, ctx.cwd, signal);
      if (!project) {
        return errorResult('Select a GitLab.com project by path or use a checkout with a GitLab.com origin.', {
          tool: name,
          errorType: 'setup_required',
        });
      }
      const endpoint = `projects/${encodeURIComponent(project)}/${spec.endpoint}`;
      const api = makeApi(ctx.cwd);
      const commands: string[][] = [];
      const evidence = { tool: name, host: gitLabHost, project, commands };
      function read(path: string) {
        signal?.throwIfAborted();
        const args = ['api', path, '--hostname', gitLabHost];
        commands.push(args);
        return execGlabJson(api, args, signal);
      }
      if (operation === 'view') {
        if (!Number.isSafeInteger(input.id) || Number(input.id) < 1) {
          return errorResult(`Provide a positive integer ${spec.singular} ID.`, {
            ...evidence,
            errorType: 'scope_error',
          });
        }
        let value: unknown;
        try {
          value = await read(`${endpoint}/${input.id}`);
        } catch (error) {
          if (signal?.aborted || (error instanceof Error && error.message === 'Command was cancelled')) throw error;
          return errorResult(renderError(error), { ...evidence, errorType: detectErrorType(error) });
        }
        if (!jsonRow(value, spec.idField) || value[spec.idField] !== input.id) {
          throw new GlabExecError(`GitLab returned an unexpected ${spec.singular}.`);
        }
        const title = value.title ? ` ${value.title}` : '';
        return textResult(
          project +
            ' ' +
            spec.singular +
            ' #' +
            input.id +
            title +
            ' (' +
            (value.status ?? value.state ?? 'unknown') +
            ')',
          { ...evidence, record: value },
        );
      }

      const limit = input.limit ?? 30;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 300) {
        return errorResult('Provide a result limit between 1 and 300.', { ...evidence, errorType: 'scope_error' });
      }
      const perPage = Math.min(limit, 100);
      const records: Row[] = [];
      const warnings: string[] = [];
      let possiblyMore = false;
      let errorType: ReturnType<typeof detectErrorType> | undefined;
      for (let page = 1; records.length < limit; page++) {
        try {
          const data = await read(`${endpoint}?per_page=${perPage}&page=${page}`);
          if (!Array.isArray(data) || !data.every((item) => jsonRow(item, spec.idField))) {
            throw new GlabExecError(`GitLab returned an unexpected ${spec.singular} list.`);
          }
          possiblyMore = data.length >= perPage || records.length + data.length > limit;
          records.push(...data.slice(0, limit - records.length));
          if (data.length < perPage) break;
        } catch (error) {
          if (signal?.aborted || (error instanceof Error && error.message === 'Command was cancelled')) throw error;
          errorType = detectErrorType(error);
          if (!records.length) return errorResult(renderError(error), { ...evidence, errorType });
          warnings.push(`Page ${page} was unavailable. ${renderError(error)}`);
          break;
        }
      }
      const rows = records.map((item) =>
        [item[spec.idField], item.title ?? item.ref, item.status ?? item.state, item.web_url]
          .filter(Boolean)
          .join('  '),
      );
      return textResult(
        [
          `${project} on GitLab.com`,
          `${records.length} ${spec.plural} returned.`,
          ...rows,
          ...warnings,
          ...(possiblyMore ? ['Additional results may be available.'] : []),
        ].join('\n'),
        {
          ...evidence,
          records,
          limit,
          possiblyMore,
          partial: Boolean(errorType),
          warnings,
          ...(errorType ? { errorType } : {}),
        },
      );
    },
  };
}
