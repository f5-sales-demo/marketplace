import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import manifest from '../.xcsh-plugin/plugin.json';
import {
  githubEmailProfile,
  githubInstallArgv,
  githubRequestedScopes,
  githubUserProfile,
  githubVerifiedEmails,
  missingGitHubScopes,
  prepareGitHubSetup,
  probeGitHubEmails,
  probeGitHubUser,
} from '../src/setup';

const setupEnvironment = [
  'GH_HOST',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'SSH_CONNECTION',
  'SSH_TTY',
  'DISPLAY',
  'WAYLAND_DISPLAY',
];
let previousCredentialEnvironment: Array<string | undefined>;

beforeEach(() => {
  previousCredentialEnvironment = setupEnvironment.map((name) => process.env[name]);
  for (const name of setupEnvironment) delete process.env[name];
  process.env.DISPLAY = ':1';
});

afterEach(() => {
  setupEnvironment.forEach((name, index) => {
    const value = previousCredentialEnvironment[index];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  });
});

const fixtureUser = '{"id":4242,"login":"fixture-admin","type":"User"}';
const userResponse = (scopes: string) => 'HTTP/2.0 200 OK\r\nX-Oauth-Scopes: ' + scopes + '\r\n\r\n' + fixtureUser;
const spawnResult = (code: number, stdout = '', stderr = '') =>
  ({
    exited: Promise.resolve(code),
    stdout: new Response(stdout).body,
    stderr: new Response(stderr).body,
  }) as unknown as ReturnType<typeof Bun.spawn>;

let spawn: ReturnType<typeof spyOn<typeof Bun, 'spawn'>>;
let which: ReturnType<typeof spyOn<typeof Bun, 'which'>>;

beforeEach(() => {
  spawn = spyOn(Bun, 'spawn').mockImplementation(() => spawnResult(0, userResponse(githubRequestedScopes.join(','))));
  which = spyOn(Bun, 'which').mockReturnValue('/test/bin/gh');
});

afterEach(() => {
  spawn.mockRestore();
  which.mockRestore();
});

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

  it('projects bounded profile claims from the authenticated user response', async () => {
    spawn.mockImplementation(() =>
      spawnResult(
        0,
        JSON.stringify({
          id: 4242,
          login: 'fixture-admin',
          type: 'User',
          html_url: 'https://github.com/fixture-admin',
          name: '  Fixture Ana María de la Cruz  ',
          company: '@fixture-org',
          location: 'Fixture City, ZZ',
          bio: 'A'.repeat(500),
          blog: 'https://fixture.example.test/about',
          twitter_username: 'fixture-handle',
          email: 'unverified@example.test',
          unrelated: 'ignored',
        }),
      ),
    );
    const result = await probeGitHubUser();
    if (result.state !== 'ready') throw new Error('Expected the synthetic account probe to succeed');
    const account = result.value;
    expect(account).not.toHaveProperty('email');
    expect(account).not.toHaveProperty('unrelated');
    expect(githubUserProfile(account).facts).toEqual({
      accounts: [{ provider: 'github', identifier: '4242', principalType: 'user', username: 'fixture-admin' }],
      additionalProperty: [
        { propertyID: 'github_display_name', name: 'GitHub display name', value: 'Fixture Ana María de la Cruz' },
        { propertyID: 'github_company', name: 'GitHub company', value: '@fixture-org' },
        { propertyID: 'github_location', name: 'GitHub location', value: 'Fixture City, ZZ' },
        { propertyID: 'github_bio', name: 'GitHub bio', value: 'A'.repeat(500) },
        { propertyID: 'github_website', name: 'GitHub website', value: 'https://fixture.example.test/about' },
        { propertyID: 'github_twitter_handle', name: 'GitHub X handle', value: 'fixture-handle' },
      ],
      identifiers: { github: 'fixture-admin' },
      sameAs: ['https://github.com/fixture-admin'],
    });
  });

  it('ignores empty and malformed claims, oversized text, and non-web or credential URLs', () => {
    const { facts } = githubUserProfile({
      id: 4242,
      login: 'fixture-admin',
      type: 'User',
      html_url: 'javascript:void(0)',
      name: ' '.repeat(3),
      bio: 'A'.repeat(4097),
      blog: 'https://fixture:synthetic@fixture.example.test',
      twitter_username: 'fixture-handle',
    });
    expect(facts.sameAs).toBeUndefined();
    expect(facts.additionalProperty).toEqual([
      { propertyID: 'github_twitter_handle', name: 'GitHub X handle', value: 'fixture-handle' },
    ]);
  });

  it('only collects verified emails for a confirmed user principal', async () => {
    for (const type of [undefined, 'Bot', 'Organization']) {
      const account = { id: 42, login: 'fixture-account', name: 'Fixture Name', type };
      expect(githubUserProfile(account).facts).toEqual({
        accounts: [
          {
            provider: 'github',
            identifier: '42',
            username: 'fixture-account',
            principalType: type === 'Bot' ? 'service' : 'unknown',
          },
        ],
      });
      expect(await probeGitHubEmails(account)).toMatchObject({ state: 'ready', value: [] });
    }
    expect(spawn).not.toHaveBeenCalled();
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
});

