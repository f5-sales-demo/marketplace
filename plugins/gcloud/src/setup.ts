import manifest from '../.xcsh-plugin/plugin.json';
import { hasTerminalControls } from './gcloud/evidence';
import {
  detectGcloudError,
  GcloudAuthError,
  type GcloudExecApi,
  GcloudNetworkError,
  GcloudNotFoundError,
  GcloudPermissionError,
  GcloudRateLimitError,
  GcloudSessionExpiredError,
  parseGcloudJsonOutput,
} from './gcloud/exec';
import { readProjectIdentity } from './gcloud/project';
import { PROJECT_ID_PATTERN } from './gcloud/types';

const timeoutMs = 30_000;
const accountArgs = ['auth', 'list', '--filter=status:ACTIVE', '--format=json(account,status)'];
const configArgs = [
  'config',
  'list',
  '--format=json(core.account,core.project,compute.region,compute.zone,auth.impersonate_service_account,auth.credential_file_override,auth.access_token_file,auth.disable_credentials)',
];

interface GcloudSelection {
  account?: string;
  project?: string;
  region?: string;
  zone?: string;
  impersonation?: string;
  credentialFile?: string;
  tokenFile?: string;
  tokenOverride: boolean;
  credentialsDisabled: boolean;
}

export interface GcloudContext {
  account?: string;
  project: string;
  projectNumber: string;
  lifecycleState: 'ACTIVE';
  region?: string;
  zone?: string;
  impersonated: boolean;
}

export interface GcloudProbeApi {
  exec(
    command: string,
    args: string[],
    options: { signal: AbortSignal; env: Record<string, string> },
  ): Promise<{ code: number; stdout: string; stderr: string }>;
}

function failure(err: unknown) {
  if (err instanceof GcloudRateLimitError)
    return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: err.retryAfterMs } as const;
  if (err instanceof GcloudPermissionError) return { state: 'unavailable', reason: 'permission_denied' } as const;
  if (err instanceof GcloudNetworkError) return { state: 'unavailable', reason: 'network' } as const;
  if (err instanceof GcloudNotFoundError) return { state: 'unavailable', reason: 'invalid_configuration' } as const;
  if (err instanceof GcloudSessionExpiredError) return { state: 'setup_required', reason: 'expired' } as const;
  if (err instanceof GcloudAuthError) return { state: 'setup_required', reason: 'not_authenticated' } as const;
  return { state: 'error', reason: 'invalid_response' } as const;
}

export type GcloudReadinessFailure =
  | ReturnType<typeof failure>
  | { state: 'setup_required'; reason: 'cli_missing' }
  | { state: 'degraded'; reason: 'invalid_configuration' }
  | { state: 'unavailable'; reason: 'invalid_configuration' | 'not_authenticated' | 'expired' };

type GcloudReadiness = GcloudReadinessFailure | { state: 'ready'; value: GcloudContext };

function property(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 4096) return undefined;
  return hasTerminalControls(value) ? undefined : value;
}

function selection(stdout: string, tokenOverride: boolean): GcloudSelection {
  const value = parseGcloudJsonOutput<{
    core?: { account?: unknown; project?: unknown };
    compute?: { region?: unknown; zone?: unknown };
    auth?: {
      impersonate_service_account?: unknown;
      credential_file_override?: unknown;
      access_token_file?: unknown;
      disable_credentials?: unknown;
    };
  }>(stdout);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Google CLI configuration');
  return {
    account: property(value.core?.account),
    project: property(value.core?.project),
    region: property(value.compute?.region),
    zone: property(value.compute?.zone),
    impersonation: property(value.auth?.impersonate_service_account),
    credentialFile: property(value.auth?.credential_file_override),
    tokenFile: property(value.auth?.access_token_file),
    tokenOverride,
    credentialsDisabled: /^(?:true|1|yes|on)$/i.test(String(value.auth?.disable_credentials)),
  };
}

function override(selection: GcloudSelection) {
  return selection.tokenOverride || selection.tokenFile || selection.credentialFile;
}

export function gcloudInstallArgv(platform = process.platform): string[] {
  const installer = manifest.lifecycle.setupEffects.find((effect) => effect.platform === platform);
  if (!installer) throw new Error(`Google Cloud CLI installation is unavailable on ${platform}`);
  return installer.argv;
}

