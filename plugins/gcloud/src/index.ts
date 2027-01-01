import type { ExtensionFactory } from '@f5-sales-demo/xcsh';
import { presentTool as enrichTool } from './presentation';
import { detectErrorType, errorResult, renderError } from './tools/shared';

interface GcloudContext {
  account: string;
  project?: string;
  region?: string;
  zone?: string;
}

interface GcloudIntegrationApi {
  integrations: {
    register<T>(definition: unknown): {
      get(signal?: AbortSignal): Promise<{ state: string; value?: T }>;
    };
  };
}

function sanitizeHintField(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[^\x20-\x7E]/g, '').slice(0, maxLen);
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

export function gcloudInstallArgv(platform = process.platform): string[] {
  if (platform === 'darwin') return ['brew', 'install', '--cask', 'google-cloud-sdk'];
  if (platform === 'win32') return ['winget', 'install', '--exact', '--id', 'Google.CloudSDK'];
  return [
    'sudo',
    '-n',
    'env',
    'DEBIAN_FRONTEND=noninteractive',
    'NEEDRESTART_MODE=l',
    'apt-get',
    '-o',
    'DPkg::Lock::Timeout=120',
    'install',
    '--yes',
    'google-cloud-cli',
  ];
}

/**
 * Wrap a factory tool so any error that still propagates out of its execute()
 * is converted into a structured error result carrying details.errorType.
 *
 * The per-tool handlers already catch gcloud errors and return a friendly
 * errorResult (a normal result); those never reach this wrapper. A genuine
 * cancellation (AbortError / ToolAbortError) is re-thrown so the agent loop
 * can distinguish user cancellation from a real tool failure.
 */
