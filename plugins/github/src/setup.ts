import manifest from '../.xcsh-plugin/plugin.json';

const profileProperties = [
  ['name', 'github_display_name', 'GitHub display name'],
  ['company', 'github_company', 'GitHub company'],
  ['location', 'github_location', 'GitHub location'],
  ['bio', 'github_bio', 'GitHub bio'],
  ['blog', 'github_website', 'GitHub website'],
  ['twitter_username', 'github_twitter_handle', 'GitHub X handle'],
] as const;

interface GitHubUser extends Partial<Record<(typeof profileProperties)[number][0], string>> {
  id: number;
  login: string;
  html_url?: string;
  type?: string;
}

export interface GitHubAccount extends GitHubUser {
  missingScopes?: string[];
}

type GitHubProbe<T> =
  | { state: 'ready'; value: T; guidance?: string }
  | {
      state: 'setup_required' | 'unavailable' | 'degraded' | 'rate_limited' | 'error';
      reason: string;
      retryAfterMs?: number;
      guidance?: string;
      value?: never;
    };

const effects = manifest.lifecycle.setupEffects;
const githubLogin = effects.find((effect) => effect.kind === 'login')!.argv;
const githubScopeArgument = githubLogin[githubLogin.indexOf('--scopes') + 1];
export const githubRequestedScopes = githubScopeArgument.split(',');
const emailScope = 'user:email';
const apiTimeoutMs = 15_000;
// Encode every page as one JSON line. Ubuntu's packaged gh predates --slurp.
const emailFlags = ['--paginate', '--jq', '@json'];

function githubHost(): string {
  return process.env.GH_HOST?.trim().toLowerCase() || 'github.com';
}

function hasEnvironmentToken(): boolean {
  const host = githubHost();
  return host === 'github.com' || host.endsWith('.ghe.com')
    ? Boolean(process.env.GH_TOKEN || process.env.GITHUB_TOKEN)
    : Boolean(process.env.GH_ENTERPRISE_TOKEN || process.env.GITHUB_ENTERPRISE_TOKEN);
}

function profileText(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const text = value.trim();
  if (text.length > 0 && text.length <= 4096) return text;
}

function profileUrl(value: unknown): string | undefined {
  const text = profileText(value);
  if (!text || !URL.canParse(text)) return;
  const url = new URL(text);
  if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return text;
}

export function githubUserProfile(value: GitHubUser) {
  const principalType = value.type === 'User' ? 'user' : value.type === 'Bot' ? 'service' : 'unknown';
  const accounts = [{ provider: 'github', identifier: String(value.id), principalType, username: value.login }];
  if (principalType !== 'user') return { facts: { accounts }, observations: [] };

  const additionalProperty = profileProperties.flatMap(([field, propertyID, name]) => {
    const text = field === 'blog' ? profileUrl(value[field]) : profileText(value[field]);
    return text ? [{ propertyID, name, value: text }] : [];
  });
  const profile = profileUrl(value.html_url);
  return {
    facts: {
      accounts,
      identifiers: { github: value.login },
      ...(profile ? { sameAs: [profile] } : {}),
      ...(additionalProperty.length ? { additionalProperty } : {}),
    },
    observations: [],
  };
}

export function githubEmailProfile(value: string[]) {
  const email = [...new Set(value.map(profileText).filter((item): item is string => item !== undefined))].slice(0, 100);
  return { facts: email.length ? { email } : {}, observations: [] };
}

export function githubVerifiedEmails(pages: Array<Array<{ email?: string; verified?: boolean }>>): string[] {
  return pages
    .flat()
    .filter((row): row is { email: string; verified: true } => row?.verified === true && typeof row.email === 'string')
    .map((row) => row.email)
    .filter(Boolean);
}

function header(headers: string, name: string): string | undefined {
  return headers.match(new RegExp('^' + name + ':[ \\t]*([^\\r\\n]*)', 'im'))?.[1]?.trim();
}

export function retryAfterMsFromHeaders(headers: string, now = Date.now()): number | undefined {
  const retryAfter = header(headers, 'retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.max(0, retryAt - now);
  }
  const reset = header(headers, 'x-ratelimit-reset');
  return reset && /^\d+$/.test(reset) ? Math.max(0, Number(reset) * 1000 - now) : undefined;
}

export function missingGitHubScopes(grant: string, requested: readonly string[] = githubRequestedScopes): string[] {
  const scopes = new Set(grant.split(',').map((scope) => scope.trim().toLowerCase()));
  // GitHub may omit scopes already implied by a broader grant.
  if (scopes.has('repo')) {
    scopes.add('admin:repo_hook');
    scopes.add('security_events');
  }
  if (scopes.has('user')) scopes.add(emailScope);
  return requested.filter((scope) => !scopes.has(scope));
}