export function gcloudProbes(
  api: GcloudProbeApi,
  findCli = () => Bun.which('gcloud', { PATH: process.env.PATH }),
  tokenOverride = () => Boolean(process.env.CLOUDSDK_AUTH_ACCESS_TOKEN),
) {
  async function inspect(signal?: AbortSignal): Promise<GcloudReadiness & { selectionKey?: string }> {
    signal?.throwIfAborted();
    const executable = findCli();
    if (!executable) return { state: 'setup_required', reason: 'cli_missing' } as const;
    const deadline = AbortSignal.timeout(timeoutMs);
    const probeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const read: GcloudExecApi['exec'] = async (_command, args) => {
      probeSignal.throwIfAborted();
      const result = await api.exec(executable, args, {
        signal: probeSignal,
        env: { CLOUDSDK_CORE_DISABLE_PROMPTS: '1' },
      });
      probeSignal.throwIfAborted();
      return { stdout: result.stdout, stderr: result.stderr, exitCode: result.code };
    };
    const activeSelection = async () => {
      const raw = await read('gcloud', configArgs);
      if (raw.exitCode !== 0) throw detectGcloudError(raw.stderr || raw.stdout, raw.exitCode);
      return selection(raw.stdout, tokenOverride());
    };
    try {
      const before = await activeSelection();
      const selectionKey = JSON.stringify(before);
      if (before.credentialsDisabled)
        return { state: 'unavailable', reason: 'invalid_configuration', selectionKey } as const;
      if (!before.project) {
        if (!before.account && !override(before) && !before.impersonation)
          return { state: 'setup_required', reason: 'not_authenticated', selectionKey } as const;
        return { state: 'degraded', reason: 'invalid_configuration', selectionKey } as const;
      }
      if (!PROJECT_ID_PATTERN.test(before.project))
        return { state: 'unavailable', reason: 'invalid_configuration', selectionKey } as const;
      const project = await readProjectIdentity(
        { exec: read },
        before.project,
        probeSignal,
        override(before) ? undefined : before.account,
      ).catch((err: unknown) => ({ error: err }));
      probeSignal.throwIfAborted();
      if ('error' in project) {
        const status = failure(project.error);
        // A browser sign-in will not repair externally supplied credentials.
        return {
          ...(status.state === 'setup_required' && (override(before) || before.impersonation)
            ? ({ state: 'unavailable', reason: status.reason } as const)
            : status),
          selectionKey,
        };
      }
      if (project.lifecycleState !== 'ACTIVE' || selectionKey !== JSON.stringify(await activeSelection()))
        return { state: 'unavailable', reason: 'invalid_configuration', selectionKey } as const;

      const impersonated = Boolean(before.impersonation);
      const account = impersonated
        ? property(before.impersonation?.split(',').at(-1)?.trim())
        : override(before)
          ? undefined
          : before.account;
      return {
        state: 'ready' as const,
        selectionKey,
        value: {
          ...project,
          lifecycleState: 'ACTIVE' as const,
          account,
          region: before.region,
          zone: before.zone,
          impersonated,
        },
      };
    } catch (err) {
      signal?.throwIfAborted();
      return deadline.aborted ? ({ state: 'unavailable', reason: 'network' } as const) : failure(err);
    } finally {
      // An explicit caller cancellation wins over classification of provider failures.
      signal?.throwIfAborted();
    }
  }
  return {
    inspect,
    findCli,
    async readiness(signal?: AbortSignal): Promise<GcloudReadiness> {
      const { selectionKey: _privateSelection, ...readiness } = await inspect(signal);
      return readiness;
    },
  };
}

function setupGuidance(reason: string) {
  switch (reason) {
    case 'permission_denied':
      return 'Check read permission for the selected Google Cloud project.';
    case 'invalid_configuration':
      return 'Select an active Google Cloud project in gcloud or CLOUDSDK_CORE_PROJECT, then retry.';
    case 'network':
      return 'Restore connectivity to Google Cloud, then retry.';
    case 'rate_limited':
      return 'Wait for the Google Cloud throttle window, then retry.';
    default:
      return 'Check the selected Google Cloud credentials and configuration, then retry.';
  }
}

export function gcloudSetup(probes: ReturnType<typeof gcloudProbes>, interactive = () => process.stdin.isTTY === true) {
  const loginIsSatisfied = async (signal?: AbortSignal) => {
    const status = await probes.inspect(signal);
    if (status.state === 'ready') return true;
    if (status.state === 'setup_required' && ['cli_missing', 'not_authenticated', 'expired'].includes(status.reason)) {
      if (!interactive()) throw new Error('Open an interactive terminal and run xcsh plugin setup gcloud to sign in.');
      return false;
    }
    throw new Error(setupGuidance(status.reason));
  };
  const declared = {
    pluginDependencies: manifest.lifecycle.pluginDependencies,
    requiredEnvironment: [],
    profileFields: manifest.lifecycle.collectedData,
    steps: [
      {
        kind: 'install' as const,
        argv: gcloudInstallArgv(),
        isSatisfied: async (signal?: AbortSignal) => {
          signal?.throwIfAborted();
          return Boolean(probes.findCli());
        },
        timeoutMs: 300_000,
      },
      {
        kind: 'login' as const,
        argv: ['gcloud', 'auth', 'login'],
        stdin: 'inherit' as const,
        isSatisfied: loginIsSatisfied,
        timeoutMs: 300_000,
      },
    ],
    verification: [{ argv: ['gcloud', ...accountArgs], timeoutMs }],
    notes: manifest.lifecycle.setupNotes,
  };
  return {
    declared,
    async prepare(signal?: AbortSignal) {
      const status = await probes.inspect(signal);
      if (status.state !== 'ready' && status.state !== 'setup_required') {
        throw new Error(setupGuidance(status.reason));
      }
      const { selectionKey } = status;
      return {
        ...declared,
        steps:
          status.state === 'ready' ? [] : declared.steps.filter((step) => step.kind === 'login' || !probes.findCli()),
        async validate(currentSignal?: AbortSignal) {
          const current = await probes.inspect(currentSignal);
          if (
            (current.state !== 'ready' && current.state !== 'setup_required') ||
            (selectionKey !== undefined && selectionKey !== current.selectionKey)
          ) {
            throw new Error('Google Cloud configuration changed before setup. Review the current selection and retry.');
          }
        },
      };
    },
  };
}
