import manifest from '../.xcsh-plugin/plugin.json';
import { azureFailure } from './az/status';

const probeTimeout = 30_000;
const accountArgs = ['account', 'show', '--output', 'json'];
const extensionArgs = ['extension', 'show', '--name', 'resource-graph', '--output', 'json'];
const directoryFields =
  '{displayName:displayName,companyName:companyName,jobTitle:jobTitle,mail:mail,userPrincipalName:userPrincipalName}';

export interface AzureAccount {
  id: string;
  name?: string;
  tenantId?: string;
  environmentName?: string;
  state?: string;
  user: { name: string; type?: string };
}

export interface AzureProbeApi {
  exec(
    command: string,
    args: string[],
    options: { signal: AbortSignal; env?: Record<string, string> },
  ): Promise<{ code: number; stdout: string; stderr: string }>;
}

type Failure =
  | ReturnType<typeof azureFailure>
  | { state: 'setup_required'; reason: 'cli_missing' | 'dependency_missing' };
type Probe<T> = Failure | { state: 'ready'; value: T };
type Check = (signal?: AbortSignal) => Promise<boolean>;
type AzureChecks = Record<'cli' | 'extension' | 'account', Check>;

const guidance: Record<Failure['reason'], string> = {
  cli_missing:
    'Install Azure CLI with the reviewed setup plan. Linux requires a configured Azure CLI apt repository and sudo.',
  dependency_missing: 'Run xcsh plugin setup azure to add the Resource Graph extension.',
  not_authenticated:
    'Run xcsh plugin setup azure and select the intended tenant and subscription during device sign-in.',
  expired: 'Run xcsh plugin setup azure to renew Azure device sign-in.',
  permission_denied: 'Check Azure permissions on the selected subscription and request the required read access.',
  network: 'Check HTTPS connectivity to Azure and retry.',
  rate_limited: 'Wait for the Azure throttling window to expire and retry.',
  invalid_response: 'Check the selected subscription and Azure CLI version, then retry.',
};

function jsonObject(value: string): Record<string, unknown> | undefined {
  try {
    const decoded: unknown = JSON.parse(value);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) return decoded as Record<string, unknown>;
  } catch {
    // Provider parse errors can contain private output.
  }
}

export function profileText(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reject terminal controls in provider values
  if (trimmed && trimmed.length <= 200 && !/[\x00-\x1f\x7f-\x9f]/.test(trimmed)) return trimmed;
}

function selectedAccount(value: Record<string, unknown> | undefined): AzureAccount | undefined {
  const user = value?.user as Record<string, unknown> | undefined;
  if (!profileText(value?.id) || !profileText(user?.name)) return;
  return {
    id: String(value?.id),
    user: { name: String(user?.name), ...(typeof user?.type === 'string' ? { type: user.type } : {}) },
    ...Object.fromEntries(
      ['name', 'tenantId', 'environmentName', 'state'].flatMap((key) =>
        typeof value?.[key] === 'string' ? [[key, value[key]]] : [],
      ),
    ),
  };
}

export function azureInstallArgv(platform = process.platform): string[] {
  const installer = manifest.lifecycle.setupEffects.find((effect) => effect.platform === platform);
  if (!installer) throw new Error(`Azure CLI installation is unavailable on ${platform}`);
  return installer.argv;
}

export function declaredPlan(checks: AzureChecks) {
  return {
    pluginDependencies: [],
    requiredEnvironment: [],
    profileFields: manifest.lifecycle.collectedData,
    steps: manifest.lifecycle.setupEffects
      .filter((effect) => !effect.platform || effect.platform === process.platform)
      .map((effect) => ({
        kind: effect.kind,
        argv: effect.argv,
        timeoutMs: effect.kind === 'login' || effect.platform ? 300_000 : 120_000,
        ...(effect.kind === 'login' ? { stdin: 'inherit' as const } : {}),
        isSatisfied: effect.platform ? checks.cli : effect.kind === 'login' ? checks.account : checks.extension,
      })),
    verification: [accountArgs, extensionArgs].map((args) => ({ argv: ['az', ...args], timeoutMs: probeTimeout })),
    notes: [
      'Device sign-in shows an activation URL and code in the terminal. Open that URL in your browser, then select the intended Azure subscription.',
      'Verification checks the selected tenant and subscription, Azure authentication and Resource Graph read access.',
    ],
  };
}

export async function azureSetupPlan(checks: AzureChecks, signal?: AbortSignal) {
  const plan = declaredPlan(checks);
  const steps = [];
  for (const step of plan.steps) {
    signal?.throwIfAborted();
    if (!(await step.isSatisfied(signal))) steps.push(step);
  }
  signal?.throwIfAborted();
  return { ...plan, steps };
}

