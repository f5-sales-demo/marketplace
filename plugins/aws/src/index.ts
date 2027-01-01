import type { PluginInterface } from './aws/types';
import { presentTool as enrichTool } from './presentation';
import { detectErrorType, errorResult, renderError } from './tools/shared';

interface IntegrationSnapshot<T> {
  state: 'ready' | 'setup_required' | 'unavailable' | 'degraded' | 'rate_limited' | 'error';
  value?: T;
}

interface AwsIdentity {
  Account: string;
  Arn: string;
  UserId?: string;
  profile?: string;
  region?: string;
}

interface AwsExtensionApi extends PluginInterface {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  exec(
    command: string,
    args: string[],
    options?: { signal?: AbortSignal },
  ): Promise<{ stdout: string; stderr: string; code: number }>;
  setLabel(label: string): void;
  registerTool?(tool: unknown): void;
  integrations: {
    register<T>(definition: unknown): {
      get(signal?: AbortSignal): Promise<IntegrationSnapshot<T>>;
    };
  };
  on?(event: string, handler: unknown): void;
  logger: { debug(message: string): void };
}

type ExtensionFactory = (pi: AwsExtensionApi) => void | Promise<void>;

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

export function awsInstallArgv(platform = process.platform): string[] {
  if (platform === 'darwin') return ['brew', 'install', 'awscli'];
  if (platform === 'win32') return ['winget', 'install', '--exact', '--id', 'Amazon.AWSCLI'];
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
    'awscli',
  ];
}

