import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import kvmExtension from '../src/index';
import {
  controllerEnvironment,
  createKvmSmsv2Tools,
  kvmHostUnavailableReason,
  parseControllerEnvelope,
  runController,
  supportsKvmController,
  virtualizationUnavailable,
} from '../src/tools';

const root = join(import.meta.dir, '..');

test('publishes only the five clean-break SMSv2 tools', () => {
  const Type = new Proxy(
    {},
    {
      get:
        () =>
        (..._args: unknown[]) => ({}),
    },
  );
  const names = createKvmSmsv2Tools({ typebox: { Type: Type as never } }).map((tool) => tool.name);
  expect(names).toEqual([
    'kvm_smsv2_readiness',
    'kvm_smsv2_deploy',
    'kvm_smsv2_status',
    'kvm_smsv2_reconcile',
    'kvm_smsv2_destroy',
  ]);
});

test('preserves a structured controller failure emitted on stderr', () => {
  const failure = {
    schemaVersion: 'kvm.smsv2/v3',
    controllerVersion: '3.0.2',
    action: 'reconcile',
    ok: false,
    error: 'XC read failed: TimeoutError',
  };
  expect(() =>
    parseControllerEnvelope('reconcile', 1, new Uint8Array(), new TextEncoder().encode(JSON.stringify(failure))),
  ).toThrow('XC read failed: TimeoutError');
});

test('passes only the active XCSH context to the controller environment', () => {
  const previous = process.env.XCSH_API_URL;
  delete process.env.XCSH_API_URL;
  try {
    const environment = controllerEnvironment({
      settings: {
        get: (key: string) =>
          key === 'bash.environment'
            ? {
                XCSH_API_URL: 'https://tenant.example.test',
                XCSH_API_TOKEN: 'fixture-token',
                XCSH_NAMESPACE: 'application',
                LD_PRELOAD: '/untrusted/library.so',
              }
            : undefined,
      },
    });
    expect(environment.XCSH_API_URL).toBe('https://tenant.example.test');
    expect(environment.XCSH_API_TOKEN).toBe('fixture-token');
    expect(environment.XCSH_NAMESPACE).toBe('application');
    expect(environment.LD_PRELOAD).not.toBe('/untrusted/library.so');
  } finally {
    if (previous === undefined) delete process.env.XCSH_API_URL;
    else process.env.XCSH_API_URL = previous;
  }
});

