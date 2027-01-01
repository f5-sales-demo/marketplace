import { afterEach, expect, test } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import platformExtension from '../src/index';

const originalFetch = globalThis.fetch;

const previousUrl = process.env.XCSH_API_URL;
const previousToken = process.env.XCSH_API_TOKEN;
const previousTenant = process.env.XCSH_TENANT;
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [name, value] of Object.entries({
    XCSH_API_URL: previousUrl,
    XCSH_API_TOKEN: previousToken,
    XCSH_TENANT: previousTenant,
  })) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test('native capability execution reads the active context from its session, not registration', async () => {
  delete process.env.XCSH_API_URL;
  delete process.env.XCSH_API_TOKEN;
  delete process.env.XCSH_TENANT;
  globalThis.fetch = (async () => {
    throw new Error('simulated public release transport failure');
  }) as unknown as typeof fetch;
  let capabilities:
    | {
        execute(
          id: string,
          params: object,
          signal?: unknown,
          update?: unknown,
          context?: unknown,
        ): Promise<{ details: { failure: { category: string } } }>;
      }
    | undefined;
  await platformExtension({
    presentation,
    typebox: { Type: new Proxy({}, { get: () => () => ({}) }) as never },
    setLabel: () => {},
    registerTool: (tool: unknown) => {
      if ((tool as { name: string }).name === 'f5xc_ce_v2_capabilities') capabilities = tool as typeof capabilities;
    },
    integrations: { register: (definition: unknown) => definition },
  });
  let active = { XCSH_API_URL: 'https://active-context.test', XCSH_API_TOKEN: 'fixture', XCSH_TENANT: 'active' };
  const settings = { get: () => active };
  expect((await capabilities?.execute('id', {}, undefined, undefined, { settings }))?.details.failure.category).toBe(
    'public_contract_transport',
  );
  active = { ...active, XCSH_API_URL: 'http://unsafe-context.test' };
  expect((await capabilities?.execute('id', {}, undefined, undefined, { settings }))?.details.failure.category).toBe(
    'context',
  );
  process.env.XCSH_API_URL = 'https://explicit-override.test';
  expect((await capabilities?.execute('id', {}, undefined, undefined, { settings }))?.details.failure.category).toBe(
    'public_contract_transport',
  );
});

test('platform readiness reads the active F5 login profile contract', async () => {
  delete process.env.XCSH_API_URL;
  delete process.env.XCSH_API_TOKEN;
  delete process.env.XCSH_TENANT;
  globalThis.fetch = (async (input, options) => {
    expect(String(input)).toBe('https://tenant.example.test/api/web/namespaces');
    expect(new Headers(options?.headers).get('authorization')).toBe('APIToken fixture-token');
    return Response.json({ items: [] });
  }) as typeof fetch;
  let integration: { probe(): Promise<{ state: string; value?: { tenantConfigured: boolean } }> } | undefined;
  const environment = {
    XCSH_API_URL: 'https://tenant.example.test',
    XCSH_API_TOKEN: 'fixture-token',
    XCSH_TENANT: 'tenant',
  };
  const Type = new Proxy({}, { get: () => () => ({}) });
  await platformExtension({
    presentation,
    typebox: { Type: Type as never },
    settings: { get: (key: string) => (key === 'bash.environment' ? environment : undefined) },
    setLabel: () => {},
    registerTool: () => {},
    integrations: {
      register: (definition: unknown) => {
        integration = definition as typeof integration;
        return definition;
      },
    },
  });
  expect(await integration?.probe()).toEqual({ state: 'ready', value: { tenantConfigured: true } });
});