/**
 * Wrap a factory tool so any error that still propagates out of its execute()
 * is converted into a structured error result carrying details.errorType.
 *
 * The per-tool handlers already catch AWS errors and return a friendly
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
        return errorResult(renderError(err), {
          tool: tool.name,
          errorType: detectErrorType(err),
        });
      }
    }) as T['execute'],
  };
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('AWS');

  async function probe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const executable = Bun.which('aws', { PATH: process.env.PATH });
    if (!executable) return { state: 'setup_required', reason: 'cli_missing' };
    const deadline = AbortSignal.timeout(30_000);
    const probeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const result = await pi.exec(executable, ['sts', 'get-caller-identity', '--output', 'json'], {
      signal: probeSignal,
    });
    signal?.throwIfAborted();
    if (deadline.aborted) return { state: 'unavailable', reason: 'network' };
    if (result.code !== 0) {
      const rawError = result.stderr;
      const error = rawError.toLowerCase();
      if (/rate limit|rate exceeded|too many requests|throttl|429/.test(error))
        return {
          state: 'rate_limited',
          reason: 'rate_limited',
          retryAfterMs: retryAfterMsFromHeaders(rawError),
        };
      if (error.includes('expired') || error.includes('sso token'))
        return { state: 'setup_required', reason: 'expired' };
      if (error.includes('denied') || error.includes('unauthorized'))
        return { state: 'unavailable', reason: 'permission_denied' };
      if (error.includes('connect') || error.includes('network')) return { state: 'unavailable', reason: 'network' };
      return { state: 'setup_required', reason: 'not_authenticated' };
    }
    try {
      const value = JSON.parse(result.stdout) as AwsIdentity;
      value.profile = process.env.AWS_PROFILE;
      value.region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION;
      if (!value.Account || !value.Arn) return { state: 'error', reason: 'invalid_response' };
      return { state: 'ready', value };
    } catch {
      return { state: 'error', reason: 'invalid_response' };
    }
  }
  const authenticationIsReady = async (signal?: AbortSignal): Promise<boolean> => {
    const status = await probe(signal);
    if (status.state === 'ready') return true;
    if (status.state !== 'setup_required') throw new Error('Authentication could not be checked. Retry readiness.');
    return false;
  };
  const integration = pi.integrations.register<AwsIdentity>({
    id: 'aws',
    name: 'AWS',
    plugin: 'aws',
    kind: 'network',
    setup: {
      pluginDependencies: [],
      requiredEnvironment: [],
      profileFields: ['accounts'],
      steps: [
        {
          kind: 'install',
          argv: awsInstallArgv(),
          isSatisfied: async () => Boolean(Bun.which('aws', { PATH: process.env.PATH })),
          timeoutMs: 300_000,
        },
        { kind: 'login', argv: ['aws', 'sso', 'login'], isSatisfied: authenticationIsReady, timeoutMs: 300_000 },
      ],
      verification: [
        {
          argv: ['aws', 'sts', 'get-caller-identity', '--output', 'json'],
          timeoutMs: 30_000,
        },
      ],
    },
    probe,
    profile(value: AwsIdentity) {
      const principalType = value.Arn?.includes(':user/')
        ? 'user'
        : value.Arn?.includes(':role/') || value.Arn?.includes(':assumed-role/')
          ? 'role'
          : 'unknown';
      return {
        facts: {
          accounts: [
            {
              provider: 'aws',
              identifier: value.Arn,
              principalType,
              accountId: value.Account,
            },
          ],
        },
        observations: [],
      };
    },
  });

  // Check if aws CLI is available
  const awsAvailable = Boolean(Bun.which('aws', { PATH: process.env.PATH }));

  // Only register tools when aws CLI is present
  if (awsAvailable && typeof pi.registerTool === 'function') {
    const { createAwsStsWhoamiTool } = await import('./tools/aws-sts-whoami');
    const { createAwsS3LsTool } = await import('./tools/aws-s3-ls');
    const { createAwsEc2DescribeInstancesTool } = await import('./tools/aws-ec2-describe-instances');
    const { createAwsExecTool } = await import('./tools/aws-exec');
    const { createAwsHelpTool } = await import('./tools/aws-help');
    const { createAwsComputeDiscoverTool } = await import('./tools/aws-compute-discover');
    const { createAwsCePlanTool } = await import('./tools/aws-ce-plan');
    const { createAwsCeApplyTool } = await import('./tools/aws-ce-apply');
    const { createAwsCeStatusTool } = await import('./tools/aws-ce-status');
    const { createAwsCeDiagnoseTool } = await import('./tools/aws-ce-diagnose');
    const { createAwsCloudInitAnalyzeTool } = await import('./tools/aws-cloud-init-analyze');

    pi.registerTool(presentTool(withErrorType(createAwsStsWhoamiTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsS3LsTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsEc2DescribeInstancesTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsExecTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsHelpTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsComputeDiscoverTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCePlanTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeApplyTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeStatusTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCeDiagnoseTool(pi))));
    pi.registerTool(presentTool(withErrorType(createAwsCloudInitAnalyzeTool(pi))));
  }

  // Context injection: provide AWS identity to agents
  if (awsAvailable && typeof pi.on === 'function') {
    pi.on('before_agent_start', async (_event: { prompt?: string }, _ctx: { cwd: string }) => {
      try {
        const snapshot = await integration.get();
        if (snapshot.state !== 'ready' || !snapshot.value) return;
        const identity = snapshot.value;
        const region = identity.region || '';
        const profile = identity.profile || '';
        const lines = [
          identity.Account ? `Account: ${sanitizeHintField(identity.Account)}` : '',
          identity.Arn ? `Identity: ${sanitizeHintField(identity.Arn)}` : '',
          profile ? `Profile: ${sanitizeHintField(profile)}` : '',
          region ? `Region: ${sanitizeHintField(region)}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        const content = lines;
        if (!content) return;
        return {
          message: { customType: 'aws_hint', content, display: false },
        };
      } catch {
        return;
      }
    });
  }

  // Session start: notify if CLI missing
  if (typeof pi.on === 'function') {
    pi.on('session_start', async (_event: unknown, _ctx: { cwd: string }) => {
      if (!awsAvailable) {
        pi.logger.debug('AWS: aws CLI not found');
      }
    });
  }
};

export default factory;
