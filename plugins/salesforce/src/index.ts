import { realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { createPinnedExecApi, prepareSalesforceConfiguration } from './configuration';
import { mapSalesforceToProfile } from './context/profile-mapper';
import type { SalesforceContext, UserProfile } from './context/salesforce-context';
import { prepareLoginUrl } from './login-url';
import { presentTool } from './presentation';
import { type PresentationContext, sessionSymbols } from './presentation/icons';
import { type Catalog, CommandCatalog, parseCommand } from './sf/command-catalog';
import { recordSalesforceCommand } from './sf/command-evidence';
import { commandGuidance, ROUTING_GUIDE } from './sf/command-guidance';
import { SfAuthError, SfNoDefaultOrgError, SfProviderError, SfSessionExpiredError } from './sf/exec';
import { sanitize } from './sf/sanitize';
import type { PluginHost } from './tools/plugin-host';
import type { SfToolDetails } from './tools/shared';
import { detectErrorType, errorResult, makeExecApi, renderError } from './tools/shared';

interface IntegrationApi {
  integrations: {
    register<T>(definition: unknown): { get(signal?: AbortSignal): Promise<{ state: string; value?: T }> };
  };
}

export { retryAfterMsFromHeaders } from './sf/exec';

export function withErrorType<T extends { name?: string; execute: (...args: never[]) => Promise<unknown> }>(
  tool: T,
): T {
  const originalExecute = tool.execute.bind(tool) as (...args: unknown[]) => Promise<unknown>;
  const toolName = tool.name as SfToolDetails['tool'];
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      const signal = args[2] instanceof AbortSignal && !args[2].aborted ? args[2] : undefined;
      try {
        return await originalExecute(...args);
      } catch (err) {
        signal?.throwIfAborted();
        if (err instanceof Error && (err.name === 'AbortError' || err.name === 'ToolAbortError')) throw err;
        return errorResult(sanitize(renderError(err)), { tool: toolName, errorType: detectErrorType(err) });
      }
    }) as T['execute'],
  };
}

/** Required injected services; plugins carry no runtime import of the agent package. */
interface CanonicalExtensionAPI extends PluginHost {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  host: { findExecutable(name: string): string | undefined };
  software: {
    prepareSetup(
      recipe: typeof softwareRecipe,
      plan: Omit<typeof providerSetup, 'steps'> & {
        readonly steps: readonly {
          readonly kind: 'login';
          readonly argv: readonly string[];
          readonly timeoutMs: number;
          readonly stdin: 'inherit';
          readonly isSatisfied?: (signal?: AbortSignal) => Promise<boolean>;
        }[];
      },
      signal?: AbortSignal,
    ): Promise<{ readonly validate?: (signal?: AbortSignal) => Promise<void>; readonly notes?: readonly string[] }>;
  };
  integrations: IntegrationApi['integrations'];
  personProfile: {
    get(): Promise<{ facts: UserProfile }>;
    registerCollector?(collector: {
      id: string;
      name: string;
      timeoutMs: number;
      available(signal?: AbortSignal): Promise<boolean>;
      collect(signal?: AbortSignal): Promise<unknown>;
    }): void;
  };
  exec(
    command: string,
    args: string[],
    options?: { signal?: AbortSignal; timeout?: number },
  ): Promise<{ stdout: string; stderr: string; code: number }>;
  setLabel(label: string): void;
  registerTool(tool: unknown): void;
  on(event: string, handler: (...args: never[]) => unknown): void;
  logger: { debug(message: string): void };
}

const HUMAN_SALESFORCE_USER_TYPES = new Set([
  'standard',
  'powerpartner',
  'partnercommunity',
  'customerportal',
  'customercommunity',
  'cspliteportal',
  'cspuser',
  'highvolumeportal',
]);
const SERVICE_SALESFORCE_USER_TYPES = new Set([
  'automatedprocess',
  'integrationuser',
  'salesforceintegration',
  'system',
  'guest',
]);
function salesforceProfile(value: SalesforceContext) {
  const userType = value.userType?.toLowerCase() ?? '';
  const principalType = HUMAN_SALESFORCE_USER_TYPES.has(userType)
    ? 'user'
    : SERVICE_SALESFORCE_USER_TYPES.has(userType)
      ? 'service'
      : 'unknown';
  return {
    facts: {
      ...(principalType === 'user' ? mapSalesforceToProfile(value) : {}),
      ...(principalType === 'user' ? { identifiers: { salesforceId: value.userId } } : {}),
      accounts: [
        {
          provider: 'salesforce',
          identifier: value.userId,
          principalType,
          accountId: value.orgId,
          username: value.username,
        },
      ],
    },
    observations: [],
  };
}