export function withErrorType<T extends { name: string; execute: (...args: never[]) => Promise<unknown> }>(tool: T): T {
  const originalExecute = tool.execute.bind(tool) as (...args: unknown[]) => Promise<unknown>;
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      try {
        return await originalExecute(...args);
      } catch (err) {
        const name = (err as { name?: string } | null | undefined)?.name;
        if (name === 'AbortError' || name === 'ToolAbortError') throw err;
        return errorResult(renderError(err), { tool: tool.name, errorType: detectErrorType(err) });
      }
    }) as T['execute'],
  };
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('GCloud');
  async function probe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const executable = Bun.which('gcloud', { PATH: process.env.PATH });
    if (!executable) return { state: 'setup_required', reason: 'cli_missing' };
    const deadline = AbortSignal.timeout(30_000);
    const probeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const auth = await pi.exec(executable, ['auth', 'list', '--filter=status:ACTIVE', '--format=json'], {
      signal: probeSignal,
    });
    signal?.throwIfAborted();
    if (deadline.aborted) return { state: 'unavailable', reason: 'network' };
    if (auth.code !== 0) {
      const rawError = auth.stderr;
      if (/rate limit|too many requests|resource_exhausted|429/i.test(rawError))
        return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(rawError) };
      return { state: 'setup_required', reason: 'not_authenticated' };
    }
    try {
      const accounts = JSON.parse(auth.stdout) as Array<{ account?: string }>;
      const account = accounts[0]?.account;
      if (!account) return { state: 'setup_required', reason: 'not_authenticated' };
      const configResult = await pi.exec(executable, ['config', 'list', '--format=json'], { signal: probeSignal });
      signal?.throwIfAborted();
      if (deadline.aborted) return { state: 'unavailable', reason: 'network' };
      if (configResult.code !== 0) {
        const rawError = configResult.stderr;
        if (/rate limit|too many requests|resource_exhausted|429/i.test(rawError))
          return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(rawError) };
        return { state: 'degraded', reason: 'invalid_response' };
      }
      const config = JSON.parse(configResult.stdout);
      return {
        state: 'ready',
        value: {
          account,
          project: config.core?.project,
          region: config.compute?.region,
          zone: config.compute?.zone,
        },
      };
    } catch {
      signal?.throwIfAborted();
      if (deadline.aborted) return { state: 'unavailable', reason: 'network' };
      return { state: 'error', reason: 'invalid_response' };
    }
  }
  const authenticationIsReady = async (signal?: AbortSignal): Promise<boolean> => {
    const status = await probe(signal);
    if (status.state === 'ready') return true;
    if (status.state !== 'setup_required') throw new Error('Authentication could not be checked. Retry readiness.');
    return false;
  };
  const integration = (pi as typeof pi & GcloudIntegrationApi).integrations.register<GcloudContext>({
    id: 'gcloud',
    name: 'Google Cloud',
    plugin: 'gcloud',
    kind: 'network',
    dependencies: ['platform'],
    setup: {
      pluginDependencies: ['platform'],
      requiredEnvironment: [],
      profileFields: ['accounts'],
      steps: [
        {
          kind: 'install',
          argv: gcloudInstallArgv(),
          isSatisfied: async () => Boolean(Bun.which('gcloud', { PATH: process.env.PATH })),
          timeoutMs: 300_000,
        },
        { kind: 'login', argv: ['gcloud', 'auth', 'login'], isSatisfied: authenticationIsReady, timeoutMs: 300_000 },
      ],
      verification: [
        { argv: ['gcloud', 'auth', 'list', '--filter=status:ACTIVE', '--format=json'], timeoutMs: 30_000 },
      ],
    },
    probe,
    profile(value: GcloudContext) {
      const principalType = value.account.endsWith('.gserviceaccount.com') ? 'service' : 'user';
      return {
        facts: {
          accounts: [
            {
              provider: 'gcloud',
              identifier: value.account,
              principalType,
              accountId: value.project,
              username: value.account,
            },
          ],
        },
        observations: [],
      };
    },
  });

  // Check if gcloud CLI is available
  const gcloudAvailable = Boolean(Bun.which('gcloud', { PATH: process.env.PATH }));

  // Only register tools when the gcloud CLI is present.
  if (gcloudAvailable && typeof pi.registerTool === 'function') {
    const { createGcloudConfigListTool } = await import('./tools/gcloud-config-list');
    const { createGcloudProjectsListTool } = await import('./tools/gcloud-projects-list');
    const { createGcloudComputeInstancesListTool } = await import('./tools/gcloud-compute-instances-list');
    const { createGcloudStorageBucketsListTool } = await import('./tools/gcloud-storage-buckets-list');
    const { createGcloudExecTool } = await import('./tools/gcloud-exec');
    const { createGcloudHelpTool } = await import('./tools/gcloud-help');
    const { createGcpCeTools } = await import('./tools/gcp-ce');

    pi.registerTool(presentTool(withErrorType(createGcloudConfigListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudProjectsListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudComputeInstancesListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudStorageBucketsListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudExecTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudHelpTool(pi))));
    for (const tool of createGcpCeTools(pi)) pi.registerTool(presentTool(withErrorType(tool)));
  }

  // Before agent start: inject gcloud config context
  if (gcloudAvailable && typeof pi.on === 'function') {
    pi.on('before_agent_start', async () => {
      try {
        const snapshot = await integration.get();
        if (snapshot.state !== 'ready' || !snapshot.value) return;
        const config = snapshot.value;
        const lines = [
          config.project ? `Project: ${sanitizeHintField(config.project)}` : '',
          config.account ? `Account: ${sanitizeHintField(config.account)}` : '',
          config.region ? `Region: ${sanitizeHintField(config.region)}` : '',
          config.zone ? `Zone: ${sanitizeHintField(config.zone)}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        if (!lines) return;
        return {
          message: { customType: 'gcloud_hint', content: lines, display: false },
        };
      } catch {
        return;
      }
    });
  }

  // Session start: notify if CLI missing
  if (typeof pi.on === 'function') {
    pi.on('session_start', async (_event: unknown, _ctx: { cwd: string }) => {
      if (!gcloudAvailable) {
        pi.logger.debug('GCloud: gcloud CLI not found');
      }
    });
  }
};

export default factory;

export { openGcpAppliedCleanupRuntime } from './ce/applied-cleanup-runtime';
export {
  persistGcpAppliedSourceCleanupOrigin,
  persistGcpAppliedSourceCleanupReview,
} from './ce/applied-source-cleanup-durable';
export {
  openGcpAppliedSourceTeardownOrigin,
  readGcpAppliedSourceTeardownOrigin,
  resumeGcpAppliedSourceTeardownOrigin,
} from './ce/applied-source-teardown-origin';
export { openGcpCaptureCleanupAdmission } from './ce/capture-cleanup-admission';
export { createGcpCaptureCleanupCli } from './ce/capture-cleanup-cli';
export {
  persistGcpCaptureCleanupOrigin,
  persistGcpCaptureCleanupReview,
  resumeGcpCaptureCleanupOrigin,
} from './ce/capture-cleanup-durable';
export { readGcpCaptureCleanupStateCandidate } from './ce/capture-cleanup-state';
export { openGcpCapturedCleanupRuntime } from './ce/captured-cleanup-runtime';
export { openGcpCapturedTeardownOrigin, readGcpCapturedTeardownOrigin } from './ce/captured-teardown-origin';
export {
  openInitialGcpAppliedCleanupRuntime,
  resumeInitialGcpAppliedCleanupRuntime,
} from './ce/initial-qualification-applied-cleanup';
export { readPublicTerraformCleanupOwnership } from './ce/terraform-public-teardown';