async function ghApi(endpoint: string, flags: string[], signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(apiTimeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const child = Bun.spawn(['gh', 'api', '--hostname', githubHost(), ...flags, endpoint], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      signal: combined,
      env: { ...process.env, GH_DEBUG: undefined, GH_PROMPT_DISABLED: '1' },
    });
    const [code, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
    signal?.throwIfAborted();
    if (timeout.aborted) return { code: 1, stdout: '', stderr: 'network timeout' };
    return { code, stdout, stderr };
  } catch {
    signal?.throwIfAborted();
    return { code: 1, stdout: '', stderr: 'network timeout or GitHub CLI unavailable' };
  }
}

function probeFailure<T>(stderr: string, headers: string, emails = false): GitHubProbe<T> {
  const error = stderr.toLowerCase();
  const status = headers.match(/^HTTP\/[\d.]+\s+(\d+)/i)?.[1] ?? error.match(/\bhttp\s+(\d+)/)?.[1];
  if (
    status === '429' ||
    error.includes('rate limit') ||
    (status === '403' && header(headers, 'x-ratelimit-remaining') === '0')
  ) {
    return {
      state: 'rate_limited',
      reason: 'rate_limited',
      retryAfterMs: retryAfterMsFromHeaders(headers + '\n' + stderr),
      guidance: 'Wait for the GitHub rate limit to reset, then rerun xcsh plugin status github.',
    };
  }
  if (
    /network|connect|timeout|temporary failure|no such host|tls handshake|unexpected eof/.test(error) ||
    (status !== undefined && Number(status) >= 500)
  ) {
    return {
      state: 'unavailable',
      reason: 'network',
      guidance: 'Check connectivity to GitHub and rerun xcsh plugin status github.',
    };
  }
  if (status === '401' || error.includes('gh auth login') || error.includes('expired')) {
    if (hasEnvironmentToken()) {
      return {
        state: 'unavailable',
        reason: 'permission_denied',
        guidance:
          'Replace the rejected GitHub environment credential at its source, then rerun xcsh plugin status github.',
      };
    }
    return {
      state: 'setup_required',
      reason: error.includes('expired') ? 'expired' : 'not_authenticated',
      guidance: 'Run xcsh plugin setup github in a terminal to sign in.',
    };
  }
  if (status === '403' || error.includes('forbidden') || (emails && status === '404')) {
    return {
      state: emails ? 'degraded' : 'unavailable',
      reason: 'permission_denied',
      guidance: hasEnvironmentToken()
        ? 'Check the GitHub environment credential permissions and organization policy at the source.'
        : 'Check the GitHub account permissions and organization policy.',
    };
  }
  return { state: 'error', reason: 'invalid_response' };
}

function describeGrant(missing: string[] | undefined, emailDenied = false): string | undefined {
  const target = hasEnvironmentToken()
    ? 'Update the GitHub environment credential at its source.'
    : 'Run xcsh plugin setup github --force to review a saved-login upgrade.';
  const email = emailDenied ? 'GitHub denied the associated-email read. ' : '';
  if (missing === undefined) {
    return (
      email +
      'GitHub did not report OAuth grants for this credential.' +
      (emailDenied ? ' Check the credential permissions and organization policy.' : '')
    );
  }
  if (missing.length) return email + 'Missing GitHub OAuth scopes: ' + missing.join(', ') + '. ' + target;
  if (emailDenied) return email + 'Check the credential permissions and organization policy.';
  return githubHost() === 'github.com' ? 'GitHub verified all requested OAuth scopes.' : undefined;
}

export async function probeGitHubUser(signal?: AbortSignal): Promise<GitHubProbe<GitHubAccount>> {
  if (!Bun.which('gh')) return { state: 'setup_required', reason: 'cli_missing' };
  const { code, stdout, stderr } = await ghApi('user', ['--include'], signal);
  const separator = /\r?\n\r?\n/.exec(stdout);
  const headers = separator ? stdout.slice(0, separator.index) : '';
  if (code !== 0) return probeFailure(stderr, headers);
  try {
    const value = JSON.parse(separator ? stdout.slice(separator.index + separator[0].length) : stdout) as GitHubUser;
    const login = profileText(value?.login);
    if (!Number.isSafeInteger(value?.id) || value.id <= 0 || !login) {
      return { state: 'error', reason: 'invalid_response' };
    }
    const scopes = header(headers, 'x-oauth-scopes');
    const missingScopes =
      scopes === undefined
        ? undefined
        : missingGitHubScopes(scopes, githubHost() === 'github.com' ? githubRequestedScopes : [emailScope]);
    const account: GitHubAccount = {
      id: value.id,
      login,
      type: profileText(value.type),
      missingScopes,
    };
    if (account.type === 'User') {
      account.html_url = profileUrl(value.html_url);
      for (const [field] of profileProperties) {
        const text = field === 'blog' ? profileUrl(value[field]) : profileText(value[field]);
        if (text) account[field] = text;
      }
    }
    return { state: 'ready', value: account };
  } catch {
    return { state: 'error', reason: 'invalid_response' };
  }
}