const SALESFORCE_REQUEST =
  /\b(?:salesforce|sf_(?:query|describe|org_display|pipeline_report|help|exec|create_record|update_record)|soql|sosl)\b/i;
const PIPELINE_REQUEST =
  /\bsf_pipeline_report\b|\bsalesforce\b.*\b(?:pipeline|forecast)\b|\b(?:my|our|sales|opportunity) (?:open )?pipeline\b/i;
const COMMAND_GUIDANCE_REQUEST =
  /\bsf_exec\b|\bsalesforce cli\b|\bsf (?:data|org|apex|sobject|schema|limits|api|version|commands|which|info)\b/i;

const softwareRecipe = {
  id: 'salesforce',
  executable: 'sf',
  versionArgs: ['--version'],
  brew: {
    package: 'sf',
  },
  archive: {
    manifestUrl:
      'https://developer.salesforce.com/media/salesforce-cli/sf/channels/stable/sf-linux-{arch}-buildmanifest',
    baseDir: 'sf',
    executable: 'bin/sf',
  },
};
const providerSetup = {
  pluginDependencies: [],
  requiredEnvironment: [],
  profileFields: ['accounts', 'identifiers', 'manager', 'partner', 'territories', 'role'],
  steps: [
    {
      kind: 'login',
      argv: ['sf', 'org', 'login', 'web', '--set-default'],
      timeoutMs: 300_000,
      stdin: 'inherit',
    },
  ],
  verification: [{ argv: ['sf', 'org', 'display', '--json'], timeoutMs: 30_000 }],
} as const;
const factory = async (pi: CanonicalExtensionAPI) => {
  const symbols = sessionSymbols();
  if (!pi.host || !pi.software)
    throw new Error('Salesforce plugin requires xcsh 25.2.0 or later with reviewed integration configuration');
  if (!pi.personProfile || typeof pi.personProfile.get !== 'function') {
    throw new Error('Salesforce plugin requires the xcsh personProfile API');
  }
  const { configurePersonProfile, configureSalesforceContext, configureSalesforceExecutor, seedSalesforceContext } =
    await import('./context/salesforce-context');
  configureSalesforceExecutor(async (args, signal) => {
    const result = await pi.exec(pi.host.findExecutable('sf') ?? 'sf', [...args], { signal, timeout: 30_000 });
    return { ...result, exitCode: result.code };
  });
  configurePersonProfile(async () => (await pi.personProfile.get()).facts);
  pi.setLabel('Salesforce');

  async function probe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!pi.host.findExecutable('sf')) return { state: 'setup_required', reason: 'cli_missing' } as const;
    try {
      const value = await seedSalesforceContext(signal);
      return value ? ({ state: 'ready', value } as const) : ({ state: 'error', reason: 'invalid_response' } as const);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof SfProviderError) {
        if (error.kind === 'rate_limited')
          return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: error.retryAfterMs } as const;
        return { state: 'unavailable', reason: error.kind } as const;
      }
      if (error instanceof Error && error.name === 'TimeoutError')
        return { state: 'unavailable', reason: 'network' } as const;
      if (error instanceof SfSessionExpiredError) return { state: 'setup_required', reason: 'expired' } as const;
      if (error instanceof SfAuthError || error instanceof SfNoDefaultOrgError)
        return { state: 'setup_required', reason: 'not_authenticated' } as const;
      return { state: 'error', reason: 'invalid_response' } as const;
    }
  }
  const collector = pi.personProfile.registerCollector;
  const integration = pi.integrations.register<SalesforceContext>({
    id: 'salesforce',
    name: 'Salesforce',
    plugin: 'salesforce',
    kind: 'network',
    setup: providerSetup,
    async prepareSetup(signal?: AbortSignal) {
      const status = await probe(signal);
      if (status.state === 'ready') return { ...providerSetup, steps: [] };
      if (status.state !== 'setup_required')
        throw new Error(
          `Salesforce authentication could not be verified (${status.reason}). Check plugin status and retry.`,
        );
      const login = await prepareLoginUrl(
        {
          environment: () => process.env.SF_ORG_INSTANCE_URL,
          executable: () => pi.host.findExecutable('sf'),
          exec: (command, args, options) => pi.exec(command, args, options),
        },
        signal,
      );
      const plan = {
        ...providerSetup,
        steps: providerSetup.steps.map((step) => ({
          ...step,
          argv: [...step.argv, '--instance-url', login.url],
          async isSatisfied(currentSignal?: AbortSignal) {
            const current = await probe(currentSignal);
            if (current.state === 'ready') return true;
            if (current.state !== 'setup_required' || current.reason === 'cli_missing')
              throw new Error(
                `Salesforce authentication could not be verified (${current.reason}). Review setup again.`,
              );
            await login.validate(currentSignal);
            return false;
          },
        })),
      };
      const prepared = await pi.software.prepareSetup(softwareRecipe, plan, signal);
      return {
        ...prepared,
        notes: [...(prepared.notes ?? []), `Salesforce login URL: ${login.url}`],
        validate: async (currentSignal?: AbortSignal) => {
          await prepared.validate?.(currentSignal);
          await login.validate(currentSignal);
        },
      };
    },
    async prepareConfiguration(signal?: AbortSignal) {
      return prepareSalesforceConfiguration(
        {
          exec: async (_command, args, options) => {
            const result = await pi.exec(pi.host.findExecutable('sf') ?? 'sf', args, {
              signal: options?.signal,
              timeout: 30_000,
            });
            return { ...result, exitCode: result.code };
          },
        },
        undefined,
        signal,
      );
    },
    probe,
    ...(collector ? {} : { profile: salesforceProfile }),
  });
  if (collector) {
    pi.personProfile.registerCollector?.({
      id: 'salesforce',
      name: 'Salesforce',
      timeoutMs: 30_000,
      available: async () => true,
      async collect(signal) {
        const result = await probe(signal);
        if (result.state === 'ready') return { ...salesforceProfile(result.value), sourceState: { state: 'ready' } };
        return { facts: {}, observations: [], sourceState: { state: result.state, reason: result.reason } };
      },
    });
  }

  configureSalesforceContext(async () => {
    const snapshot = await integration.get();
    return snapshot.state === 'ready' ? (snapshot.value ?? null) : null;
  });

  const catalog = new CommandCatalog({
    executable: () => pi.host.findExecutable('sf'),
    exec: async (path, args, signal) => {
      recordSalesforceCommand(args);
      const result = await pi.exec(path, args, { signal, timeout: 30_000 });
      return { stdout: result.stdout, exitCode: result.code };
    },
  });
  let request = '';
  let recent: string[] = [];
  let definitions: Catalog | undefined;
  let catalogRequested = false;
  let salesforceUsed = false;
  let shutdownWrites: (() => void) | undefined;
  let sfAvailable = false;
  try {
    sfAvailable = Boolean(pi.host.findExecutable('sf'));
  } catch {}

  if (sfAvailable) {
    const pinnedApi = (cwd: string) => createPinnedExecApi(makeExecApi(cwd, pi.host.findExecutable));
    const { createSfQueryTool } = await import('./tools/sf-query');
    const { createSfOrgDisplayTool } = await import('./tools/sf-org-display');
    const { createSfPipelineReportTool } = await import('./tools/sf-pipeline-report');
    const { createSfHelpTool } = await import('./tools/sf-help');
    const { createSfExecTool } = await import('./tools/sf-exec');
    const { createSfDescribeTool } = await import('./tools/sf-describe');
    const { createSfWriteTools } = await import('./tools/sf-write');
    const writes = createSfWriteTools(pi, (cwd) => {
      const executable = pi.host.findExecutable('sf');
      if (!executable || !isAbsolute(executable)) throw new Error('Salesforce CLI executable unavailable');
      const pinned = realpathSync(executable);
      return makeExecApi(cwd, () => pinned);
    });
    for (const tool of [
      createSfQueryTool(pi, pinnedApi),
      createSfDescribeTool(pi, pinnedApi),
      createSfOrgDisplayTool(pi, (cwd) => makeExecApi(cwd, pi.host.findExecutable)),
      createSfPipelineReportTool(pi, (cwd) => makeExecApi(cwd, pi.host.findExecutable)),
      createSfHelpTool(pi, (cwd) => makeExecApi(cwd, pi.host.findExecutable)),
      createSfExecTool(pi, (cwd) => makeExecApi(cwd, pi.host.findExecutable), catalog),
    ])
      pi.registerTool(presentTool(withErrorType(tool), pi.presentation, symbols.resolve));
    for (const tool of [writes.create, writes.update])
      pi.registerTool(presentTool(tool, pi.presentation, symbols.resolve));
    shutdownWrites = writes.shutdown;

    pi.on('before_agent_start', (event: { prompt: string }) => {
      request = event.prompt;
      definitions = undefined;
      catalogRequested = false;
      salesforceUsed = false;
    });
    pi.on('tool_result', (event: { toolName: string; input?: { args?: string[] } }) => {
      let id = (
        {
          sf_query: 'data:query',
          sf_describe: 'sobject:describe',
          sf_org_display: 'org:list',
          sf_pipeline_report: 'data:query',
        } as Record<string, string>
      )[event.toolName];
      if (event.toolName === 'sf_exec' && definitions && event.input?.args) {
        try {
          id = parseCommand(definitions, event.input.args).command.id;
        } catch {
          id = '';
        }
      }
      // Store only known command identities, never query text, headers or org arguments.
      salesforceUsed ||=
        Boolean(id) || ['sf_help', 'sf_exec', 'sf_create_record', 'sf_update_record'].includes(event.toolName);
      if (id) recent = [id, ...recent.filter((x) => x !== id)].slice(0, 4);
    });
    pi.on('context', async (event: { messages: { role: string; customType?: string }[] }) => {
      const messages = event.messages.filter(
        (message) => !['salesforce_command_guidance', 'salesforce_hint'].includes(message.customType ?? ''),
      );
      const needsCatalog = COMMAND_GUIDANCE_REQUEST.test(request) && !/\bsf_help\b|\bsf help\b/i.test(request);
      if (!salesforceUsed && !needsCatalog && !SALESFORCE_REQUEST.test(request) && !PIPELINE_REQUEST.test(request))
        return messages.length === event.messages.length ? undefined : { messages };

      if (needsCatalog && !catalogRequested) {
        catalogRequested = true;
        definitions = await catalog.get().catch(() => undefined);
      }
      let guidance = ROUTING_GUIDE;
      if (definitions) guidance = commandGuidance(definitions, request, recent);
      else if (catalogRequested) {
        guidance +=
          '\nInstalled metadata is unavailable; sf_exec fails closed. Typed tools and explicit sf_help remain available.';
      }
      return {
        messages: [
          ...messages,
          {
            role: 'custom',
            customType: 'salesforce_command_guidance',
            content: guidance,
            display: false,
            timestamp: Date.now(),
          },
        ],
      };
    });
  }

  if (!sfAvailable) {
    pi.on('context', (event: { messages: { customType?: string }[] }) => {
      const messages = event.messages.filter((message) => message.customType !== 'salesforce_hint');
      if (messages.length !== event.messages.length) return { messages };
    });
  }

  pi.on('session_shutdown', () => {
    shutdownWrites?.();
    symbols.clear();
    catalog.clear();
    request = '';
    recent = [];
    definitions = undefined;
    catalogRequested = false;
    salesforceUsed = false;
  });
  pi.on('session_start', (_event: unknown, ctx: PresentationContext) => {
    symbols.bind(ctx);
    if (!sfAvailable) pi.logger.debug('Salesforce: sf CLI not found');
  });
};

export default factory;
