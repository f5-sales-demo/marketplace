import manifest from '../.xcsh-plugin/plugin.json';
import { gitLabConfig } from './glab/config';
import { GitLabScopeError, gitLabHost } from './glab/scope';
import { verifyGitLabTransport } from './glab/transport';
import { type GitLabUser, parseGitLabUser } from './person';
import type { PluginHost } from './tools/plugin-host';

const probeTimeout = 30_000;
const accountArgs = ['api', 'user', '--hostname', gitLabHost];

type ProbeFailure =
  | { state: 'setup_required'; reason: 'cli_missing' | 'not_authenticated' | 'expired' }
  | { state: 'unavailable'; reason: 'network' | 'permission_denied' | 'unsupported_host' }
  | { state: 'rate_limited'; reason: 'rate_limited'; retryAfterMs?: number }
  | { state: 'error'; reason: 'invalid_response' | 'invalid_configuration' };
type Probe = ProbeFailure | { state: 'ready'; value: GitLabUser };
type Check = (signal?: AbortSignal) => Promise<boolean>;

const guidance: Record<ProbeFailure['reason'], string> = {
  cli_missing: 'Install the GitLab CLI using the reviewed setup plan.',
  not_authenticated: 'Run xcsh plugin setup gitlab to sign in to GitLab.com.',
  expired: 'Run xcsh plugin setup gitlab to renew the GitLab.com sign-in.',
  network: 'Check HTTPS access to GitLab.com, then retry.',
  permission_denied: 'Check that the GitLab.com credential can read the authenticated user.',
  unsupported_host: 'Select GitLab.com and its HTTPS API endpoint in the CLI environment and configuration.',
  rate_limited: 'Wait for the GitLab.com rate limit to reset, then retry.',
  invalid_response: 'GitLab CLI returned an unexpected account response. Check CLI configuration and retry.',
  invalid_configuration: 'Check the GitLab.com CLI configuration, keyring, and inherited credentials before retrying.',
};

export function retryAfterMsFromHeaders(text: string, now = Date.now()): number | undefined {
  const retryAfter = text.match(/(?:^|\r?\n)retry-after:\s*([^\r\n]+)/i)?.[1]?.trim();
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = text.match(/(?:^|\r?\n)(?:x-)?ratelimit-reset:\s*(\d+)/i)?.[1];
  return reset ? Math.max(0, Number(reset) * 1000 - now) : undefined;
}

function failure(output: string): ProbeFailure {
  if (/\b429\b|rate limit/i.test(output))
    return { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: retryAfterMsFromHeaders(output) };
  if (/\b403\b|forbidden|insufficient.scope|permission denied/i.test(output))
    return { state: 'unavailable', reason: 'permission_denied' };
  if (/network|connect(?:ion|ing)?|timed? ?out|tls handshake|no such host|unexpected eof/i.test(output))
    return { state: 'unavailable', reason: 'network' };
  if (/keyring|failed to read the access token/i.test(output))
    return { state: 'error', reason: 'invalid_configuration' };
  const inheritedCredential = ['GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'OAUTH_TOKEN', 'CI_JOB_TOKEN'].some((name) =>
    Boolean(process.env[name]),
  );
  if (/expired|invalid_grant/i.test(output))
    return inheritedCredential
      ? { state: 'error', reason: 'invalid_configuration' }
      : { state: 'setup_required', reason: 'expired' };
  if (
    /\b401\b|unauthorized|not logged in|not authenticated|authentication required|auth login|no (?:access )?token/i.test(
      output,
    )
  )
    return inheritedCredential
      ? { state: 'error', reason: 'invalid_configuration' }
      : { state: 'setup_required', reason: 'not_authenticated' };
  return { state: 'error', reason: 'invalid_response' };
}

export function gitlabInstallArgv(platform = process.platform): string[] {
  const installer = manifest.lifecycle.setupEffects.find((effect) => effect.platform === platform);
  if (!installer) throw new Error('GitLab CLI installation is unavailable on this platform.');
  return installer.argv;
}

export function gitLabSetup(
  api: Pick<PluginHost, 'cwd' | 'exec'>,
  findCli = () => Bun.which('glab', { PATH: process.env.PATH }),
) {
  async function validatedTarget(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const cwd = api.cwd ?? process.cwd();
    await gitLabConfig(cwd);
    signal?.throwIfAborted();
    const executable = findCli();
    if (executable) {
      await verifyGitLabTransport((args) => api.exec(executable, args, { cwd, signal }));
      await gitLabConfig(cwd);
      signal?.throwIfAborted();
    }
    return { executable, cwd };
  }

  async function probe(signal?: AbortSignal): Promise<Probe> {
    const deadline = AbortSignal.timeout(probeTimeout);
    const probeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      const { executable, cwd } = await validatedTarget(probeSignal);
      if (!executable) return { state: 'setup_required', reason: 'cli_missing' };
      const result = await api.exec(executable, accountArgs, { cwd, signal: probeSignal });
      probeSignal.throwIfAborted();
      await gitLabConfig(cwd);
      probeSignal.throwIfAborted();
      if (result.code !== 0) return failure(result.stderr || result.stdout);
      const value = parseGitLabUser(result.stdout);
      return value ? { state: 'ready', value } : { state: 'error', reason: 'invalid_response' };
    } catch (error) {
      signal?.throwIfAborted();
      if (deadline.aborted) return { state: 'unavailable', reason: 'network' };
      if (error instanceof GitLabScopeError) return { state: 'unavailable', reason: 'unsupported_host' };
      return { state: 'error', reason: 'invalid_configuration' };
    }
  }

  const cli: Check = async (signal) => {
    signal?.throwIfAborted();
    await gitLabConfig(api.cwd ?? process.cwd());
    signal?.throwIfAborted();
    return Boolean(findCli());
  };
  const authenticated: Check = async (signal) => {
    const status = await probe(signal);
    if (status.state === 'ready') return true;
    if (status.state === 'setup_required') return false;
    throw new Error(guidance[status.reason]);
  };
  function declaredPlan() {
    return {
      pluginDependencies: [],
      requiredEnvironment: [],
      profileFields: manifest.lifecycle.collectedData,
      steps: manifest.lifecycle.setupEffects
        .filter((effect) => !effect.platform || effect.platform === process.platform)
        .map((effect) => ({
          kind: effect.kind,
          argv: effect.argv,
          ...(effect.kind === 'login' ? { stdin: 'inherit' as const } : {}),
          timeoutMs: 300_000,
          isSatisfied: effect.kind === 'login' ? authenticated : cli,
        })),
      verification: [{ argv: ['glab', ...accountArgs], timeoutMs: probeTimeout }],
      notes: [
        'Sign-in uses the GitLab CLI browser flow for GitLab.com. Review the plan from an interactive xcsh session if sign-in is needed.',
        'Setup reuses existing GitLab.com credentials and does not change project selection.',
      ],
      validate: async (signal?: AbortSignal) => {
        await validatedTarget(signal);
      },
    };
  }

  return {
    probe,
    declaredPlan,
    async prepareSetup(signal?: AbortSignal) {
      const plan = declaredPlan();
      const status = await probe(signal);
      if (status.state === 'ready') return { ...plan, steps: [] };
      if (status.state !== 'setup_required') throw new Error(guidance[status.reason]);
      return {
        ...plan,
        steps: plan.steps.filter((step) => step.kind === 'login' || status.reason === 'cli_missing'),
      };
    },
  };
}
