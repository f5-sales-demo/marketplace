import { afterEach, beforeEach, expect, test } from 'bun:test';
import { awsAccountProfile, awsPersonCollector } from '../src/person';
import { awsSetup } from '../src/setup';

const selectionVariables = ['AWS_PROFILE', 'AWS_DEFAULT_PROFILE', 'AWS_REGION', 'AWS_DEFAULT_REGION'] as const;
const original = Object.fromEntries(selectionVariables.map((name) => [name, process.env[name]]));

beforeEach(() => {
  for (const name of selectionVariables) delete process.env[name];
});

afterEach(() => {
  for (const name of selectionVariables) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
});

function fixture(initial = { cli: true, authenticated: true, sso: true, configuredRegion: 'us-east-2' }) {
  const state = { ...initial, failure: '', arn: 'arn:aws:sts::123456789012:assumed-role/Example/session' };
  const calls: string[][] = [];
  const plan = awsSetup(
    {
      async exec(_cmd, args) {
        calls.push(args);
        if (args[0] === 'sts') {
          if (!state.authenticated)
            return { code: 255, stderr: state.failure || 'Error loading SSO Token: token expired', stdout: '' };
          return {
            code: 0,
            stderr: '',
            stdout: JSON.stringify({ Account: '123456789012', Arn: state.arn, UserId: 'synthetic' }),
          };
        }
        if (args[2] === 'region') return { code: 0, stderr: '', stdout: state.configuredRegion };
        if (args[2] === 'sso_session' && state.sso) return { code: 0, stderr: '', stdout: 'fixture-sso' };
        return { code: 1, stderr: '', stdout: '' };
      },
    },
    () => (state.cli ? '/fixture/aws' : null),
  );
  return { ...plan, state, calls };
}

test('ready existing credentials yield no installation or login actions on repeated setup', async () => {
  process.env.AWS_PROFILE = 'saved';
  const { probe, prepareSetup, calls } = fixture();
  expect(await probe()).toMatchObject({
    state: 'ready',
    value: { Account: '123456789012', profile: 'saved', region: 'us-east-2' },
  });
  expect((await prepareSetup()).steps).toEqual([]);
  expect((await prepareSetup()).steps).toEqual([]);
  expect(calls[0]).toEqual(['sts', 'get-caller-identity', '--output', 'json']);
  expect(calls.some((args) => args[0] === 'sso')).toBe(false);
});

test('a missing CLI can be installed once and only the selected expired SSO profile needs sign-in', async () => {
  process.env.AWS_PROFILE = 'target';
  const { prepareSetup, state } = fixture({
    cli: false,
    authenticated: false,
    sso: true,
    configuredRegion: 'us-east-2',
  });
  const plan = await prepareSetup();
  const [install, login] = plan.steps;
  expect(install.kind).toBe('install');
  expect(await install.isSatisfied()).toBe(false);
  state.cli = true;
  expect(await install.isSatisfied()).toBe(true);
  expect(await login.isSatisfied()).toBe(false);
  expect(login.argv).toEqual(['aws', 'sso', 'login', '--use-device-code', '--no-browser', '--profile', 'target']);
  state.authenticated = true;
  expect(await login.isSatisfied()).toBe(true);
});

test('an authentication failure on a non-SSO profile plans no browser effect', async () => {
  const { prepareSetup, state } = fixture({
    cli: true,
    authenticated: false,
    sso: false,
    configuredRegion: 'us-east-2',
  });
  state.failure = 'Unable to locate credentials';
  expect((await prepareSetup()).steps).toEqual([]);
});

test('changing the profile or the configured region invalidates a reviewed setup', async () => {
  process.env.AWS_PROFILE = 'target';
  const { prepareSetup, state } = fixture({
    cli: true,
    authenticated: false,
    sso: true,
    configuredRegion: 'us-east-2',
  });
  const setup = await prepareSetup();
  expect(setup.steps).toHaveLength(1);
  process.env.AWS_PROFILE = 'other';
  await expect(setup.validate()).rejects.toThrow('AWS profile or region changed');
  process.env.AWS_PROFILE = 'target';
  state.configuredRegion = 'us-west-2';
  await expect(setup.steps[0].isSatisfied()).rejects.toThrow('AWS configured region changed');
});

test.each([
  ['permission denied (403 Forbidden)', 'unavailable', 'permission_denied'],
  ['Could not connect to endpoint', 'unavailable', 'network'],
  ['HTTP 429\nRetry-After: 120', 'rate_limited', 'rate_limited'],
])('a provider failure remains distinct from login: %s', async (failure, state, reason) => {
  const aws = fixture();
  aws.state.authenticated = false;
  aws.state.failure = failure;
  expect(await aws.probe()).toMatchObject({ state, reason });
  await expect(aws.prepareSetup()).rejects.toThrow('authentication could not be verified');
});

test('Person reports scope drift using a supported reason while readiness keeps the configuration reason', async () => {
  process.env.AWS_REGION = 'us-east-2';
  const probes = awsSetup(
    {
      async exec() {
        process.env.AWS_REGION = 'us-west-2';
        return {
          code: 0,
          stderr: '',
          stdout: JSON.stringify({ Account: '123456789012', Arn: 'arn:aws:iam::123456789012:user/fixture' }),
        };
      },
    },
    () => '/fixture/aws',
  );
  expect(await probes.probe()).toEqual({ state: 'unavailable', reason: 'invalid_configuration' });
  process.env.AWS_REGION = 'us-east-2';
  expect(await awsPersonCollector(probes.probe).collect()).toEqual({
    facts: {},
    observations: [],
    sourceState: { state: 'unavailable', reason: 'invalid_response' },
  });
});

test('Person preserves AWS account associations and skips claims that STS cannot verify', async () => {
  const aws = fixture();
  const collector = awsPersonCollector(aws.probe);
  expect(await collector.collect()).toEqual({
    facts: {
      accounts: [{ provider: 'aws', identifier: aws.state.arn, principalType: 'role', accountId: '123456789012' }],
    },
    observations: [],
    sourceState: { state: 'ready' },
  });
  aws.state.arn = 'arn:aws:iam::123456789012:user/fixture';
  expect((await collector.collect()).facts.accounts?.[0]).toMatchObject({
    identifier: aws.state.arn,
    principalType: 'user',
  });
  expect(
    awsAccountProfile({ Account: '123456789012', Arn: 'arn:aws:iam::123456789012:root', UserId: '' }).facts.accounts[0]
      .principalType,
  ).toBe('unknown');
  aws.state.authenticated = false;
  aws.state.failure = 'AccessDenied';
  expect(await collector.collect()).toEqual({
    facts: {},
    observations: [],
    sourceState: { state: 'unavailable', reason: 'permission_denied' },
  });
});
