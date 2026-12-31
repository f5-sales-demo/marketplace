import type { ExtensionFactory } from '@f5-sales-demo/xcsh';
import { detectGhErrorType } from './gh/exec';
import { presentTool as enrichTool } from './presentation';
import {
  githubEmailProfile,
  githubSetupPlan,
  githubUserProfile,
  prepareGitHubSetup,
  probeGitHubEmails,
  probeGitHubUser,
} from './setup';
import { renderError, ToolAbortError } from './utils/tool-errors';

export { githubInstallArgv } from './setup';

interface IntegrationApi {
  integrations: {
    register(definition: unknown): { invalidate(): void };
  };
}

function githubRepoFromRemote(remote: string): string | undefined {
  const match = remote.trim().match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/i);
  return match?.[1];
}

function sanitizeHintField(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  // biome-ignore lint/suspicious/noControlCharactersInRegex: repository hints contain only printable ASCII
  return value.replace(/[^\x20-\x7E]/g, '').slice(0, maxLen);
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('GitHub');
  const integrations = (pi as typeof pi & IntegrationApi).integrations;
  const ghAvailable = Boolean(Bun.which('gh'));
  const account = integrations.register({
    id: 'github',
    name: 'GitHub',
    plugin: 'github',
    kind: 'network',
    probe: probeGitHubUser,
    profile: githubUserProfile,
  });
  integrations.register({
    id: 'github_email',
    name: 'GitHub associated email',
    plugin: 'github',
    kind: 'network',
    successTtlMs: 24 * 60 * 60_000,
    setup: githubSetupPlan(),
    prepareSetup: prepareGitHubSetup,
    async probe(signal?: AbortSignal) {
      const { value, ...status } = await probeGitHubUser(signal);
      if (!value) return status;
      // Setup may have replaced a credential that the separate account collector cached.
      account?.invalidate?.();
      return probeGitHubEmails(value.missingScopes, signal);
    },
    profile: githubEmailProfile,
  });

  // Only register tools when gh CLI is present
  if (ghAvailable) {
    // Inject typebox before importing tool classes (avoids @sinclair/typebox resolution failure in compiled binary)
    const ghModule = await import('./tools/gh');
    ghModule.setTypebox(pi.typebox);

    const {
      GhRepoViewTool,
      GhIssueViewTool,
      GhPrViewTool,
      GhPrDiffTool,
      GhPrCheckoutTool,
      GhPrPushTool,
      GhRunWatchTool,
      GhSearchIssuesTool,
      GhSearchPrsTool,
      GhHelpTool,
      GhExecTool,
    } = ghModule;

    // Each tool class has a createIf() that checks gh availability and returns
    // an instance with name/label/description/parameters/execute.
    // In the plugin we use a minimal session that gets cwd from the tool context.
    const sessionProxy = { cwd: process.cwd() };

    const toolClasses = [
      GhRepoViewTool,
      GhIssueViewTool,
      GhPrViewTool,
      GhPrDiffTool,
      GhPrCheckoutTool,
      GhPrPushTool,
      GhRunWatchTool,
      GhSearchIssuesTool,
      GhSearchPrsTool,
      GhHelpTool,
      GhExecTool,
    ] as const;

    for (const ToolClass of toolClasses) {
      const instance = ToolClass.createIf(sessionProxy);
      if (!instance) continue;
      type ToolInstance = NonNullable<typeof instance>;

      // Wrap the execute to inject cwd from the context argument
      // The heterogeneous tool-class tuple produces an intersection of every
      // input type at this dynamic registration boundary. Erase only that
      // boundary after each class has already type-checked its own execute
      // implementation and schema.
      const originalExecute = instance.execute.bind(instance) as (
        toolCallId: string,
        params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        onUpdate: unknown,
        ctx: { cwd: string },
      ) => ReturnType<ToolInstance['execute']>;

      pi.registerTool(
        presentTool({
          name: instance.name,
          label: instance.label,
          description: instance.description,
          parameters: instance.parameters,
          async execute(
            toolCallId: string,
            params: Record<string, unknown>,
            signal: AbortSignal | undefined,
            onUpdate: unknown,
            ctx: { cwd: string },
          ) {
            // Update session cwd from context
            sessionProxy.cwd = ctx?.cwd ?? process.cwd();
            try {
              // biome-ignore lint/suspicious/noExplicitAny: bridging xcsh internal types
              return await originalExecute(toolCallId, params, signal, onUpdate as any, ctx as any);
            } catch (err) {
              if (err instanceof ToolAbortError) throw err;
              return {
                content: [{ type: 'text' as const, text: renderError(err) }],
                isError: true,
                details: { errorType: detectGhErrorType(err) },
              };
            }
          },
        }),
      );
    }

    const { createGitHubWorkflowTools } = await import('./tools/github-workflow');
    for (const workflowTool of createGitHubWorkflowTools(pi.typebox, sessionProxy)) {
      const execute = workflowTool.execute.bind(workflowTool);
      pi.registerTool(
        presentTool({
          ...workflowTool,
          async execute(
            toolCallId: string,
            params: Record<string, unknown>,
            signal: AbortSignal | undefined,
            _onUpdate: unknown,
            ctx: { cwd: string },
          ) {
            sessionProxy.cwd = ctx?.cwd ?? process.cwd();
            try {
              return await execute(toolCallId, params, signal);
            } catch (err) {
              if (err instanceof ToolAbortError) throw err;
              return {
                content: [{ type: 'text' as const, text: renderError(err) }],
                isError: true,
                details: { errorType: detectGhErrorType(err) },
              };
            }
          },
        }),
      );
    }
  }

  // Context injection: provide repo info to agents
  if (ghAvailable && typeof pi.on === 'function') {
    pi.on('before_agent_start', async (_event: unknown, ctx: { cwd: string }) => {
      try {
        const cwd = ctx?.cwd || process.cwd();
        const remoteResult = Bun.spawnSync(['git', 'config', '--get', 'remote.origin.url'], { cwd });
        if (remoteResult.exitCode !== 0) return;
        const remote = new TextDecoder().decode(remoteResult.stdout).trim();
        const repo = githubRepoFromRemote(remote);
        if (!repo) return;
        const branchResult = Bun.spawnSync(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd });
        const branch = branchResult.exitCode === 0 ? new TextDecoder().decode(branchResult.stdout).trim() : '';
        const lines = [
          `Repo: ${sanitizeHintField(repo)}`,
          branch ? `Branch: ${sanitizeHintField(branch)}` : '',
          `URL: https://github.com/${sanitizeHintField(repo)}`,
        ]
          .filter(Boolean)
          .join('\n');
        if (!lines) return;
        return {
          message: { customType: 'github_hint', content: lines, display: false },
        };
      } catch {
        return;
      }
    });
  }

  // Session start never performs an authentication probe; status/profile consumers share the integration cache.
  pi.on('session_start', (_event: unknown, _ctx: { cwd: string }) => {
    if (!ghAvailable) {
      pi.logger.debug('GitHub: gh CLI not found');
    }
  });
};

export default factory;
