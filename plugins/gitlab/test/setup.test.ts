import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { resolveProject, saveConfig } from '../src/glab/config';
import { gitLabAccountProfile, gitLabPersonCollector } from '../src/person';
import { gitLabSetup } from '../src/setup';

const response = (stdout = '', code = 0, stderr = '') => ({ stdout, code, stderr });
const host = 'gitlab.com';
const account = {
  id: 101,
  username: 'fixture-user',
  bot: false,
  name: 'Fixture User',
  web_url: 'https://gitlab.com/fixture-user',
};

async function inFixture(run: (cwd: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'gitlab-parity-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function hostFixture(cwd: string) {
  let installed = true;
  let current = response(JSON.stringify(account));
  let apiHost = host;
  const calls: string[][] = [];
  const effects: string[] = [];
  const setup = gitLabSetup(
    {
      cwd,
      async exec(_command, args) {
        calls.push(args);
        if (args[0] === 'config') {
          if (args[2] === 'api_host') return response(apiHost);
          if (args[2] === 'api_protocol') return response('https');
          if (args[2] === 'subfolder') return response();
          throw new Error('unexpected config key');
        }
        expect(args).toEqual(['api', 'user', '--hostname', host]);
        return current;
      },
    },
    () => (installed ? '/fixture/bin/glab' : null),
  );

  return {
    setup,
    calls,
    effects,
    unavailable: () => {
      installed = false;
    },
    reject: (message: string) => {
      current = response('', 1, message);
    },
    change: (value: object) => {
      current = response(JSON.stringify(value));
    },
    redirect: () => {
      apiHost = 'fixture.invalid';
    },
    async apply(plan: Awaited<ReturnType<typeof setup.prepareSetup>>) {
      await plan.validate();
      for (const step of plan.steps) {
        if (await step.isSatisfied()) continue;
        effects.push(step.kind);
        if (step.kind === 'install') installed = true;
        if (step.kind === 'login') {
          expect(step.argv).toEqual([
            'glab',
            'auth',
            'login',
            '--hostname',
            host,
            '--api-host',
            host,
            '--api-protocol',
            'https',
            '--git-protocol',
            'https',
            '--web',
          ]);
          current = response(JSON.stringify(account));
        }
      }
      return setup.probe();
    },
  };
}

test('ready setup and reinstall retain satisfied prerequisites and credentials', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    for (let i = 0; i < 2; i++) {
      const plan = await fixture.setup.prepareSetup();
      expect(plan.steps).toEqual([]);
      expect(await fixture.apply(plan)).toEqual({ state: 'ready', value: account });
    }
    expect(fixture.effects).toEqual([]);
  });
});

test('missing prerequisite is installed once, then a needed GitLab.com sign-in runs once', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    fixture.unavailable();
    fixture.reject('HTTP 401 Unauthorized');
    const plan = await fixture.setup.prepareSetup();
    expect(plan.steps.map((step) => step.kind)).toEqual(['install', 'login']);
    if (process.platform === 'linux') expect(plan.steps[0].argv.slice(0, 2)).toEqual(['sudo', '-n']);
    expect(await fixture.apply(plan)).toMatchObject({ state: 'ready' });
    expect(fixture.effects).toEqual(['install', 'login']);
    expect((await fixture.setup.prepareSetup()).steps).toEqual([]);
  });
});

test('permission, throttle, transport, and invalid payload failures cause no setup effects', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    for (const [error, status] of [
      ['HTTP 403 Forbidden', { state: 'unavailable', reason: 'permission_denied' }],
      ['HTTP 429\nRetry-After: 13', { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: 13_000 }],
      ['network connection error', { state: 'unavailable', reason: 'network' }],
      ['failed to read the access token from keyring', { state: 'error', reason: 'invalid_configuration' }],
    ] as const) {
      fixture.reject(error);
      expect(await fixture.setup.probe()).toMatchObject(status);
      await expect(fixture.setup.prepareSetup()).rejects.toThrow();
    }
    fixture.change({ id: 1, username: [] });
    expect(await fixture.setup.probe()).toEqual({ state: 'error', reason: 'invalid_response' });
    expect(fixture.effects).toEqual([]);
  });
});