describe('GitHub setup authorization', () => {
  it('declares exactly one terminal device sign-in for a fresh profile', async () => {
    spawn.mockImplementation(() => spawnResult(4, '', 'To get started, run gh auth login'));
    const plan = await prepareGitHubSetup(undefined, { force: true });
    const device = manifest.lifecycle.setupEffects.find((effect) => effect.kind === 'login');
    expect(plan.steps.map((step) => step.argv)).toEqual([device?.argv]);
    expect(plan.steps[0].stdin).toBe('inherit');
    expect(device?.argv).toContain('--web');
    expect(await plan.steps[0].isSatisfied()).toBe(false);
    expect(githubRequestedScopes).toContain('workflow');
    expect(githubRequestedScopes).toContain('user');
    expect(githubRequestedScopes).toContain('delete_repo');
  });

  it.skipIf(process.platform === 'win32')('prints a device URL on SSH and skips remote browser launch', async () => {
    process.env.SSH_TTY = '/dev/pts/1';
    spawn.mockImplementation(() => spawnResult(4, '', 'To get started, run gh auth login'));
    const device = manifest.lifecycle.setupEffects.find((effect) => effect.kind === 'login');
    const [step] = (await prepareGitHubSetup()).steps;
    expect(step.argv).toEqual(['env', 'GH_PROMPT_DISABLED=1', ...device!.argv]);
    expect(step.stdin).toBe('inherit');
  });

  it('bootstraps a missing CLI before sign-in and rechecks installation', async () => {
    which.mockReturnValue(null);
    const plan = await prepareGitHubSetup();
    expect(plan.steps.map((step) => step.kind)).toEqual(['install', 'login']);
    expect(plan.steps[0].argv).toEqual(githubInstallArgv());
    expect(await plan.steps[0].isSatisfied()).toBe(false);
    which.mockReturnValue('/test/bin/gh');
    expect(await plan.steps[0].isSatisfied()).toBe(true);
    expect(await plan.steps[1].isSatisfied()).toBe(true);
  });

  it('recognizes scopes GitHub normalizes and skips a forced refresh for the complete grant', async () => {
    const normalized = githubRequestedScopes.filter((scope) => !['admin:repo_hook', 'security_events'].includes(scope));
    spawn.mockImplementation(() => spawnResult(0, userResponse(normalized.join(', '))));
    expect(missingGitHubScopes('user', ['user:email'])).toEqual([]);
    expect((await probeGitHubUser()).value?.missingScopes).toEqual([]);
    expect((await prepareGitHubSetup(undefined, { force: true })).steps).toEqual([]);
  });

  it('reuses saved partial grants until explicit force, then uses the same reviewed scope list', async () => {
    spawn.mockImplementation(() => spawnResult(0, userResponse('repo, user')));
    expect((await prepareGitHubSetup()).steps).toEqual([]);
    expect((await prepareGitHubSetup()).steps).toEqual([]);
    const plan = await prepareGitHubSetup(undefined, { force: true });
    expect(plan.steps.map((step) => step.argv)).toEqual([
      ['gh', 'auth', 'refresh', '--hostname', 'github.com', '--scopes', githubRequestedScopes.join(',')],
    ]);
    expect(await plan.steps[0].isSatisfied()).toBe(false);
    spawn.mockImplementation(() => spawnResult(0, userResponse(githubRequestedScopes.join(','))));
    expect(await plan.steps[0].isSatisfied()).toBe(true);
  });

  it('keeps account access and reports a missing grant if GitHub denies the email read', async () => {
    spawn.mockImplementation(() => spawnResult(0, userResponse('repo')));
    const account = await probeGitHubUser();
    if (account.state !== 'ready') throw new Error('Expected the synthetic account probe to succeed');
    spawn.mockImplementation(() => spawnResult(1, '', 'Not Found (HTTP 404)'));
    const email = await probeGitHubEmails(account.value);
    expect(email).toMatchObject({ state: 'degraded', reason: 'permission_denied' });
    expect(email.guidance).toContain('Missing GitHub OAuth scopes');
    expect(email.guidance).not.toContain('fixture-admin');
  });

  it('collects verified email facts from every page with the Ubuntu GitHub CLI flags', async () => {
    spawn.mockImplementation(() =>
      spawnResult(
        0,
        '[{"email":"first@example.com","verified":true}]\n[{"email":"second@example.com","verified":true},{"email":"unverified@example.com","verified":false}]\n',
      ),
    );
    const email = await probeGitHubEmails({
      id: 4242,
      login: 'fixture-admin',
      type: 'User',
      missingScopes: ['workflow'],
    });
    expect(email).toMatchObject({ state: 'ready', value: ['first@example.com', 'second@example.com'] });
    expect(email.guidance).toContain('Missing GitHub OAuth scopes: workflow');
    expect(email.guidance).not.toContain('@example.com');
    expect(spawn.mock.calls[0][0]).toEqual([
      'gh',
      'api',
      '--hostname',
      'github.com',
      '--paginate',
      '--jq',
      '@json',
      'user/emails',
    ]);
  });

  it('reuses environment credentials and identifies rejected credentials without starting authorization', async () => {
    process.env.GH_TOKEN = 'test-credential';
    spawn.mockImplementation(() => spawnResult(0, userResponse('repo')));
    expect((await prepareGitHubSetup(undefined, { force: true })).steps).toEqual([]);
    spawn.mockImplementation(() => spawnResult(1, 'HTTP/2.0 401 Unauthorized\r\n\r\n', 'Bad credentials (HTTP 401)'));
    const account = await probeGitHubUser();
    expect(account).toMatchObject({ state: 'unavailable', reason: 'permission_denied' });
    expect(account.guidance).toContain('Replace the rejected GitHub environment credential at its source');
    expect((await prepareGitHubSetup()).steps).toEqual([]);
  });

  it('recovers a rejected saved login through one device authorization', async () => {
    spawn.mockImplementation(() => spawnResult(1, 'HTTP/2.0 401 Unauthorized\r\n\r\n', 'Bad credentials (HTTP 401)'));
    const plan = await prepareGitHubSetup();
    expect(plan.steps.map((step) => step.argv.slice(0, 3))).toEqual([['gh', 'auth', 'login']]);
  });

  it('uses active enterprise environment credentials without requesting GitHub.com scopes', async () => {
    process.env.GH_HOST = 'github.example.com';
    process.env.GH_ENTERPRISE_TOKEN = 'test-credential';
    spawn.mockImplementation(() => spawnResult(0, userResponse('user')));
    expect((await probeGitHubUser()).value?.missingScopes).toEqual([]);
    expect(spawn.mock.calls[0][0]).toEqual(['gh', 'api', '--hostname', 'github.example.com', '--include', 'user']);
    expect((await prepareGitHubSetup(undefined, { force: true })).steps).toEqual([]);
  });

  it('identifies rate limits from headers and gives a distinct connectivity action', async () => {
    spawn.mockImplementation(() =>
      spawnResult(1, 'HTTP/2.0 403 Forbidden\r\nX-RateLimit-Remaining: 0\r\nRetry-After: 2\r\n\r\n'),
    );
    expect(await probeGitHubUser()).toMatchObject({ state: 'rate_limited', retryAfterMs: 2000 });
    expect(spawn.mock.calls.map(([argv]) => argv)).toEqual([
      ['gh', 'api', '--hostname', 'github.com', '--include', 'user'],
    ]);
    expect((await prepareGitHubSetup()).steps).toEqual([]);
    spawn.mockImplementation(() => spawnResult(1, '', 'dial tcp: lookup api.github.com: no such host'));
    expect(await probeGitHubUser()).toMatchObject({ state: 'unavailable', reason: 'network' });
    expect((await prepareGitHubSetup()).steps).toEqual([]);
  });
});
