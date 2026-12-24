import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import assert from 'node:assert/strict';
import manifest from '../.xcsh-plugin/plugin.json';
import github, {
  githubEmailProfile,
  githubUserProfile,
  githubVerifiedEmails,
  probeGitHubEmails,
  probeGitHubUser,
} from '../src/index';

const credentialVariables = ['GH_HOST', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'];
let previousCredentialEnvironment: Array<string | undefined>;

beforeEach(() => {
  previousCredentialEnvironment = credentialVariables.map((name) => process.env[name]);
  for (const name of credentialVariables) delete process.env[name];
});

afterEach(() => {
  credentialVariables.forEach((name, index) => {
    const value = previousCredentialEnvironment[index];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  });
});

const spawnResult = (exitCode: number, stdout = '', stderr = '') =>
  ({ exitCode, stdout: Buffer.from(stdout), stderr: Buffer.from(stderr) }) as ReturnType<typeof Bun.spawnSync>;

describe('GitHub person-profile contributions', () => {
  it('maps a user to schema-shaped account and identity facts without extra data', () => {
    expect(
      githubUserProfile({
        id: 4242,
        login: 'fixture-admin',
        html_url: 'https://github.com/fixture-admin',
        type: 'User',
      }),
    ).toEqual({
      facts: {
        accounts: [{ provider: 'github', identifier: '4242', principalType: 'user', username: 'fixture-admin' }],
        identifiers: { github: 'fixture-admin' },
        sameAs: ['https://github.com/fixture-admin'],
      },
      observations: [],
    });
  });

  it('does not promote service principals into person identifiers', () => {
    expect(githubUserProfile({ id: 84, login: 'fixture-bot', type: 'Bot' })).toEqual({
      facts: {
        accounts: [{ provider: 'github', identifier: '84', principalType: 'service', username: 'fixture-bot' }],
      },
      observations: [],
    });
  });

  it('normalizes and deduplicates verified email contributions', () => {
    expect(githubEmailProfile([' admin@example.com ', 'admin@example.com', 'ops@example.com'])).toEqual({
      facts: { email: ['admin@example.com', 'ops@example.com'] },
      observations: [],
    });
  });

  it('collects only verified non-empty email addresses from paginated GitHub responses', () => {
    expect(
      githubVerifiedEmails([
        [
          { email: 'verified@example.com', verified: true },
          { email: 'unverified@example.com', verified: false },
          { email: '', verified: true },
        ],
        [{ email: 'second@example.com', verified: true }],
      ]),
    ).toEqual(['verified@example.com', 'second@example.com']);
  });

  it.each([
    [
      'Not Found (HTTP 404)\nTo request access, run: gh auth refresh',
      { state: 'setup_required', reason: 'permission_denied' },
    ],
    ['Not Found (HTTP 404)', { state: 'degraded', reason: 'invalid_response' }],
    ['Resource not accessible (HTTP 403)', { state: 'unavailable', reason: 'permission_denied' }],
    ['API rate limit (HTTP 429)', { state: 'rate_limited', reason: 'rate_limited' }],
  ])('classifies the associated-email probe error %s', (stderr, expected) => {
    const spawn = spyOn(Bun, 'spawnSync').mockReturnValueOnce(spawnResult(1, '', stderr));
    try {
      expect(probeGitHubEmails()).toEqual(expected);
      expect(spawn).toHaveBeenCalledWith(['gh', 'api', '--paginate', '--slurp', 'user/emails']);
    } finally {
      spawn.mockRestore();
    }
  });

  it('repeats ready checks without invoking installation or login commands', () => {
    const calls: string[][] = [];
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      calls.push(command);
      if (command[0] === 'which') return spawnResult(0);
      return spawnResult(0, JSON.stringify({ id: 4242, login: 'fixture-admin', type: 'User' }));
    });
    try {
      expect(probeGitHubUser()).toMatchObject({ state: 'ready' });
      expect(probeGitHubUser()).toMatchObject({ state: 'ready' });
      expect(calls).toEqual([
        ['which', 'gh'],
        ['gh', 'api', 'user'],
        ['which', 'gh'],
        ['gh', 'api', 'user'],
      ]);
    } finally {
      spawn.mockRestore();
    }
  });

  it('returns normalized retry timing from a rate-limited readiness check', () => {
    const spawn = spyOn(Bun, 'spawnSync')
      .mockReturnValueOnce(spawnResult(0))
      .mockReturnValueOnce(spawnResult(1, '', 'HTTP 429\nretry-after: 2'));
    try {
      expect(probeGitHubUser()).toEqual({ state: 'rate_limited', reason: 'rate_limited', retryAfterMs: 2000 });
    } finally {
      spawn.mockRestore();
    }
  });
});

