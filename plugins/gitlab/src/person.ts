import { gitLabHost } from './glab/scope';

export interface GitLabUser {
  id: number;
  username: string;
  bot?: boolean;
  user_type?: string;
  name?: string;
  web_url?: string;
}

function profileText(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const text = value.trim();
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reject terminal controls in provider profile values
  if (text && text.length <= 200 && !/[\x00-\x1f\x7f-\x9f]/.test(text)) return text;
}

export function parseGitLabUser(stdout: string): GitLabUser | undefined {
  try {
    const user = JSON.parse(stdout);
    if (user && Number.isSafeInteger(user.id) && user.id > 0 && profileText(user.username)) {
      return {
        id: user.id,
        username: user.username.trim(),
        ...(typeof user.bot === 'boolean' ? { bot: user.bot } : {}),
        ...(profileText(user.user_type) ? { user_type: user.user_type } : {}),
        ...(profileText(user.name) ? { name: user.name.trim() } : {}),
        ...(profileText(user.web_url) ? { web_url: user.web_url.trim() } : {}),
      };
    }
  } catch {
    // Raw provider output can contain private profile fields.
  }
}

function principalType(user: GitLabUser): 'user' | 'service' | 'unknown' {
  const type = user.user_type?.toLowerCase();
  if (user.bot === true || (type && /(?:^|_)(?:bot|service_account|ghost|automation)(?:_|$)/.test(type)))
    return 'service';
  if (type) return type === 'human' ? 'user' : 'unknown';
  return user.bot === false ? 'user' : 'unknown';
}

function profileUrl(user: GitLabUser): string | undefined {
  try {
    const url = new URL(user.web_url ?? '');
    if (
      url.origin === `https://${gitLabHost}` &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.toLowerCase() === `/${user.username.toLowerCase()}`
    )
      return url.href;
  } catch {
    return;
  }
}

export function gitLabAccountProfile(user: GitLabUser) {
  const type = principalType(user);
  const accounts = [{ provider: 'gitlab', identifier: String(user.id), principalType: type, username: user.username }];
  const name = type === 'user' ? profileText(user.name) : undefined;
  const url = type === 'user' ? profileUrl(user) : undefined;
  return {
    facts: {
      accounts,
      ...(url ? { sameAs: [url] } : {}),
      ...(name
        ? {
            additionalProperty: [
              { propertyID: 'gitlab_display_name', name: 'GitLab.com profile display name', value: name },
            ],
          }
        : {}),
    },
    observations: [],
  };
}

export function gitLabPersonCollector(probe: ReturnType<typeof import('./setup').gitLabSetup>['probe']) {
  return {
    id: 'gitlab',
    name: 'GitLab',
    timeoutMs: 35_000,
    available: async () => true,
    async collect(signal?: AbortSignal) {
      const result = await probe(signal);
      if (result.state === 'ready')
        return { ...gitLabAccountProfile(result.value), sourceState: { state: result.state } };
      const reason =
        result.reason === 'unsupported_host'
          ? 'dependency_missing'
          : result.reason === 'invalid_configuration'
            ? 'invalid_response'
            : result.reason;
      return {
        facts: {},
        observations: [],
        sourceState: {
          state: result.state,
          reason,
          ...('retryAfterMs' in result && result.retryAfterMs !== undefined
            ? { retryAt: new Date(Date.now() + result.retryAfterMs).toISOString() }
            : {}),
        },
      };
    },
  };
}
