import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import * as typebox from '@sinclair/typebox';
import {
  configurePersonProfile,
  configureSalesforceExecutor,
  discoverSalesforceContext,
} from '../src/context/salesforce-context';
import factory from '../src/index';
import { makeExecApi } from '../src/tools/shared';

afterEach(() => {
  configureSalesforceExecutor();
  configurePersonProfile();
});
describe('Salesforce host setup', () => {
  it('prepares the shared plan at review time and keeps browser authentication', async () => {
    const definitions: Array<{
      id: string;
      prepareSetup?: () => Promise<unknown>;
      setup: { steps: Array<{ argv: string[] }> };
    }> = [];
    const calls: unknown[] = [];
    await factory({
      setLabel() {},
      personProfile: { get: async () => ({ facts: {} }) },
      host: { findExecutable: () => undefined },
      software: {
        prepareSetup: async (recipe: unknown, plan: unknown) => {
          calls.push(recipe);
          return plan;
        },
      },
      integrations: {
        register: (definition: never) => {
          definitions.push(definition);
          return { get: async () => ({ state: 'setup_required' }) };
        },
      },
      on() {},
      logger: { debug() {} },
    } as never);
    expect(calls).toHaveLength(0);
    expect(definitions[0].prepareSetup).toBeFunction();
    await definitions[0].prepareSetup?.();
    expect(calls[0]).toMatchObject({ executable: 'sf', brew: { package: 'sf' }, archive: { executable: 'bin/sf' } });
    expect(calls[0]).not.toHaveProperty('winget');
    expect(definitions[0].setup.steps).toHaveLength(1);
    expect(definitions[0].setup.steps[0].argv).toEqual(['sf', 'org', 'login', 'web', '--set-default']);
  });
  it('discovers identity and optional context through the injected resolved executor', async () => {
    const calls: string[][] = [];
    configurePersonProfile(async () => ({}));
    configureSalesforceExecutor(async (argv, signal) => {
      expect(signal).toBeDefined();
      calls.push(argv);
      const result =
        argv[0] === 'org'
          ? {
              id: '00D000000000001',
              username: 'user@example.com',
              instanceUrl: 'https://example.com',
              alias: 'synthetic',
            }
          : argv[0] === 'sobject'
            ? {
                name: 'Opportunity',
                queryable: true,
                fields: ['Id', 'Amount', 'OwnerId', 'IsClosed', 'IsWon', 'CloseDate'].map((name) => ({
                  name,
                  type: name === 'Amount' ? 'currency' : 'string',
                })),
              }
            : {
                done: true,
                records: argv.includes("SELECT Id, UserType FROM User WHERE Username = 'user@example.com' LIMIT 1")
                  ? [{ Id: '005000000000001', UserType: 'Standard' }]
                  : [],
              };
      return { stdout: JSON.stringify({ status: 0, result }), stderr: '', exitCode: 0 };
    });
    expect(await discoverSalesforceContext()).toMatchObject({ userId: '005000000000001', orgId: '00D000000000001' });
    expect(calls).toContainEqual(['org', 'display', '--json']);
  });
  it('cancellation prevents context discovery from launching commands', async () => {
    let calls = 0;
    configureSalesforceExecutor(async () => {
      calls++;
      return { stdout: '', stderr: '', exitCode: 0 };
    });
    await expect(discoverSalesforceContext(AbortSignal.abort())).rejects.toThrow();
    expect(calls).toBe(0);
  });
  it('tools launch the host-resolved executable with a bounded signal', async () => {
    const child = { stdout: new Blob(['{}']).stream(), stderr: new Blob(['']).stream(), exited: Promise.resolve(0) };
    const spawn = spyOn(Bun, 'spawn').mockReturnValue(child as never);
    try {
      await makeExecApi('/tmp', () => '/opt/homebrew/bin/sf').exec('sf', ['org', 'display']);
      expect(spawn.mock.calls[0][0]).toEqual(['/opt/homebrew/bin/sf', 'org', 'display']);
      expect(spawn.mock.calls[0][1]).toMatchObject({ signal: expect.any(AbortSignal) });
    } finally {
      spawn.mockRestore();
    }
  });
});

it('an unavailable discovery executor never starts commands', async () => {
  configureSalesforceExecutor();
  expect(await discoverSalesforceContext()).toBeNull();
});

