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