test('platform observes active context switches and explicit environment precedence', async () => {
  delete process.env.XCSH_API_URL;
  delete process.env.XCSH_API_TOKEN;
  delete process.env.XCSH_TENANT;
  const requests: string[] = [];
  globalThis.fetch = (async (input, options) => {
    requests.push(String(input));
    expect(new Headers(options?.headers).get('authorization')).toBe('APIToken fixture');
    return Response.json({ items: [] });
  }) as typeof fetch;
  let active: Record<string, string> = {};
  let profileAuthority = false;
  let probe: (() => Promise<{ state: string }>) | undefined;
  await platformExtension({
    presentation,
    typebox: { Type: new Proxy({}, { get: () => () => ({}) }) as never },
    settings: {
      get(key: string) {
        if (key === 'bash.environment') return active;
        if (key === 'xcsh.loginAuthority') {
          if (profileAuthority) return 'profile';
          throw new TypeError('Unknown setting');
        }
        if (key === 'xcsh.contextAuthority') return 'environment';
        throw new Error('Unexpected setting');
      },
    },
    setLabel: () => {},
    registerTool: () => {},
    integrations: {
      register: (definition: unknown) => {
        probe = (definition as { probe: typeof probe }).probe;
        return definition;
      },
    },
  });
  expect((await probe?.())?.state).toBe('setup_required');
  active = { XCSH_API_URL: 'https://context-one.test', XCSH_API_TOKEN: 'fixture', XCSH_TENANT: 'one' };
  expect((await probe?.())?.state).toBe('ready');
  active = { ...active, XCSH_API_URL: 'https://context-one.test/managed_tenant/customer-a' };
  expect((await probe?.())?.state).toBe('ready');
  active = {};
  expect((await probe?.())?.state).toBe('setup_required');
  process.env.XCSH_API_URL = 'https://explicit.test';
  process.env.XCSH_API_TOKEN = 'fixture';
  process.env.XCSH_TENANT = 'explicit';
  active = { XCSH_API_URL: 'not-a-url', XCSH_API_TOKEN: 'ignored', XCSH_TENANT: 'ignored' };
  expect((await probe?.())?.state).toBe('ready');
  profileAuthority = true;
  active = {
    XCSH_LOGIN_PROFILE: 'profile',
    XCSH_API_URL: 'https://profile.test',
    XCSH_API_TOKEN: 'fixture',
    XCSH_TENANT: 'profile',
  };
  expect((await probe?.())?.state).toBe('ready');
  delete active.XCSH_API_TOKEN;
  expect((await probe?.())?.state).toBe('setup_required');
  expect(requests).toEqual([
    'https://context-one.test/api/web/namespaces',
    'https://context-one.test/managed_tenant/customer-a/api/web/namespaces',
    'https://explicit.test/api/web/namespaces',
    'https://profile.test/api/web/namespaces',
  ]);
});

test('platform registers the guided setup name accepted by the installed runtime', async () => {
  for (const acceptsLogin of [true, false]) {
    const attempts: string[] = [];
    await platformExtension({
      presentation,
      typebox: { Type: new Proxy({}, { get: () => () => ({}) }) as never },
      setLabel: () => {},
      registerTool: () => {},
      integrations: {
        register(definition) {
          const { kind } = (definition as { setup: { guidedAction: { kind: string } } }).setup.guidedAction;
          attempts.push(kind);
          if (!acceptsLogin && kind === 'login_wizard') throw new Error('Invalid integration setup plan');
          return definition;
        },
      },
    });
    expect(attempts).toEqual(acceptsLogin ? ['login_wizard'] : ['login_wizard', 'context_wizard']);
  }
});

test('shared CE service registration remains available without tools and uses current session context', async () => {
  delete process.env.XCSH_API_URL;
  delete process.env.XCSH_API_TOKEN;
  delete process.env.XCSH_TENANT;
  let handler: ((request: unknown) => void) | undefined;
  let sessionHandler: ((event: unknown, context: { settings: { get(key: string): unknown } }) => void) | undefined;
  await platformExtension({
    presentation,
    typebox: { Type: new Proxy({}, { get: () => () => ({}) }) as never },
    setLabel: () => {},
    registerTool: () => {},
    integrations: { register: (d) => d },
    events: {
      on: (_channel, fn) => {
        handler = fn;
        return () => {};
      },
      emit: () => {},
    },
    on: (_event, fn) => {
      sessionHandler = fn as typeof sessionHandler;
    },
  });
  const service = await new Promise<import('../src/ce/service').CePlatformService>((resolve) =>
    handler?.({ version: 2, resolve }),
  );
  await expect(service.runtime('native')).rejects.toThrow('Select an F5 context');
  globalThis.fetch = (async () => {
    throw new Error('simulated transport failure');
  }) as unknown as typeof fetch;
  sessionHandler?.(
    {},
    { settings: { get: () => ({ XCSH_API_URL: 'https://example.test', XCSH_API_TOKEN: 'fixture' }) } },
  );
  let failure = '';
  try {
    await service.runtime('native');
  } catch (error) {
    failure = (error as Error).message;
  }
  expect(failure).not.toContain('Select an F5 context');
  expect(failure).not.toBe('');
});