it('in-flight context cancellation reaches every child and rejects discovery', async () => {
  const controller = new AbortController();
  let launched = 0;
  configureSalesforceExecutor(async (argv, signal) => {
    launched++;
    if (argv[0] === 'org')
      return {
        stdout: JSON.stringify({
          status: 0,
          result: { id: '00D000000000001', username: 'user@example.com', instanceUrl: 'https://example.com' },
        }),
        stderr: '',
        exitCode: 0,
      };
    if (argv[0] === 'data')
      return {
        stdout: JSON.stringify({ status: 0, result: { records: [{ Id: '005000000000001' }], done: true } }),
        stderr: '',
        exitCode: 0,
      };
    return new Promise((resolve) => {
      signal?.addEventListener('abort', () => resolve({ stdout: '', stderr: '', exitCode: -1 }));
      if (launched === 3) controller.abort();
    });
  });
  await expect(discoverSalesforceContext(controller.signal)).rejects.toThrow();
  expect(launched).toBe(3);
});

it('registers eight tools with the resolved executable', async () => {
  const names: string[] = [];
  await factory({
    presentation,
    typebox,
    host: { findExecutable: () => '/opt/homebrew/bin/sf' },
    software: { prepareSetup: async (_recipe, plan) => plan },
    personProfile: { get: async () => ({ facts: {} }) },
    integrations: { register: () => ({ get: async () => ({ state: 'setup_required' }) }) },
    exec: async () => {
      throw new Error('Factory must not authenticate');
    },
    setLabel() {},
    registerTool: (tool) => names.push((tool as { name: string }).name),
    on() {},
    logger: { debug() {} },
  });
  expect(names).toEqual([
    'sf_query',
    'sf_describe',
    'sf_org_display',
    'sf_pipeline_report',
    'sf_help',
    'sf_exec',
    'sf_create_record',
    'sf_update_record',
  ]);
});

it('passes the explicit normalized domain to shared preparation and rejects stale login reviews', async () => {
  const previous = process.env.SF_ORG_INSTANCE_URL;
  process.env.SF_ORG_INSTANCE_URL = 'https://example.lightning.force.com';
  type Plan = { steps: { argv: string[] }[]; notes?: string[]; validate?: () => Promise<void> };
  let definition: { prepareSetup(): Promise<Plan> } | undefined;
  let prepared: Plan | undefined;
  let softwareValidated = 0;
  try {
    await factory({
      host: { findExecutable: () => undefined },
      personProfile: { get: async () => ({ facts: {} }) },
      software: {
        prepareSetup: async (_recipe: unknown, plan: Plan) => {
          prepared = plan;
          return {
            ...plan,
            validate: async () => {
              softwareValidated++;
            },
          };
        },
      },
      integrations: {
        register: (value: { prepareSetup(): Promise<Plan> }) => {
          definition = value;
          return { get: async () => ({ state: 'setup_required' }) };
        },
      },
      exec: async () => {
        throw new Error('No auth/config command expected with environment configured');
      },
      setLabel() {},
      on() {},
      logger: { debug() {} },
    } as never);
    if (!definition?.prepareSetup) throw new Error('Missing setup definition');
    const plan = await definition.prepareSetup();
    if (!prepared) throw new Error('Shared setup preparation was not called');
    expect(prepared.steps[0].argv).toEqual([
      'sf',
      'org',
      'login',
      'web',
      '--set-default',
      '--instance-url',
      'https://example.my.salesforce.com',
    ]);
    expect(plan.notes).toContain('Salesforce login URL: https://example.my.salesforce.com');
    await plan.validate?.();
    expect(softwareValidated).toBe(1);
    process.env.SF_ORG_INSTANCE_URL = 'https://another.my.salesforce.com';
    await expect(plan.validate?.()).rejects.toThrow('review setup again');
  } finally {
    if (previous === undefined) delete process.env.SF_ORG_INSTANCE_URL;
    else process.env.SF_ORG_INSTANCE_URL = previous;
  }
});

