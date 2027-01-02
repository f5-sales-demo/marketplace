import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { gitLabProjectFromRemote } from './glab/scope';
import { gitLabAccountProfile, gitLabPersonCollector } from './person';
import { presentTool as enrichTool } from './presentation';
import { gitLabSetup } from './setup';
import type { PluginHost } from './tools/plugin-host';
import { detectErrorType, errorResult, renderError } from './tools/shared';

interface IntegrationApi {
  integrations: {
    register<T>(definition: unknown): { get(signal?: AbortSignal): Promise<{ state: string; value?: T }> };
  };
}

function sanitizeHintField(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^\x20-\x7E]/g, '').slice(0, maxLen);
}

export { gitLabProjectFromRemote } from './glab/scope';
export { gitlabInstallArgv, retryAfterMsFromHeaders } from './setup';

export function withErrorType<T extends { execute: (...args: never[]) => Promise<unknown> }>(tool: T): T {
  const originalExecute = tool.execute.bind(tool) as (...args: unknown[]) => Promise<unknown>;
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      try {
        return await originalExecute(...args);
      } catch (err) {
        if (
          (args[2] as AbortSignal | undefined)?.aborted ||
          (err instanceof Error && err.message === 'Command was cancelled')
        )
          throw err;
        return errorResult(renderError(err), { errorType: detectErrorType(err) });
      }
    }) as T['execute'],
  };
}

type GitLabHost = PluginHost &
  IntegrationApi & {
    presentation: PresentationAPI;
    personProfile?: { registerCollector?(collector: ReturnType<typeof gitLabPersonCollector>): void };
    on: NonNullable<PluginHost['on']>;
  };

const factory = async (pi: GitLabHost) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('GitLab');
  const setup = gitLabSetup(pi);
  const collector = gitLabPersonCollector(setup.probe);
  const canonicalCollector = pi.personProfile?.registerCollector;
  pi.integrations.register({
    id: 'gitlab',
    name: 'GitLab',
    plugin: 'gitlab',
    kind: 'network',
    setup: setup.declaredPlan(),
    prepareSetup: setup.prepareSetup,
    probe: setup.probe,
    ...(canonicalCollector ? {} : { profile: gitLabAccountProfile }),
  });
  if (canonicalCollector) pi.personProfile?.registerCollector?.(collector);

  const glabAvailable = Boolean(Bun.which('glab', { PATH: process.env.PATH }));

  if (glabAvailable) {
    const { createGlabIssueListTool } = await import('./tools/glab-issue-list');
    const { createGlabIssueViewTool } = await import('./tools/glab-issue-view');
    const { createGlabProjectReadTool } = await import('./tools/glab-project-read');
    const { createGlabSearchTool } = await import('./tools/glab-search');
    const { createGlabHelpTool } = await import('./tools/glab-help');
    const { createGlabExecTool } = await import('./tools/glab-exec');
    pi.registerTool(presentTool(withErrorType(createGlabIssueListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGlabIssueViewTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGlabSearchTool(pi))));
    for (const resource of ['mr', 'pipeline'] as const) {
      for (const operation of ['list', 'view'] as const) {
        pi.registerTool(presentTool(withErrorType(createGlabProjectReadTool(pi, resource, operation))));
      }
    }
    pi.registerTool(presentTool(withErrorType(createGlabHelpTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGlabExecTool(pi))));
  }

  if (glabAvailable && typeof pi.on === 'function') {
    pi.on('before_agent_start', async (_event: unknown, ctx: { cwd: string }) => {
      try {
        const cwd = ctx?.cwd || process.cwd();
        const remoteResult = Bun.spawnSync(['git', 'config', '--get', 'remote.origin.url'], { cwd });
        if (remoteResult.exitCode !== 0) return;
        const project = gitLabProjectFromRemote(new TextDecoder().decode(remoteResult.stdout));
        if (!project) return;
        const branchResult = Bun.spawnSync(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd });
        const branch = branchResult.exitCode === 0 ? new TextDecoder().decode(branchResult.stdout).trim() : '';
        const lines = [
          `Project: ${sanitizeHintField(project)}`,
          branch ? `Branch: ${sanitizeHintField(branch)}` : '',
          `URL: https://gitlab.com/${sanitizeHintField(project)}`,
        ]
          .filter(Boolean)
          .join('\n');
        return { message: { customType: 'gitlab_hint', content: lines, display: false } };
      } catch {
        return;
      }
    });
  }

  pi.on('session_start', () => {
    if (!glabAvailable) pi.logger.debug('GitLab: glab CLI not found');
  });
};

export default factory;