interface SetupIntegration {
  id: string;
  probe(): Promise<{ state: string; reason?: string }>;
  setup?: {
    steps: Array<{ kind: string; argv: string[]; isSatisfied(): Promise<boolean> }>;
  };
}

async function setupDefinitions(): Promise<Map<string, SetupIntegration>> {
  const definitions = new Map<string, SetupIntegration>();
  const spawn = spyOn(Bun, 'spawnSync').mockReturnValueOnce(spawnResult(1));
  try {
    await github({
      setLabel() {},
      on() {},
      integrations: {
        register(definition: SetupIntegration) {
          definitions.set(definition.id, definition);
        },
      },
    } as unknown as Parameters<typeof github>[0]);
    return definitions;
  } finally {
    spawn.mockRestore();
  }
}

describe('GitHub setup authorization', () => {
  it('publishes one reviewed plan that requests email access during login and refresh', async () => {
    const definitions = await setupDefinitions();
    const readiness = manifest.lifecycle.readiness.id;
    const definition = definitions.get(readiness);
    expect([...definitions.values()].filter((item) => item.setup).map((item) => item.id)).toEqual([readiness]);
    const commands = [
      ['gh', 'auth', 'login', '--scopes', 'user:email'],
      ['gh', 'auth', 'refresh', '--scopes', 'user:email'],
    ];
    expect(definition?.setup?.steps.filter((step) => step.kind === 'login').map((step) => step.argv)).toEqual(commands);
    expect(manifest.lifecycle.setupEffects.filter((step) => step.kind === 'login').map((step) => step.argv)).toEqual(
      commands,
    );
  });

  it('guides a signed-in account through a missing scope and becomes ready after authorization', async () => {
    const definitions = await setupDefinitions();
    const account = definitions.get('github');
    const email = definitions.get('github_email');
    assert(account && email?.setup);
    const setupSteps = email.setup.steps.filter((step) => step.kind === 'login');
    let emailResult = spawnResult(1, '', 'Not Found (HTTP 404)\\nTo request access, run: gh auth refresh');
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command.includes('user/emails')) return emailResult;
      return command[0] === 'gh' ? spawnResult(0, '{"id":4242,"login":"fixture"}') : spawnResult(0);
    });
    try {
      expect(await account.probe()).toMatchObject({ state: 'ready' });
      expect(await email.probe()).toMatchObject({ state: 'setup_required', reason: 'permission_denied' });
      expect(await setupSteps[0].isSatisfied()).toBe(true);
      expect(await setupSteps[1].isSatisfied()).toBe(false);

      emailResult = spawnResult(0, '[[{"email":"verified@example.com","verified":true}]]');
      expect(await email.probe()).toMatchObject({ state: 'ready' });
      expect(await setupSteps[1].isSatisfied()).toBe(true);
    } finally {
      spawn.mockRestore();
    }
  });

  it('signs in when needed and skips refresh when login grants the scope', async () => {
    const definitions = await setupDefinitions();
    const email = definitions.get('github_email');
    assert(email?.setup);
    const [login, refresh] = email.setup.steps.filter((step) => step.kind === 'login');
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command.includes('user/emails')) return spawnResult(0, '[[]]');
      return command[0] === 'gh' ? spawnResult(1, '', 'gh auth login required') : spawnResult(0);
    });
    try {
      expect(await email.probe()).toMatchObject({ state: 'setup_required', reason: 'not_authenticated' });
      expect(await login.isSatisfied()).toBe(false);
      expect(await refresh.isSatisfied()).toBe(true);
    } finally {
      spawn.mockRestore();
    }
  });

  it('keeps an environment credential out of the refresh flow', async () => {
    const definitions = await setupDefinitions();
    const email = definitions.get('github_email');
    assert(email?.setup);
    const [, refresh] = email.setup.steps.filter((step) => step.kind === 'login');
    process.env.GH_TOKEN = 'test-credential';
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command.includes('user/emails')) {
        return spawnResult(1, '', 'Not Found (HTTP 404)\nTo request access, run: gh auth refresh');
      }
      return command[0] === 'gh' ? spawnResult(0, '{"id":4242,"login":"fixture"}') : spawnResult(0);
    });
    try {
      expect(await email.probe()).toMatchObject({ state: 'unavailable', reason: 'permission_denied' });
      await expect(refresh.isSatisfied()).rejects.toThrow('credential supplied by the environment');
    } finally {
      spawn.mockRestore();
    }
  });
});