test('pins the self-contained KVM artifact and excludes retired dependencies', () => {
  const files = ['versions.tf', 'main.tf', 'variables.tf', 'outputs.tf', '.terraform.lock.hcl'];
  const text = files.map((file) => readFileSync(join(root, 'terraform', file), 'utf8')).join('\n');
  expect(text).toContain('required_version = "= 1.16.3"');
  expect(text).toContain('version = "= 11.1.0"');
  expect(text).toContain('data "xcsh_smsv2_kvm_runtime" "ce"');
  expect(text).not.toContain('name      = "eth0"');
  expect(text).toContain('crt-20260801-0205');
  expect(text).toContain('offline_survivability_mode');
  expect(text).toContain('no_offline_survivability_mode');
  expect(text).toContain('upgrade_settings');
  expect(text).toContain('drain_node_timeout               = 300');
  expect(text).toContain('drain_max_unavailable_node_count = 1');
  expect(text).toContain('disable_vega_upgrade_mode');
  expect(text).toContain('373f25b2b1d04674baa48a8916905c68');
  expect(text).not.toMatch(/resource "(?:docker_|xcsh_bgp)|frrouting\/frr|kreuzwerker\/docker/);
  expect(text).toContain(
    '08fea112563461f251f3c95a5c5cf8cb25eb60f74cec03e85a97ff91d3efef3059d35837598bbb476008f20db6d3bdc7143c5f2f2a9a6da394a0acc601fd5986',
  );
  expect(text).not.toMatch(/\b(?:aws|azurerm|azure|appstack|voltstack|maurice_config|get-image-download-url)\b/i);
});

test('declares install-scoped setup authorization with the Platform dependency', () => {
  const manifest = JSON.parse(readFileSync(join(root, '.xcsh-plugin', 'plugin.json'), 'utf8'));
  expect(manifest.lifecycle.readiness).toMatchObject({ kind: 'integration', id: 'kvm', action: 'setup' });
  expect(manifest.lifecycle.setupAuthorization).toBe('install');
  expect(manifest.lifecycle.pluginDependencies).toEqual(['platform']);
});

test('uses the active XCSH namespace instead of a tenant-specific application default', async () => {
  let integration: { setup?: { requiredEnvironment?: string[] } } | undefined;
  const Type = new Proxy(
    {},
    {
      get:
        () =>
        (..._args: unknown[]) => ({}),
    },
  );
  await kvmExtension({
    presentation,
    typebox: { Type: Type as never },
    setLabel: () => {},
    registerTool: () => {},
    integrations: {
      register: (definition: unknown) => {
        integration = definition as typeof integration;
        return definition;
      },
    },
  });
  expect(integration?.setup?.requiredEnvironment).toEqual(['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_NAMESPACE']);
  expect(readFileSync(join(root, 'src', 'tools.ts'), 'utf8')).not.toContain('defaults to multi-cloud-networking');
});

test('registers setup steps within the xcsh integration timeout contract', async () => {
  let integration:
    | {
        dependencies?: string[];
        setup?: { pluginDependencies?: string[]; steps?: Array<{ timeoutMs: number }> };
      }
    | undefined;
  const Type = new Proxy(
    {},
    {
      get:
        () =>
        (..._args: unknown[]) => ({}),
    },
  );
  await kvmExtension({
    presentation,
    typebox: { Type: Type as never },
    setLabel: () => {},
    registerTool: () => {},
    integrations: {
      register: (definition: unknown) => {
        integration = definition as typeof integration;
        return definition;
      },
    },
  });
  const unavailable = kvmHostUnavailableReason();
  expect(integration?.setup?.steps?.map((step) => step.timeoutMs)).toEqual(unavailable ? [] : [7_200_000]);
  expect(integration?.dependencies).toEqual(unavailable ? [] : ['platform']);
  expect(integration?.setup?.pluginDependencies).toEqual(['platform']);
});

test('detects only controller-supported Ubuntu x86-64 hosts', () => {
  const ubuntu = () => 'ID=ubuntu\nVERSION_ID="24.04"\n';
  expect(supportsKvmController({ platform: 'linux', arch: 'x64' }, ubuntu)).toBe(true);
  expect(supportsKvmController({ platform: 'linux', arch: 'arm64' }, ubuntu)).toBe(false);
  expect(supportsKvmController({ platform: 'linux', arch: 'x64' }, () => 'ID=debian\nVERSION_ID=24.04')).toBe(false);
  expect(supportsKvmController({ platform: 'linux', arch: 'x64' }, () => 'ID=ubuntu\nVERSION_ID=22.04')).toBe(false);
});

test('unsupported host status bypasses the Platform readiness gate and never starts the controller', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  if (!platform?.configurable) throw new Error('Cannot simulate an unsupported host');
  let integration:
    | {
        dependencies: string[];
        setup: { pluginDependencies: string[]; steps: unknown[]; verification: unknown[] };
        probe(): Promise<unknown>;
        prepareSetup(): Promise<unknown>;
      }
    | undefined;
  const Type = new Proxy({}, { get: () => () => ({}) });
  try {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' });
    await kvmExtension(
      {
        presentation,
        typebox: { Type: Type as never },
        setLabel: () => {},
        integrations: {
          register: (definition: unknown) => {
            integration = definition as typeof integration;
          },
        },
      },
      () => {
        throw new Error('The unsupported host must not invoke the controller');
      },
    );
    expect(integration?.setup.pluginDependencies).toEqual(['platform']);
    expect(integration?.setup.steps).toEqual([]);
    expect(integration?.setup.verification).toHaveLength(1);
    expect(integration?.dependencies).toEqual([]);
    expect(await integration?.probe()).toEqual({ state: 'unavailable', reason: 'unsupported_host' });
    await expect(integration?.prepareSetup()).rejects.toThrow('KVM requires Ubuntu 24.04 x86-64.');
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
});

test('reports unavailable virtualization only for confirmed hardware or container limitations', () => {
  const fixture = (hasDevice: boolean | undefined, inContainer: boolean, cpuinfo?: string) => ({
    hasDevice: () => hasDevice,
    inContainer: () => inContainer,
    readCpuInfo: () => {
      if (cpuinfo === undefined) throw new Error('unreadable');
      return cpuinfo;
    },
  });
  const blocked = 'processor : 0\nflags : fpu hypervisor\n';
  expect(virtualizationUnavailable(fixture(true, true, blocked))).toBe(false);
  expect(virtualizationUnavailable(fixture(undefined, true, blocked))).toBe(false);
  expect(virtualizationUnavailable(fixture(false, false, blocked))).toBe(true);
  expect(virtualizationUnavailable(fixture(false, true, 'flags : fpu vmx\n'))).toBe(true);
  expect(virtualizationUnavailable(fixture(false, false, 'flags : fpu vmx\n'))).toBe(false);
  expect(virtualizationUnavailable(fixture(false, false, 'flags : fpu svm\n'))).toBe(false);
  expect(virtualizationUnavailable(fixture(false, false, 'model name : Unknown\n'))).toBe(false);
  expect(virtualizationUnavailable(fixture(false, false))).toBe(false);
});

test('unavailable hardware does not enter Platform setup or invoke the controller', async () => {
  let integration:
    | {
        dependencies: string[];
        probe: () => Promise<unknown>;
        setup: { validate: () => Promise<void>; steps: unknown[]; verification: unknown[] };
      }
    | undefined;
  let controllerCalls = 0;
  await kvmExtension(
    {
      presentation,
      typebox: { Type: {} },
      setLabel: () => {},
      integrations: {
        register: (definition: unknown) => {
          integration = definition as typeof integration;
        },
      },
    },
    () => {
      controllerCalls++;
      throw new Error('The unavailable host must not invoke the controller');
    },
    () => 'virtualization_unavailable',
  );
  expect(integration?.dependencies).toEqual([]);
  expect(integration?.setup.steps).toEqual([]);
  expect(integration?.setup.verification).toHaveLength(1);
  expect(await integration?.probe()).toEqual({
    state: 'unavailable',
    reason: 'unsupported_host',
    guidance: expect.stringContaining('/dev/kvm'),
  });
  await expect(integration?.setup.validate()).rejects.toThrow('/dev/kvm');
  expect(controllerCalls).toBe(0);
});

test('refreshes readiness and the prepared plan when a device appears in the session', async () => {
  let reason: ReturnType<typeof kvmHostUnavailableReason> = 'virtualization_unavailable';
  let integration:
    | {
        probe: () => Promise<unknown>;
        prepareSetup: () => Promise<{ steps: unknown[] }>;
      }
    | undefined;
  let probes = 0;
  await kvmExtension(
    {
      presentation,
      typebox: { Type: {} },
      setLabel: () => {},
      integrations: {
        register: (definition: unknown) => {
          integration = definition as typeof integration;
        },
      },
    },
    (command, _params, action) => {
      expect(command).toBe('setup');
      expect(action).toBe('status');
      probes++;
      return {
        schemaVersion: 'kvm.smsv2/v3',
        controllerVersion: '3.0.4',
        action: command,
        ok: true,
        result: { state: 'setup_required', reason: 'not_authenticated' },
      };
    },
    () => reason,
  );
  expect(await integration?.probe()).toMatchObject({ state: 'unavailable', reason: 'unsupported_host' });
  await expect(integration?.prepareSetup()).rejects.toThrow('/dev/kvm');
  expect(probes).toBe(0);
  reason = undefined;
  expect(await integration?.probe()).toMatchObject({ state: 'setup_required', reason: 'not_authenticated' });
  expect((await integration?.prepareSetup())?.steps).toHaveLength(1);
  expect(probes).toBe(1);
});

test('integration setup remains required until the owned deployment is accepted', async () => {
  let integration:
    | {
        probe?: () => Promise<{ state: string; reason?: string; value?: unknown }>;
      }
    | undefined;
  const calls: Array<{ command: string; action?: string }> = [];
  const Type = new Proxy(
    {},
    {
      get:
        () =>
        (..._args: unknown[]) => ({}),
    },
  );
  await kvmExtension(
    {
      presentation,
      typebox: { Type: Type as never },
      setLabel: () => {},
      registerTool: () => {},
      integrations: {
        register: (definition: unknown) => {
          integration = definition as typeof integration;
          return definition;
        },
      },
    },
    (command, _params, action) => {
      calls.push({ command, action });
      return {
        schemaVersion: 'kvm.smsv2/v3',
        controllerVersion: '3.0.2',
        action: command,
        ok: true,
        result: { state: 'setup_required', deploymentAccepted: false },
      };
    },
    () => undefined,
  );
  expect(await integration?.probe?.()).toEqual({
    state: 'setup_required',
    reason: 'dependency_missing',
    value: expect.anything(),
  });
  expect(calls).toEqual([{ command: 'setup', action: 'status' }]);
});

test('integration readiness probe uses the active F5 login profile environment', async () => {
  let integration:
    | {
        probe?: () => Promise<{ state: string; reason?: string; value?: unknown }>;
      }
    | undefined;
  let observedEnvironment: Record<string, string | undefined> | undefined;
  const Type = new Proxy(
    {},
    {
      get:
        () =>
        (..._args: unknown[]) => ({}),
    },
  );
  await kvmExtension(
    {
      presentation,
      typebox: { Type: Type as never },
      setLabel: () => {},
      registerTool: () => {},
      settings: {
        get: (key: string) =>
          key === 'bash.environment'
            ? {
                XCSH_API_URL: 'https://active.example.test',
                XCSH_API_TOKEN: 'active-token',
                XCSH_NAMESPACE: 'active-namespace',
                LD_PRELOAD: '/untrusted/library.so',
              }
            : undefined,
      },
      integrations: {
        register: (definition: unknown) => {
          integration = definition as typeof integration;
          return definition;
        },
      },
    },
    (command, _params, _action, environment) => {
      observedEnvironment = environment;
      return {
        schemaVersion: 'kvm.smsv2/v3',
        controllerVersion: '3.0.2',
        action: command,
        ok: true,
        result: { state: 'ready', deploymentAccepted: true },
      };
    },
    () => undefined,
  );

  expect(await integration?.probe?.()).toEqual({ state: 'ready', value: expect.anything() });
  expect(observedEnvironment?.XCSH_API_URL).toBe('https://active.example.test');
  expect(observedEnvironment?.XCSH_API_TOKEN).toBe('active-token');
  expect(observedEnvironment?.XCSH_NAMESPACE).toBe('active-namespace');
  expect(observedEnvironment?.LD_PRELOAD).not.toBe('/untrusted/library.so');
});

test('all tools pass cancellation to their controller and skip pre-cancelled invocations', async () => {
  const Type = new Proxy({}, { get: () => () => ({}) });
  const calls: { command: string; signal?: AbortSignal }[] = [];
  const tools = createKvmSmsv2Tools({ typebox: { Type: Type as never } }, (command, _params, _action, _env, signal) => {
    calls.push({ command, signal });
    return { schemaVersion: 'kvm.smsv2/v3', controllerVersion: '3.0.3', action: command, ok: true };
  });
  const signal = new AbortController().signal;
  for (const tool of tools) {
    await tool.execute('fixture', {}, signal, undefined, {});
    await expect(tool.execute('fixture', {}, AbortSignal.abort(), undefined, {})).rejects.toThrow();
  }
  expect(calls).toEqual(tools.map((tool) => ({ command: tool.name.replace('kvm_smsv2_', ''), signal })));
});

test('controller cancellation waits for the process to finish its signal handler', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'kvm-controller-cancellation-'));
  const abort = new AbortController();
  const started = join(directory, 'started');
  const reaped = join(directory, 'finished');
  const script = [
    "import { writeFileSync } from 'node:fs';",
    "process.on('SIGTERM', () => {",
    "  writeFileSync(process.argv[2], 'done');",
    '  process.exit(0);',
    '});',
    "writeFileSync(process.argv[1], 'ready');",
    'setTimeout(() => process.exit(2), 4000);',
  ].join('\n');
  const execution = runController([process.execPath, '-e', script, started, reaped], process.env, abort.signal);
  try {
    for (let count = 0; count < 200 && !existsSync(started); count++) await Bun.sleep(5);
    expect(existsSync(started)).toBe(true);
    abort.abort();
    await expect(execution).rejects.toThrow();
    expect(existsSync(reaped)).toBe(true);
  } finally {
    abort.abort();
    await execution.catch(() => undefined);
    rmSync(directory, { recursive: true, force: true });
  }
});