function setupFixture() {
  let definition: {
    probe(signal?: AbortSignal): Promise<{ state: string; reason?: string; retryAfterMs?: number }>;
    prepareSetup(signal?: AbortSignal): Promise<{
      steps: { kind: string; argv: string[]; isSatisfied(signal?: AbortSignal): Promise<boolean> }[];
    }>;
  };
  let collector: { collect(signal?: AbortSignal): Promise<unknown> } | undefined;
  const commands: string[][] = [];
  const state = { available: true, failure: '', userType: 'Standard', effects: 0 };
  const response = (result: unknown) => ({ stdout: JSON.stringify({ status: 0, result }), stderr: '', code: 0 });
  return {
    state,
    commands,
    collect: () => collector?.collect(),
    async register() {
      await factory({
        presentation,
        typebox,
        host: { findExecutable: () => (state.available ? '/fixture/sf' : undefined) },
        software: { prepareSetup: async (_recipe, plan) => plan },
        personProfile: {
          get: async () => ({ facts: {} }),
          registerCollector: (registered: typeof collector) => {
            collector = registered;
          },
        },
        integrations: {
          register: (value: typeof definition) => {
            definition = value;
            return { get: async () => ({ state: 'setup_required' }) };
          },
        },
        exec: async (_command: string, args: string[], options: { signal?: AbortSignal }) => {
          commands.push(args);
          options.signal?.throwIfAborted();
          if (args[0] === 'config') return response([{ name: 'org-instance-url', success: true }]);
          if (args[0] === 'org' && state.failure) return { stdout: '', stderr: state.failure, code: 1 };
          if (args[0] === 'org')
            return response({
              id: '00D000000000001',
              username: 'fixture@example.com',
              instanceUrl: 'https://org.example.test',
            });
          return response({ records: [{ Id: '005000000000001', UserType: state.userType }], done: true });
        },
        setLabel() {},
        registerTool() {},
        on() {},
        logger: { debug() {} },
      } as never);
      if (!definition) throw new Error('Missing Salesforce integration definition');
      return definition;
    },
  };
}

it('preparing setup with a working default org never plans a browser action', async () => {
  const fixture = setupFixture();
  const definition = await fixture.register();
  expect(await definition.probe()).toMatchObject({ state: 'ready' });
  expect((await definition.prepareSetup()).steps).toEqual([]);
  expect((await definition.prepareSetup()).steps).toEqual([]);
  expect(fixture.commands.filter((args) => args[0] === 'org')).toHaveLength(3);
  expect(fixture.commands.some((args) => args[0] === 'config' || args.includes('login'))).toBe(false);
});

it('a reviewed missing session selects one browser command and skips it if credentials recover', async () => {
  const fixture = setupFixture();
  fixture.state.failure = 'INVALID_SESSION_ID';
  const definition = await fixture.register();
  const plan = await definition.prepareSetup();
  expect(plan.steps).toHaveLength(1);
  expect(plan.steps[0].argv.slice(0, 5)).toEqual(['sf', 'org', 'login', 'web', '--set-default']);
  if (!(await plan.steps[0].isSatisfied())) {
    fixture.state.effects++;
    fixture.state.failure = '';
  }
  expect(await plan.steps[0].isSatisfied()).toBe(true);
  expect(fixture.state.effects).toBe(1);
});

it.each([
  ['HTTP 429\nRetry-After: 2', 'rate_limited', 'rate_limited'],
  ['INSUFFICIENT_ACCESS: permission denied', 'unavailable', 'permission_denied'],
  ['getaddrinfo ENOTFOUND fixture.salesforce.com', 'unavailable', 'network'],
])('keeps Salesforce readiness failures separate from a sign-in request: %s', async (failure, state, reason) => {
  const fixture = setupFixture();
  fixture.state.failure = failure;
  const definition = await fixture.register();
  expect(await definition.probe()).toMatchObject({ state, reason });
  await expect(definition.prepareSetup()).rejects.toThrow(reason);
  expect(fixture.commands.some((args) => args[0] === 'config' || args.includes('login'))).toBe(false);
});

it('canonical Person collection projects each authenticated principal and preserves source state', async () => {
  const fixture = setupFixture();
  await fixture.register();
  expect(await fixture.collect()).toMatchObject({
    facts: {
      identifiers: { salesforceId: '005000000000001' },
      accounts: [
        { provider: 'salesforce', identifier: '005000000000001', principalType: 'user', accountId: '00D000000000001' },
      ],
    },
    sourceState: { state: 'ready' },
  });
  fixture.state.userType = 'AutomatedProcess';
  expect(await fixture.collect()).toEqual({
    facts: {
      accounts: [
        {
          provider: 'salesforce',
          identifier: '005000000000001',
          principalType: 'service',
          accountId: '00D000000000001',
          username: 'fixture@example.com',
        },
      ],
    },
    observations: [],
    sourceState: { state: 'ready' },
  });
  fixture.state.failure = 'INSUFFICIENT_ACCESS';
  expect(await fixture.collect()).toMatchObject({
    facts: {},
    sourceState: { state: 'unavailable', reason: 'permission_denied' },
  });
});