export async function probeGitHubEmails(account: GitHubAccount, signal?: AbortSignal): Promise<GitHubProbe<string[]>> {
  if (account.type !== 'User') {
    return { state: 'ready', value: [], guidance: 'GitHub associated email collection applies to user accounts.' };
  }
  const { missingScopes } = account;
  const { code, stdout, stderr } = await ghApi('user/emails', emailFlags, signal);
  if (code !== 0) {
    const failure = probeFailure<string[]>(stderr, '', true);
    if (failure.state === 'degraded' && failure.reason === 'permission_denied') {
      return { ...failure, guidance: describeGrant(missingScopes, true) };
    }
    return failure;
  }
  try {
    const pages = stdout
      .trim()
      .split(/\r?\n/)
      .map((page) => JSON.parse(page));
    if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page))) {
      return { state: 'error', reason: 'invalid_response' };
    }
    return { state: 'ready', value: githubVerifiedEmails(pages), guidance: describeGrant(missingScopes) };
  } catch {
    return { state: 'error', reason: 'invalid_response' };
  }
}

interface SetupStep {
  kind: 'install' | 'login';
  argv: readonly string[];
  timeoutMs: number;
  stdin?: 'inherit';
  isSatisfied(signal?: AbortSignal): Promise<boolean>;
}

export function githubSetupPlan(steps: SetupStep[] = []) {
  const host = githubHost();
  return {
    pluginDependencies: [],
    requiredEnvironment: [],
    profileFields: manifest.lifecycle.collectedData,
    steps,
    notes: manifest.lifecycle.setupNotes,
    verification: [
      { argv: ['gh', 'api', '--hostname', host, '--include', 'user'], timeoutMs: apiTimeoutMs },
      { argv: ['gh', 'api', '--hostname', host, ...emailFlags, 'user/emails'], timeoutMs: apiTimeoutMs },
    ],
  };
}

export function githubInstallArgv(platform = process.platform): string[] {
  return effects.find((effect) => effect.kind === 'install' && effect.platform === platform)?.argv ?? [];
}

function githubAuthorizationCommand(argv: readonly string[]): readonly string[] {
  const remote = process.env.SSH_CONNECTION || process.env.SSH_TTY;
  const linuxWithoutDesktop = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
  // gh still prints the device code and polls. It skips optional terminal prompts and browser launch.
  return process.platform !== 'win32' && (remote || linuxWithoutDesktop)
    ? ['env', 'GH_PROMPT_DISABLED=1', ...argv]
    : argv;
}

export async function prepareGitHubSetup(signal?: AbortSignal, options?: { force?: boolean }) {
  const account = await probeGitHubUser(signal);
  const steps: SetupStep[] = [];
  const host = githubHost();
  const scopes = host === 'github.com' ? githubScopeArgument : emailScope;
  if (account.state === 'setup_required' && account.reason === 'cli_missing') {
    const install = githubInstallArgv();
    if (install.length) {
      steps.push({
        kind: 'install',
        argv: install,
        timeoutMs: 300_000,
        isSatisfied: async () => Boolean(Bun.which('gh')),
      });
    }
  }
  if (account.state === 'setup_required' && !hasEnvironmentToken()) {
    steps.push({
      kind: 'login',
      argv: githubAuthorizationCommand(
        host === 'github.com'
          ? githubLogin
          : ['gh', 'auth', 'login', '--hostname', host, '--git-protocol', 'https', '--web', '--scopes', scopes],
      ),
      timeoutMs: 300_000,
      stdin: 'inherit',
      async isSatisfied(abort) {
        const latest = await probeGitHubUser(abort);
        if (githubHost() !== host) throw new Error('The GitHub host changed. Review a new setup plan.');
        if (latest.state === 'ready') return true;
        if (
          latest.state === 'setup_required' &&
          (latest.reason === 'not_authenticated' || latest.reason === 'expired') &&
          !hasEnvironmentToken()
        ) {
          return false;
        }
        throw new Error(latest.guidance ?? 'Check GitHub CLI availability and run xcsh plugin status github.');
      },
    });
  } else if (options?.force && !hasEnvironmentToken() && account.value?.missingScopes?.length) {
    const accountId = account.value.id;
    steps.push({
      kind: 'login',
      argv: githubAuthorizationCommand(['gh', 'auth', 'refresh', '--hostname', host, '--scopes', scopes]),
      timeoutMs: 300_000,
      stdin: 'inherit',
      async isSatisfied(abort) {
        const latest = await probeGitHubUser(abort);
        if (githubHost() !== host || latest.value?.id !== accountId || hasEnvironmentToken()) {
          throw new Error(latest.guidance ?? 'The GitHub credential changed. Review a new setup plan.');
        }
        return !latest.value?.missingScopes?.length;
      },
    });
  }
  return githubSetupPlan(steps);
}