test('scope drift after setup review blocks all effects, including installation and login', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    fixture.reject('HTTP 401 Unauthorized');
    const plan = await fixture.setup.prepareSetup();
    fixture.calls.length = 0;
    fixture.redirect();
    await expect(fixture.apply(plan)).rejects.toThrow('https://gitlab.com');
    expect(fixture.calls.every((args) => args[0] === 'config')).toBe(true);
    expect(await fixture.setup.probe()).toEqual({ state: 'unavailable', reason: 'unsupported_host' });
    expect(fixture.effects).toEqual([]);
  });
});

test('invalid configured and environment hosts stop before any glab command', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    await saveConfig(cwd, { hostname: host, project: 'fixture/project', perPage: 30, defaultState: 'opened' });
    const filename = join(cwd, '.xcsh', 'glab-config.json');
    await writeFile(filename, JSON.stringify({ hostname: 'fixture.invalid' }));
    expect(await fixture.setup.probe()).toMatchObject({ reason: 'unsupported_host' });
    await expect(fixture.setup.prepareSetup()).rejects.toThrow('Select GitLab.com');
    expect(fixture.calls).toEqual([]);

    await writeFile(filename, JSON.stringify({ hostname: host }));
    const original = process.env.GITLAB_HOST;
    try {
      process.env.GITLAB_HOST = 'https://fixture.invalid';
      expect(await fixture.setup.probe()).toMatchObject({ reason: 'unsupported_host' });
      expect(fixture.calls).toEqual([]);
    } finally {
      if (original === undefined) delete process.env.GITLAB_HOST;
      else process.env.GITLAB_HOST = original;
    }
  });
});

test('project settings stay workspace scoped and explicit project takes precedence', async () => {
  await inFixture(async (cwd) => {
    const fixtureHome = join(cwd, 'home');
    const globalConfig = join(fixtureHome, '.xcsh', 'agent', 'glab-config.json');
    const legacy = JSON.stringify({ hostname: host, project: 'old/workspace' });
    await mkdir(dirname(globalConfig), { recursive: true });
    await writeFile(globalConfig, legacy);
    const originalHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    try {
      process.env.HOME = fixtureHome;
      process.env.USERPROFILE = fixtureHome;
      await saveConfig(cwd, { hostname: host, project: 'fixture/group/project', perPage: 30, defaultState: 'opened' });
      expect(await resolveProject(undefined, cwd)).toBe('fixture/group/project');
      expect(await resolveProject(undefined, fixtureHome)).toBeNull();
      expect(await resolveProject('https://gitlab.com/explicit/group/project.git', cwd)).toBe('explicit/group/project');
      await expect(resolveProject('https://gitlab.com.fixture.invalid/other/project', cwd)).rejects.toThrow(
        'GitLab.com',
      );
      expect(await readFile(globalConfig, 'utf8')).toEqual(legacy);
    } finally {
      for (const [name, value] of Object.entries(originalHome)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

test('Person keeps identifiers stable and takes human claims from the same authenticated response', async () => {
  await inFixture(async (cwd) => {
    const fixture = hostFixture(cwd);
    const collector = gitLabPersonCollector(fixture.setup.probe);
    expect(await collector.collect()).toMatchObject({
      sourceState: { state: 'ready' },
      facts: {
        accounts: [{ provider: 'gitlab', identifier: '101', principalType: 'user', username: 'fixture-user' }],
        sameAs: ['https://gitlab.com/fixture-user'],
        additionalProperty: [
          { propertyID: 'gitlab_display_name', name: 'GitLab.com profile display name', value: 'Fixture User' },
        ],
      },
    });
    for (const [user, type] of [
      [{ ...account, bot: true }, 'service'],
      [{ ...account, bot: false, user_type: 'service_account' }, 'service'],
      [{ ...account, bot: undefined }, 'unknown'],
    ] as const) {
      expect(gitLabAccountProfile(user).facts).toEqual({
        accounts: [{ provider: 'gitlab', identifier: '101', principalType: type, username: 'fixture-user' }],
      });
    }
    fixture.change({
      ...account,
      id: 102,
      username: 'changed-user',
      name: 'Changed User',
      web_url: 'https://gitlab.com/fixture-user',
    });
    const changed = await collector.collect();
    expect(changed.facts).not.toHaveProperty('sameAs');
    expect(changed.facts.accounts?.[0]).toMatchObject({ identifier: '102', username: 'changed-user' });
    fixture.reject('HTTP 403 Forbidden');
    expect(await collector.collect()).toEqual({
      facts: {},
      observations: [],
      sourceState: { state: 'unavailable', reason: 'permission_denied' },
    });
  });
});
