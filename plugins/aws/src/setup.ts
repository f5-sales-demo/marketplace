import manifest from '../.xcsh-plugin/plugin.json';
import { scopeArgs } from './aws/arguments';
import {
  AwsAccessDeniedError,
  AwsAuthError,
  type AwsExecApi,
  AwsSessionExpiredError,
  AwsThrottlingError,
  detectAwsError,
} from './aws/exec';
import { type AwsScope, configuredAwsRegion, decodeAwsIdentity, selectedAwsScope } from './aws/scope';
import type { AwsIdentity } from './aws/types';

const probeTimeoutMs = 30_000;
const setupTimeoutMs = 300_000;

export interface AwsSetupApi {
  exec(
    command: string,
    args: string[],
    options: { signal: AbortSignal },
  ): Promise<{ code: number; stdout: string; stderr: string }>;
}

export type AwsReadiness = AwsIdentity & AwsScope;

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

function probeFailure(stderr: string, exitCode: number) {
  const error = detectAwsError(stderr, exitCode);
  if (error instanceof AwsThrottlingError)
    return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(stderr) } as const;
  if (error instanceof AwsSessionExpiredError) return { state: 'setup_required', reason: 'expired' } as const;
  if (error instanceof AwsAccessDeniedError) return { state: 'unavailable', reason: 'permission_denied' } as const;
  if (/connect|network|timed? out|could not resolve|temporary failure/i.test(stderr))
    return { state: 'unavailable', reason: 'network' } as const;
  if (/config profile.*(?:could not be found|not found)|sso configuration|invalid configuration/i.test(stderr))
    return { state: 'unavailable', reason: 'invalid_configuration' } as const;
  if (error instanceof AwsAuthError) return { state: 'setup_required', reason: 'not_authenticated' } as const;
  return { state: 'error', reason: 'invalid_response' } as const;
}

export function awsInstallArgv(platform = process.platform): string[] {
  const installer = manifest.lifecycle.setupEffects.find((effect) => effect.platform === platform);
  if (!installer) throw new Error(`AWS CLI installation is unavailable on ${platform}`);
  return installer.argv;
}

function selectionKey(scope: AwsScope) {
  return JSON.stringify([
    scope.profile,
    scope.region,
    process.env.AWS_CONFIG_FILE,
    process.env.AWS_SHARED_CREDENTIALS_FILE,
  ]);
}

export function awsSetup(api: AwsSetupApi, findCli = () => Bun.which('aws', { PATH: process.env.PATH })) {
  function cliApi(executable: string, signal: AbortSignal): AwsExecApi {
    return {
      async exec(_command, args) {
        signal.throwIfAborted();
        const { code, stdout, stderr } = await api.exec(executable, args, { signal });
        signal.throwIfAborted();
        return { exitCode: code, stdout, stderr };
      },
    };
  }

  async function probe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const executable = findCli();
    if (!executable) return { state: 'setup_required', reason: 'cli_missing' } as const;
    const scope = selectedAwsScope();
    const selected = selectionKey(scope);
    const timeout = AbortSignal.timeout(probeTimeoutMs);
    const checked = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const aws = cliApi(executable, checked);
    try {
      // Leaving profile implicit preserves the CLI's environment-credential precedence.
      const result = await aws.exec('aws', [
        'sts',
        'get-caller-identity',
        ...scopeArgs({ region: scope.region }),
        '--output',
        'json',
      ]);
      if (result.exitCode !== 0) return probeFailure(result.stderr, result.exitCode);
      const identity = decodeAwsIdentity(result.stdout);
      const region = await configuredAwsRegion(aws, { region: scope.region }, checked);
      if (selected !== selectionKey(selectedAwsScope()))
        return { state: 'unavailable', reason: 'invalid_configuration' } as const;
      return {
        state: 'ready',
        value: { ...identity, ...scope, ...(region ? { region } : {}) },
        ...(!region ? { guidance: 'AWS identity verified. Configure or supply a region for regional commands.' } : {}),
      } as const;
    } catch {
      signal?.throwIfAborted();
      return timeout.aborted
        ? ({ state: 'unavailable', reason: 'network' } as const)
        : ({ state: 'error', reason: 'invalid_response' } as const);
    }
  }

  async function needsSso(signal?: AbortSignal) {
    const status = await probe(signal);
    if (status.state === 'ready') return false;
    if (status.state !== 'setup_required' || status.reason === 'cli_missing')
      throw new Error('AWS authentication could not be verified. Check plugin status and retry.');
    const executable = findCli();
    if (!executable) return false;
    const timeout = AbortSignal.timeout(probeTimeoutMs);
    const checked = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const aws = cliApi(executable, checked);
    for (const key of ['sso_session', 'sso_start_url']) {
      const result = await aws.exec('aws', ['configure', 'get', key]);
      if (result.exitCode === 0 && result.stdout.trim()) return true;
    }
    return false;
  }

  const guidance = [
    'Use the existing AWS credentials or select a configured AWS IAM Identity Center profile.',
    'When sign-in is required, open the verification URL printed by the AWS CLI in a browser and enter the displayed code.',
    'Set AWS_REGION or configure a region in the selected AWS CLI profile for regional commands.',
  ];
  function declaredPlan(scope = selectedAwsScope(), region = scope.region) {
    const selected = selectionKey(scope);
    const verifyScope = async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      if (selected !== selectionKey(selectedAwsScope()))
        throw new Error('AWS profile or region changed. Review the setup plan again.');
      if (region && findCli() && region !== scope.region) {
        const executable = findCli();
        if (!executable) throw new Error('AWS CLI is unavailable. Review the setup plan again.');
        const timeout = AbortSignal.timeout(probeTimeoutMs);
        const checked = signal ? AbortSignal.any([signal, timeout]) : timeout;
        if ((await configuredAwsRegion(cliApi(executable, checked), {}, checked)) !== region)
          throw new Error('AWS configured region changed. Review the setup plan again.');
      }
    };
    return {
      pluginDependencies: [],
      requiredEnvironment: [],
      profileFields: manifest.lifecycle.collectedData,
      notes: guidance,
      validate: verifyScope,
      steps: [
        {
          kind: 'install' as const,
          argv: awsInstallArgv(),
          timeoutMs: setupTimeoutMs,
          isSatisfied: async (signal?: AbortSignal) => {
            await verifyScope(signal);
            return Boolean(findCli());
          },
        },
        {
          kind: 'login' as const,
          argv: ['aws', 'sso', 'login', '--use-device-code', '--no-browser', ...scopeArgs({ profile: scope.profile })],
          stdin: 'inherit' as const,
          timeoutMs: setupTimeoutMs,
          isSatisfied: async (signal?: AbortSignal) => {
            await verifyScope(signal);
            return !(await needsSso(signal));
          },
        },
      ],
      verification: [
        {
          argv: ['aws', 'sts', 'get-caller-identity', ...scopeArgs({ region }), '--output', 'json'],
          timeoutMs: probeTimeoutMs,
        },
      ],
    };
  }

  async function prepareSetup(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const scope = selectedAwsScope();
    const executable = findCli();
    if (!executable) return declaredPlan(scope);
    const timeout = AbortSignal.timeout(probeTimeoutMs);
    const checked = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const region = await configuredAwsRegion(
      cliApi(executable, checked),
      scope.region ? { region: scope.region } : {},
      checked,
    );
    const plan = declaredPlan(scope, region);
    await plan.validate(signal);
    const login = await needsSso(signal);
    return { ...plan, steps: login ? plan.steps.slice(1) : [] };
  }

  return { probe, setup: declaredPlan(), prepareSetup };
}