export function azureProbes(api: AzureProbeApi, findCli = () => Bun.which('az', { PATH: process.env.PATH })) {
  async function run<T>(
    args: string[],
    decode: (result: string) => T | undefined,
    signal?: AbortSignal,
    timeoutMs = probeTimeout,
    failure = azureFailure as (stderr: string) => Failure,
  ): Promise<Probe<T>> {
    signal?.throwIfAborted();
    const executable = findCli();
    if (!executable) return { state: 'setup_required', reason: 'cli_missing' };
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const result = await api.exec(executable, args, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        env: { AZURE_EXTENSION_USE_DYNAMIC_INSTALL: 'no' },
      });
      signal?.throwIfAborted();
      if (timeout.aborted) return { state: 'unavailable', reason: 'network' };
      if (result.code !== 0) return failure(result.stderr);
      const value = decode(result.stdout);
      return value === undefined ? { state: 'error', reason: 'invalid_response' } : { state: 'ready', value };
    } catch {
      signal?.throwIfAborted();
      return timeout.aborted
        ? { state: 'unavailable', reason: 'network' }
        : { state: 'error', reason: 'invalid_response' };
    }
  }

  const account = (signal?: AbortSignal, timeoutMs?: number) =>
    run(accountArgs, (stdout) => selectedAccount(jsonObject(stdout)), signal, timeoutMs);
  const directory = (subscription: string, signal?: AbortSignal) =>
    run(
      ['ad', 'signed-in-user', 'show', '--subscription', subscription, '--query', directoryFields, '--output', 'json'],
      jsonObject,
      signal,
      8_000,
    );
  const extension = (signal?: AbortSignal) =>
    run(
      extensionArgs,
      (stdout) => {
        const value = jsonObject(stdout);
        return value?.name === 'resource-graph' ? profileText(value.version) : undefined;
      },
      signal,
      probeTimeout,
      (stderr) =>
        /(?:extension.+(?:not installed|not found|could not be found)|no extension (?:found|named))/i.test(stderr)
          ? { state: 'setup_required', reason: 'dependency_missing' }
          : azureFailure(stderr),
    );
  async function authenticatedAccount(signal?: AbortSignal): Promise<Probe<AzureAccount>> {
    const selected = await account(signal);
    if (selected.state !== 'ready') return selected;
    const { id, tenantId, state } = selected.value;
    if (!profileText(tenantId) || (state && state.toLowerCase() !== 'enabled'))
      return { state: 'error', reason: 'invalid_response' };
    // Project only scope. The access token itself never leaves Azure CLI.
    const token = await run(
      [
        'account',
        'get-access-token',
        '--subscription',
        id,
        '--query',
        '{tenant:tenant,subscription:subscription}',
        '--output',
        'json',
      ],
      jsonObject,
      signal,
    );
    if (token.state !== 'ready') return token;
    return scopeEquals(token.value.tenant, tenantId) && scopeEquals(token.value.subscription, id)
      ? selected
      : { state: 'error', reason: 'invalid_response' };
  }
  function satisfied<T>(probe: Probe<T>, expected: Failure['reason'][]) {
    if (probe.state === 'ready') return true;
    if (expected.includes(probe.reason)) return false;
    throw new Error(guidance[probe.reason]);
  }
  const checks: AzureChecks = {
    cli: async (signal) => {
      signal?.throwIfAborted();
      return Boolean(findCli());
    },
    account: async (signal) =>
      satisfied(await authenticatedAccount(signal), ['cli_missing', 'not_authenticated', 'expired']),
    extension: async (signal) => satisfied(await extension(signal), ['cli_missing', 'dependency_missing']),
  };
  return {
    account,
    directory,
    checks,
    async readiness(signal?: AbortSignal) {
      const active = await authenticatedAccount(signal);
      if (active.state !== 'ready') return { ...active, guidance: guidance[active.reason] };
      const installed = await extension(signal);
      if (installed.state !== 'ready') return { ...installed, guidance: guidance[installed.reason] };
      const graph = await run(
        [
          'graph',
          'query',
          '-q',
          'Resources | take 1 | project type',
          '--subscriptions',
          active.value.id,
          '--first',
          '1',
          '--output',
          'json',
        ],
        (stdout) => {
          const value = jsonObject(stdout);
          return Array.isArray(value?.data) ? true : undefined;
        },
        signal,
      );
      return graph.state === 'ready'
        ? {
            state: 'ready' as const,
            value: { extensionVersion: installed.value },
            guidance: 'Verified the selected Azure tenant, subscription and Resource Graph read access.',
          }
        : { ...graph, guidance: guidance[graph.reason] };
    },
  };
}

export function scopeEquals(left: unknown, right: unknown) {
  return typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
}
