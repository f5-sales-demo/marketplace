import { afterAll, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitLabPersonCollector } from '../plugins/gitlab/src/person';
import { supportsKvmController } from '../plugins/kvm/src/tools';
import {
  call,
  canonicalMeetingId,
  createZoomCommandHandler,
  deriveAwareness,
  deriveMeetingId,
  discoverActiveMeetingSession,
  discoverZoomSession,
  ensureVirtualCamera,
  invitationToZoomMtg,
  parseZoomCommand,
  parseZoomToolInput,
} from '../plugins/zoom/extensions/integration';
import { execCommand } from '../scripts/agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/exec/exec';
import { presentation } from '../scripts/agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/extensibility/presentation';
import { PersonProfileService } from '../scripts/agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/person-profile/service';

const xorgVersion = (
  await Bun.file(join(import.meta.dir, '..', 'plugins', 'xorg', '.xcsh-plugin', 'plugin.json')).json()
).version as string;
const originalZoomStateDirectory = process.env.XCSH_ZOOM_STATE_DIR;
const zoomStateDirectory = mkdtempSync(join(tmpdir(), 'xcsh-zoom-test-state-'));
process.env.XCSH_ZOOM_STATE_DIR = zoomStateDirectory;
afterAll(() => {
  if (originalZoomStateDirectory === undefined) delete process.env.XCSH_ZOOM_STATE_DIR;
  else process.env.XCSH_ZOOM_STATE_DIR = originalZoomStateDirectory;
  rmSync(zoomStateDirectory, { recursive: true, force: true });
});

type Definition = {
  id: string;
  dependencies?: string[];
  setup?: {
    pluginDependencies: string[];
    requiredEnvironment: string[];
    profileFields: string[];
    steps: Array<{ kind: string; argv: string[]; timeoutMs: number }>;
    verification: Array<{ argv: string[]; timeoutMs: number }>;
    guidedAction?: { kind: 'login_wizard' };
  };
  probe(signal?: AbortSignal): Promise<{ state: string; reason?: string; retryAfterMs?: number; value?: unknown }>;
  profile?(value: unknown): { facts: Record<string, unknown>; observations: unknown[] };
};
type ToolDefinition = {
  name: string;
  label: string;
  parameters: unknown;
  execute: (...args: unknown[]) => Promise<unknown>;
};
type CommandDefinition = {
  name: string;
  description?: string;
  handler: (args: string, ctx: { ui: { notify(message: string, level?: string): void } }) => Promise<void>;
};
type AdvisoryDefinition = {
  id: string;
  capabilities: readonly string[];
  match: (event: unknown) => unknown;
};
type ProbeExec = (
  command: string,
  args: string[],
  options?: Parameters<typeof execCommand>[3],
) => ReturnType<typeof execCommand>;

type Definitions = Definition[] & {
  tools: ToolDefinition[];
  commands: CommandDefinition[];
  advisories: AdvisoryDefinition[];
};

async function definitionsFor(plugin: string, commandAvailable = false, fixtureExec?: ProbeExec): Promise<Definitions> {
  const spawn = fixtureExec
    ? undefined
    : spyOn(Bun, 'spawnSync').mockReturnValue({
        exitCode: commandAvailable ? 0 : 1,
      } as ReturnType<typeof Bun.spawnSync>);
  const lookup = fixtureExec
    ? undefined
    : spyOn(Bun, 'which').mockImplementation((name) => (commandAvailable ? name : null));
  const definitions: Definition[] = [];
  const tools: ToolDefinition[] = [];
  const commands: CommandDefinition[] = [];
  const advisories: AdvisoryDefinition[] = [];
  const handlers: Record<string, unknown[]> = {};
  const typeFactory = new Proxy(
    {
      Object(shape: Record<string, unknown>) {
        return { type: 'object', properties: shape };
      },
      String() {
        return { type: 'string' };
      },
      Unknown() {
        return {};
      },
      Record(_key: unknown, value: unknown) {
        return { type: 'object', additionalProperties: value };
      },
    },
    { get: (target, property) => Reflect.get(target, property) ?? (() => ({})) },
  );
  const pi = {
    presentation,
    setLabel() {},
    logger: { debug() {} },
    typebox: { Type: typeFactory },
    pi: {},
    personProfile: { get: async () => ({ facts: {} }) },
    host: { findExecutable: (name: string) => name },
    software: { prepareSetup: async (_recipe: unknown, plan: unknown) => plan },
    exec:
      fixtureExec ??
      (async (command: string, args: string[]) => {
        const result = Bun.spawnSync([command, ...args]);
        return {
          code: result.exitCode,
          stdout: new TextDecoder().decode(result.stdout ?? new Uint8Array()),
          stderr: new TextDecoder().decode(result.stderr ?? new Uint8Array()),
        };
      }),
    integrations: {
      register(definition: Definition) {
        definitions.push(definition);
        return { get: async () => ({ state: 'setup_required' }) };
      },
    },
    advisories: {
      register(definition: AdvisoryDefinition) {
        advisories.push(definition);
        return () => {};
      },
      unregister() {
        return false;
      },
    },
    registerFlag() {},
    getFlag() {
      return false;
    },
    registerTool(definition: ToolDefinition) {
      tools.push(definition);
    },
    registerCommand(name: string, options: Omit<CommandDefinition, 'name'>) {
      commands.push({ name, ...options });
    },
    on(event: string, handler: unknown) {
      const eventHandlers = handlers[event] ?? [];
      eventHandlers.push(handler);
      handlers[event] = eventHandlers;
    },
  };
  const entrypoint =
    {
      cloudstatus: 'extensions/regional-edge-advisories.ts',
      firecrawl: 'extensions/integration.ts',
      ghostty: 'extensions/integration.ts',
      herdr: 'extensions/integration.ts',
      terraform: 'extensions/integration.ts',
      xorg: 'extensions/integration.ts',
      zoom: 'extensions/integration.ts',
    }[plugin] ?? 'src/index.ts';
  const module = await import(`../plugins/${plugin}/${entrypoint}`);
  pi.host.findExecutable = (name: string) => (commandAvailable ? name : undefined);
  try {
    await module.default(pi);
    pi.host.findExecutable = (name: string) => name;
  } finally {
    spawn?.mockRestore();
    lookup?.mockRestore();
  }
  return Object.assign(definitions, { tools, commands, advisories });
}

const cliProbes = [
  {
    plugin: 'aws',
    cli: 'aws',
    args: ['sts', 'get-caller-identity', '--output', 'json'],
    stdout: '{"Account":"123456789012","Arn":"arn:aws:iam::123456789012:role/fixture"}',
    value: { Account: '123456789012', Arn: 'arn:aws:iam::123456789012:role/fixture' },
  },
  {
    plugin: 'azure',
    cli: 'az',
    args: ['account', 'show', '--output', 'json'],
    stdout: '{"id":"fixture-subscription","user":{"name":"fixture-user"}}',
    value: { id: 'fixture-subscription', user: { name: 'fixture-user' } },
  },
  {
    plugin: 'gcloud',
    cli: 'gcloud',
    args: [
      'config',
      'list',
      '--format=json(core.account,core.project,compute.region,compute.zone,auth.impersonate_service_account,auth.credential_file_override,auth.access_token_file,auth.disable_credentials)',
    ],
    stdout:
      '{"core":{"account":"fixture@example.com","project":"fixture-project"},"compute":{"region":"fixture-region","zone":"fixture-zone"}}',
    value: {
      account: 'fixture@example.com',
      project: 'fixture-project',
      projectNumber: '123456789012',
      lifecycleState: 'ACTIVE',
      region: 'fixture-region',
      zone: 'fixture-zone',
      impersonated: false,
    },
  },
  {
    plugin: 'gitlab',
    cli: 'glab',
    args: ['api', 'user', '--hostname', 'gitlab.com'],
    stdout: '{"id":123,"username":"fixture-user"}',
    value: { id: 123, username: 'fixture-user' },
  },
];

const awsConfig = { args: ['configure', 'get', 'region'], stdout: 'us-east-2' };

const gcloudProject = {
  args: [
    'projects',
    'describe',
    'fixture-project',
    '--project=fixture-project',
    '--account=fixture@example.com',
    '--format=json(projectId,projectNumber,lifecycleState)',
  ],
  stdout: '{"projectId":"fixture-project","projectNumber":"123456789012","lifecycleState":"ACTIVE"}',
};

type ProbeStep = {
  args: string[];
  stdout?: string;
  stderr?: string;
  code?: number;
  delay?: number;
  waitForTermination?: boolean;
};

async function withCliProbe(
  provider: (typeof cliProbes)[number],
  steps: ProbeStep[],
  verify: (definition: Definition, definitions: Definitions, directory: string) => Promise<void>,
) {
  const directory = mkdtempSync(join(tmpdir(), 'xcsh-cli-probe-'));
  const which = Bun.which;
  const lookup = spyOn(Bun, 'which').mockImplementation((name) => which(name, { PATH: directory }));
  const spawnSync = Bun.spawnSync;
  const sync = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
    if (Array.isArray(argv) && (argv[0] === 'which' || argv[0] === provider.cli)) {
      return spawnSync([join(directory, argv[0]), ...argv.slice(1)], { env: { PATH: directory } });
    }
    throw new Error('Unexpected synchronous command in startup probe');
  });
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  try {
    writeFileSync(join(directory, 'which'), '#!/bin/sh\ncommand -v "$1"\n', { mode: 0o755 });
    const gitlabTransport = [
      { args: ['config', 'get', 'api_host', '--host', 'gitlab.com'], stdout: 'gitlab.com' },
      { args: ['config', 'get', 'api_protocol', '--host', 'gitlab.com'], stdout: 'https' },
      { args: ['config', 'get', 'subfolder', '--host', 'gitlab.com'] },
    ];
    const commands = provider.plugin === 'gitlab' && steps.length ? [...steps, ...gitlabTransport] : steps;
    const branches = commands.map((step: ProbeStep, index) => {
      const exactArgs = step.args.map((arg, i) => '[ "$' + (i + 1) + '" = ' + quote(arg) + ' ]').join(' && ');
      const delay = step.waitForTermination ? 'exec /bin/sleep 5' : '/bin/sleep ' + (step.delay ?? 0);
      return [
        'if [ "$#" -eq ' + step.args.length + ' ] && ' + exactArgs + '; then',
        '  printf "%s\\n" "$$" > ' + index + '.started',
        '  ' + delay,
        '  printf "%s" ' + quote(step.stdout ?? ''),
        '  printf "%s" ' + quote(step.stderr ?? '') + ' >&2',
        '  : > ' + index + '.finished',
        '  exit ' + (step.code ?? 0),
        'fi',
      ].join('\n');
    });
    if (steps.length > 0) {
      writeFileSync(
        join(directory, provider.cli),
        [
          '#!/bin/sh',
          'cd -- ' + quote(directory) + ' || exit 98',
          ...branches,
          ': > unexpected-argv',
          'exit 99',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
    }

    const definitions = await definitionsFor(provider.plugin, steps.length > 0, (command, args, options) =>
      execCommand(command, args, directory, options),
    );
    const definition = definitions.find(({ id }) => id === provider.plugin);
    if (!definition) throw new Error(provider.plugin + ' did not register its probe');
    await verify(definition, definitions, directory);
    expect(existsSync(join(directory, 'unexpected-argv'))).toBe(false);
  } finally {
    sync.mockRestore();
    lookup.mockRestore();
    rmSync(directory, { recursive: true, force: true });
  }
}

function assertFixtureExited(marker: string) {
  const pid = Number(readFileSync(marker, 'utf8').trim());
  expect(pid).toBeGreaterThan(0);
  expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
}

it('gitlab Person refresh preserves account provenance and selective forget', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'gitlab-person-'));
  try {
    const service = new PersonProfileService(join(directory, 'private', 'person.json'));
    const identity = {
      id: 101,
      username: 'fixture-user',
      bot: false,
      name: 'Fixture User',
      web_url: 'https://gitlab.com/fixture-user',
    };
    service.registerProfileCollector(gitLabPersonCollector(async () => ({ state: 'ready', value: identity })));
    const first = await service.refresh(['gitlab']);
    expect(first.facts.accounts).toEqual([
      { provider: 'gitlab', identifier: '101', principalType: 'user', username: 'fixture-user' },
    ]);
    expect(first.facts.additionalProperty).toHaveLength(1);
    expect(JSON.stringify(first.accountProvenance)).toContain('"gitlab"');
    expect(JSON.stringify(first.propertyProvenance)).toContain('"gitlab"');

    const repeated = await service.refresh(['gitlab']);
    expect(repeated.facts.accounts).toHaveLength(1);
    expect(repeated.facts.additionalProperty).toHaveLength(1);

    await service.forget([], undefined, undefined, undefined, ['gitlab_display_name']);
    const refreshed = await service.refresh(['gitlab']);
    expect(refreshed.facts.accounts).toEqual(first.facts.accounts);
    expect(refreshed.facts.sameAs).toEqual(['https://gitlab.com/fixture-user']);
    expect(refreshed.facts.additionalProperty ?? []).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('startup CLI probes', () => {
  for (const provider of cliProbes) {
    it.skipIf(process.platform === 'win32')(
      provider.plugin + ' lets the event loop run while its CLI is pending',
      async () => {
        const steps: ProbeStep[] = [{ ...provider, delay: 0.25 }];
        if (provider.plugin === 'aws') steps.push(awsConfig);
        if (provider.plugin === 'gcloud') steps.push(gcloudProject);
        await withCliProbe(provider, steps, async (definition, definitions, directory) => {
          let callbackRanDuringProbe = false;
          const timer = setInterval(() => {
            if (existsSync(join(directory, '0.started')) && !existsSync(join(directory, '0.finished'))) {
              callbackRanDuringProbe = true;
            }
          }, 5);
          try {
            expect(await definition.probe()).toMatchObject({ state: 'ready', value: provider.value });
            expect(callbackRanDuringProbe).toBe(true);
            expect(definitions.tools.length).toBeGreaterThan(0);
          } finally {
            clearInterval(timer);
          }
        });
      },
    );

    it.skipIf(process.platform === 'win32')(
      provider.plugin + ' preserves CLI status and retry classification',
      async () => {
        const cases: [Partial<ProbeStep>, object][] = [
          [{ stdout: '{' }, { state: 'error', reason: 'invalid_response' }],
          [
            { code: 1, stderr: 'HTTP 429\nRetry-After: 120' },
            { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: 120_000 },
          ],
          [
            { code: 1, stderr: 'permission denied (403 Forbidden)' },
            { state: 'unavailable', reason: 'permission_denied' },
          ],
        ];
        cases.push([
          { code: 1, stderr: 'credential expired' },
          { state: 'setup_required', reason: 'expired' },
        ]);
        for (const [response, status] of cases) {
          await withCliProbe(
            provider,
            [{ args: provider.args, ...response }],
            async (definition, _definitions, directory) => {
              expect(await definition.probe()).toEqual(status);
              expect(existsSync(join(directory, '0.finished'))).toBe(true);
            },
          );
        }
        await withCliProbe(provider, [], async (definition, definitions) => {
          expect(await definition.probe()).toEqual({ state: 'setup_required', reason: 'cli_missing' });
          expect(definitions.tools).toEqual([]);
        });
      },
    );

    it.skipIf(process.platform === 'win32')(provider.plugin + ' stops on the caller signal', async () => {
      await withCliProbe(
        provider,
        [{ args: provider.args, waitForTermination: true }],
        async (definition, _definitions, directory) => {
          const reason = new Error('fixture caller cancelled');
          const marker = join(directory, '0.started');
          await expect(definition.probe(AbortSignal.abort(reason))).rejects.toBe(reason);
          expect(existsSync(marker)).toBe(false);

          const controller = new AbortController();
          const probe = definition.probe(controller.signal);
          try {
            for (let i = 0; i < 100 && !existsSync(marker); i++) await Bun.sleep(5);
            expect(existsSync(marker)).toBe(true);
          } finally {
            controller.abort(reason);
            await expect(probe).rejects.toBe(reason);
          }
          assertFixtureExited(marker);
        },
      );
    });

    it.skipIf(process.platform === 'win32')(
      provider.plugin + ' exits its process on the 30-second probe deadline',
      async () => {
        const requestedTimeout = AbortSignal.timeout;
        const timeout = spyOn(AbortSignal, 'timeout').mockImplementation(() => requestedTimeout(500));
        const waiting = { args: provider.args, waitForTermination: true };
        const steps =
          provider.plugin === 'gcloud'
            ? [
                { ...provider, delay: 0.1 },
                { ...gcloudProject, waitForTermination: true },
              ]
            : [waiting];
        try {
          await withCliProbe(provider, steps, async (definition, _definitions, directory) => {
            expect(await definition.probe()).toEqual({ state: 'unavailable', reason: 'network' });
            expect(timeout.mock.calls).toEqual([[30_000]]);
            assertFixtureExited(join(directory, steps.length - 1 + '.started'));
          });
        } finally {
          timeout.mockRestore();
        }
      },
    );
  }

  it.skipIf(process.platform === 'win32')(
    'Google Cloud classifies explicit project failures and retry results',
    async () => {
      const provider = cliProbes.find(({ plugin }) => plugin === 'gcloud')!;
      for (const [response, status] of [
        [
          { code: 1, stderr: 'permission denied' },
          { state: 'unavailable', reason: 'permission_denied' },
        ],
        [
          { code: 1, stderr: 'invalid_grant' },
          { state: 'setup_required', reason: 'expired' },
        ],
        [
          { code: 1, stderr: 'HTTP 429\nRetry-After: 120' },
          { state: 'rate_limited', reason: 'rate_limited', retryAfterMs: 120_000 },
        ],
        [{ stdout: '{' }, { state: 'error', reason: 'invalid_response' }],
      ] as const) {
        await withCliProbe(
          provider,
          [provider, { ...gcloudProject, ...response }],
          async (definition, _definitions, directory) => {
            expect(await definition.probe()).toEqual(status);
            expect(existsSync(join(directory, '1.finished'))).toBe(true);
          },
        );
      }
    },
  );
});

describe('provider integration lifecycle', () => {
  it('keeps the Zoom controller on documented generic xorgctl calls', async () => {
    expect(canonicalMeetingId('123 456-789')).toBe('123456789');
    expect(() => canonicalMeetingId('1234')).toThrow('9 to 16');
    expect(parseZoomCommand('123 456 789').action).toBe('join');
    expect(parseZoomCommand('share browser')).toEqual({ action: 'share', args: ['browser'] });
    expect(invitationToZoomMtg('https://f5.zoom.us/j/123456789?pwd=secret')).toBe(
      'zoommtg://f5.zoom.us/join?action=join&confno=123456789&pwd=secret',
    );
    const source = await readFile(
      join(import.meta.dir, '..', 'plugins', 'zoom', 'extensions', 'integration.ts'),
      'utf8',
    );
    expect(source).not.toContain('app", "act');
    expect(source).not.toContain("key: 'ALT+");
    expect(source).toContain("{ action: 'chord', keys: ['Alt_L', key] }");
    expect(source).toContain("publicXorgCall(session, 'window', 'focus'");
    expect(source).toContain("item.name ?? '').trim().toLowerCase() === 'react'");
    let launched = false;
    const calls: string[][] = [];
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      calls.push(command);
      const operation = command[command.indexOf('--json') + 1];
      if (operation === 'app') launched = true;
      const result =
        operation === 'window'
          ? { windows: launched ? [{ title: 'Meeting', pid: 42 }] : [] }
          : operation === 'inspect'
            ? {
                items: [
                  { name: 'Meeting ID 123 456 789', pid: 42 },
                  { name: 'Stop video', role: 'push button', pid: 42 },
                  { name: 'Select a camera', role: 'menu item', pid: 42 },
                  { name: 'xcsh Camera', role: 'check box', checked: true, pid: 42 },
                ],
              }
            : {};
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('join', ['https://zoom.us/j/123456789?pwd=secret'])).toMatchObject({
        state: 'in_meeting',
        changed: true,
        verified: true,
        meeting_identity: '123456789',
      });
      expect(calls).toContainEqual([
        'xorgctl',
        '--session',
        'desktop',
        '--json',
        'app',
        'launch',
        '--params',
        JSON.stringify({
          argv: ['zoom', 'zoommtg://zoom.us/join?action=join&confno=123456789&pwd=secret'],
        }),
      ]);
    } finally {
      spawn.mockRestore();
    }
  });
  it('normalizes empty optional Zoom tool fields without inventing a join', () => {
    expect(parseZoomToolInput({ action: 'awareness', invitation_url: '', meeting_id: '' })).toEqual({
      action: 'awareness',
      args: [],
    });
    expect(() => parseZoomToolInput({ action: 'join', invitation_url: '', meeting_id: '' })).toThrow(
      'join requires invitation_url or meeting_id',
    );
    expect(() => parseZoomToolInput({ action: 'inspect' })).toThrow('unsupported Zoom action');
    expect(() =>
      parseZoomToolInput({ action: 'join', invitation_url: 'https://zoom.us/j/123456789', meeting_id: '123456789' }),
    ).toThrow('either invitation_url or meeting_id');
    expect(parseZoomToolInput({ action: 'audio', state: ' muted ' })).toEqual({ action: 'audio', args: ['muted'] });
  });
  it('executes a direct Zoom command exactly once without a model turn', async () => {
    const calls: Array<{ action: string; args: string[] }> = [];
    const notices: Array<{ message: string; level?: string }> = [];
    const handler = createZoomCommandHandler((action, args) => {
      calls.push({ action, args });
      return {
        exitCode: 0,
        control: action,
        changed: false,
        verified: true,
        evidence: { accessibility: { items: [{ name: 'large internal tree' }] } },
      };
    });

    await handler('stop-share', {
      ui: { notify: (message, level) => notices.push({ message, level }) },
    });

    expect(calls).toEqual([{ action: 'stop-share', args: [] }]);
    expect(notices).toHaveLength(1);
    expect(JSON.parse(notices[0].message)).toMatchObject({ control: 'stop-share', verified: true });
    expect(notices[0].message).not.toContain('large internal tree');
    expect(notices[0].level).toBe('info');
  });
  it('shares the named browser window with sound through verified generic Xorg primitives', () => {
    let pickerOpen = false;
    let targetSelected = false;
    let soundChecked = false;
    let sharing = false;
    const movedWindows: Array<{ window: number; workspace: number }> = [];
    const inputSteps: Array<Record<string, unknown>> = [];
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = {
          windows:
            session === 'console'
              ? [
                  ...(!sharing ? [{ id: 42, pid: 7, title: 'Meeting' }] : []),
                  { id: 84, pid: 8, title: 'xcsh Zoom AV UAT - Google Chrome' },
                  ...(sharing
                    ? [
                        { id: 127, pid: 7, title: 'annotate_toolbar' },
                        { id: 128, pid: 7, title: 'zoom_linux_float_video_window' },
                      ]
                    : []),
                  ...(pickerOpen
                    ? [{ id: 126, pid: 7, title: 'Select a window or an application that you want to share' }]
                    : []),
                ]
              : [],
        };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session !== 'console'
              ? []
              : sharing
                ? [{ name: 'Stop Share', role: 'push button', pid: 7, box: [900, 20, 100, 40] }]
                : pickerOpen
                  ? [
                      {
                        name: 'Select a window or an application that you want to share',
                        role: 'frame',
                        pid: 7,
                        box: [400, 200, 1000, 700],
                      },
                      {
                        name: 'xcsh Zoom AV UAT - Google Chrome',
                        role: 'filler',
                        pid: 7,
                        box: [460, 520, 720, 160],
                        selected: targetSelected,
                      },
                      {
                        name: 'Share sound',
                        role: 'check box',
                        pid: 7,
                        box: [1200, 580, 110, 28],
                        checked: soundChecked,
                      },
                      { name: 'Share', role: 'push button', pid: 7, box: [870, 830, 164, 32] },
                    ]
                  : [{ name: 'Share', role: 'push button', pid: 7, box: [1050, 900, 80, 50] }],
        };
      } else if (operation === 'input' && action === 'batch') {
        const steps = params.steps as Array<Record<string, unknown>>;
        inputSteps.push(...steps);
        for (const step of steps) {
          if (step.action === 'chord' && JSON.stringify(step.keys) === JSON.stringify(['Alt_L', 's']))
            pickerOpen = true;
          if (step.action !== 'click') continue;
          const x = Number(step.x);
          const y = Number(step.y);
          if (x === 580 && y === 600) targetSelected = true;
          if (x === 1255 && y === 594) soundChecked = true;
          if (x === 952 && y === 846 && targetSelected && soundChecked) {
            pickerOpen = false;
            sharing = true;
          }
          if (x === 950 && y === 40 && sharing) sharing = false;
        }
      } else if (operation === 'window' && action === 'workspace') {
        movedWindows.push({ window: Number(params.window), workspace: Number(params.workspace) });
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('share', ['browser'])).toMatchObject({
        exitCode: 0,
        control: 'share',
        target: 'browser_window',
        shared_sound: 'on',
        changed: true,
        verified: true,
      });
      expect(inputSteps).toContainEqual({ action: 'chord', keys: ['Alt_L', 's'] });
      expect(movedWindows).toEqual([
        { window: 127, workspace: 1 },
        { window: 128, workspace: 1 },
      ]);
      expect(inputSteps.some((step) => step.action === 'key' && String(step.key).includes('+'))).toBe(false);
      expect(call('stop-share', [])).toMatchObject({
        exitCode: 0,
        control: 'stop-share',
        previous: 'on',
        current: 'off',
        changed: true,
        verified: true,
      });
    } finally {
      spawn.mockRestore();
    }
  });
  it('retries a transient AT-SPI failure within the controller boundary', () => {
    let accessibilityCalls = 0;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      if (operation === 'window' && action === 'list') {
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(
            JSON.stringify({
              result: { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] },
            }),
          ),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      }
      if (operation === 'inspect' && action === 'accessibility') {
        accessibilityCalls += 1;
        if (accessibilityCalls === 1) {
          return { exitCode: 1, stdout: new Uint8Array(), stderr: new TextEncoder().encode('timed out') } as ReturnType<
            typeof Bun.spawnSync
          >;
        }
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(
            JSON.stringify({ result: { items: [{ name: 'Unmute', role: 'push button', pid: 7 }] } }),
          ),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      }
      return { exitCode: 0, stdout: new TextEncoder().encode('{"result":{}}'), stderr: new Uint8Array() } as ReturnType<
        typeof Bun.spawnSync
      >;
    });
    try {
      expect(call('status', [])).toMatchObject({ exitCode: 0, awareness: { meeting: 'in_meeting' } });
      expect(accessibilityCalls).toBeGreaterThanOrEqual(2);
    } finally {
      spawn.mockRestore();
    }
  });
  it('stops sharing through the retained active Zoom PID when the Meeting window is unmapped', () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), 'xcsh-zoom-stop-share-'));
    const previousStateDirectory = process.env.XCSH_ZOOM_STATE_DIR;
    process.env.XCSH_ZOOM_STATE_DIR = stateDirectory;
    let sharing = false;
    let informationOpen = false;
    let returnedToMeeting = false;
    const focused: number[] = [];
    let stopShortcuts = 0;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = {
          windows:
            session !== 'console'
              ? []
              : [
                  { id: 10, pid: 100, title: 'Zoom Workplace' },
                  ...(sharing
                    ? [
                        { id: 20, pid: 200, title: 'Zoom Workplace - Free account' },
                        ...(returnedToMeeting ? [{ id: 23, pid: 200, title: 'Meeting' }] : []),
                        { id: 21, pid: 200, title: 'annotate_toolbar' },
                        { id: 22, pid: 200, title: 'zoom_linux_float_video_window' },
                      ]
                    : [{ id: 23, pid: 200, title: 'Meeting' }]),
                ],
        };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session !== 'console'
              ? []
              : [
                  { name: 'Join a meeting, link', role: 'push button', pid: 100 },
                  ...(sharing
                    ? returnedToMeeting
                      ? [
                          { name: 'Unmute', role: 'push button', pid: 200 },
                          { name: 'Participants', role: 'push button', pid: 200 },
                          { name: 'Stop Share', role: 'push button', pid: 200, box: [900, 20, 100, 40] },
                        ]
                      : [{ name: 'Return to meeting', role: 'push button', pid: 200, box: [800, 300, 100, 60] }]
                    : informationOpen
                      ? [{ name: 'Meeting ID: 123 456 789', role: 'label', pid: 200 }]
                      : [
                          { name: 'Unmute', role: 'push button', pid: 200 },
                          { name: 'Share', role: 'push button', pid: 200 },
                          { name: 'Meeting information', role: 'push button', pid: 200, box: [1, 1, 20, 20] },
                        ]),
                ],
        };
      } else if (operation === 'window' && action === 'focus') {
        focused.push(Number(params.window));
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action === 'click' && Number(step.x) === 850 && Number(step.y) === 330) returnedToMeeting = true;
          else if (step.action === 'click' && Number(step.x) === 950 && Number(step.y) === 40) sharing = false;
          else if (step.action === 'click') informationOpen = true;
          if (step.action === 'key' && step.key === 'Escape') informationOpen = false;
          if (step.action === 'chord' && JSON.stringify(step.keys) === JSON.stringify(['Alt_L', 's'])) {
            stopShortcuts += 1;
          }
        }
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('status', [])).toMatchObject({ awareness: { meeting: 'in_meeting', meeting_id: '123456789' } });
      sharing = true;
      expect(call('stop-share', [])).toMatchObject({
        exitCode: 0,
        control: 'stop-share',
        previous: 'on',
        current: 'off',
        changed: true,
        verified: true,
      });
      expect(returnedToMeeting).toBe(true);
      expect(stopShortcuts).toBe(0);
    } finally {
      spawn.mockRestore();
      if (previousStateDirectory === undefined) delete process.env.XCSH_ZOOM_STATE_DIR;
      else process.env.XCSH_ZOOM_STATE_DIR = previousStateDirectory;
      rmSync(stateDirectory, { recursive: true, force: true });
    }
  });
  it('sends a named reaction through the semantic Zoom reaction menu', () => {
    let menuOpen = false;
    let reacted = false;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session === 'console'
              ? [
                  { name: 'Unmute', role: 'push button', pid: 7, box: [20, 900, 80, 50] },
                  { name: 'Participants', role: 'push button', pid: 7, box: [200, 900, 100, 50] },
                  { name: 'React', role: 'push button', pid: 7, box: [980, 900, 80, 50] },
                  ...(menuOpen ? [{ name: 'Thumbs up', role: 'push button', pid: 7, box: [917, 728, 36, 36] }] : []),
                ]
              : [],
        };
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action !== 'click') continue;
          if (Number(step.x) === 1020 && Number(step.y) === 925) menuOpen = true;
          if (Number(step.x) === 935 && Number(step.y) === 746) {
            menuOpen = false;
            reacted = true;
          }
        }
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('reaction', ['thumbs-up'])).toMatchObject({
        exitCode: 0,
        control: 'reaction',
        reaction: 'thumbs_up',
        changed: true,
        verified: true,
      });
      expect(reacted).toBe(true);
    } finally {
      spawn.mockRestore();
    }
  });
  it('routes bounded stimuli only through the verified virtual microphone sink', () => {
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session === 'console'
              ? [
                  { name: 'Mute', role: 'push button', pid: 7 },
                  { name: 'Participants', role: 'push button', pid: 7 },
                  { name: 'Share', role: 'push button', pid: 7 },
                  { name: 'Original Sound for Musicians: On', role: 'push button', pid: 7 },
                  { name: 'Select a microphone', role: 'menu item', pid: 7 },
                  { name: 'xcsh Microphone', role: 'check box', checked: true, pid: 7 },
                  { name: 'Select a speaker', role: 'menu item', pid: 7 },
                  { name: 'xorgctl_desktop', role: 'check box', checked: true, pid: 7 },
                  { name: 'Original sound for musicians', role: 'check box', checked: true, pid: 7 },
                ]
              : [],
        };
      } else if (operation === 'audio' && action === 'stimulus') {
        result = { stimulus: 'tones', sink: 'xcsh_microphone', retention: 'none', token_sha256: null };
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('stimulus', ['tones'])).toMatchObject({
        exitCode: 0,
        control: 'stimulus',
        kind: 'tones',
        session: 'console',
        media_session: 'desktop',
        sink: 'xcsh_microphone',
        retention: 'none',
        original_sound: 'on',
        changed: true,
        verified: true,
      });
    } finally {
      spawn.mockRestore();
    }
  });
  it('requires a complete bounded speech result from Xorg', () => {
    let requestedSeconds = 0;
    let complete = true;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session === 'console'
              ? [
                  { name: 'Mute', role: 'push button', pid: 7 },
                  { name: 'Participants', role: 'push button', pid: 7 },
                  { name: 'Share', role: 'push button', pid: 7 },
                  { name: 'Select a microphone', role: 'menu item', pid: 7 },
                  { name: 'xcsh Microphone', role: 'check box', checked: true, pid: 7 },
                  { name: 'Select a speaker', role: 'menu item', pid: 7 },
                  { name: 'xorgctl_desktop', role: 'check box', checked: true, pid: 7 },
                  { name: 'Original sound for musicians', role: 'check box', checked: true, pid: 7 },
                ]
              : [],
        };
      } else if (operation === 'audio' && action === 'stimulus') {
        requestedSeconds = Number(params.seconds);
        result = {
          stimulus: 'speech',
          sink: 'xcsh_microphone',
          retention: 'none',
          token_sha256: 'digest',
          complete,
        };
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('stimulus', ['speech'])).toMatchObject({
        exitCode: 0,
        kind: 'speech',
        complete: true,
        verified: true,
      });
      expect(requestedSeconds).toBe(8);
      complete = false;
      expect(call('stimulus', ['speech'])).toMatchObject({
        exitCode: 1,
        code: 'stimulus_verification_failed',
        verified: false,
      });
    } finally {
      spawn.mockRestore();
    }
  });
  it('enables and verifies Original Sound for Musicians before sending a stimulus', () => {
    let originalSound = false;
    let stimulusCalls = 0;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session === 'console'
              ? [
                  { name: 'Mute', role: 'push button', pid: 7 },
                  { name: 'Participants', role: 'push button', pid: 7 },
                  { name: 'Share', role: 'push button', pid: 7 },
                  {
                    name: `Original Sound for Musicians: ${originalSound ? 'On' : 'Off'}`,
                    role: 'push button',
                    pid: 7,
                    box: [20, 20, 240, 30],
                  },
                  { name: 'Select a microphone', role: 'menu item', pid: 7 },
                  { name: 'xcsh Microphone', role: 'check box', checked: true, pid: 7 },
                  { name: 'Select a speaker', role: 'menu item', pid: 7 },
                  { name: 'xorgctl_desktop', role: 'check box', checked: true, pid: 7 },
                  {
                    name: 'Original sound for musicians',
                    role: 'check box',
                    checked: originalSound,
                    pid: 7,
                    box: [300, 240, 300, 30],
                  },
                ]
              : [],
        };
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action === 'click' && Number(step.x) === 450 && Number(step.y) === 255) originalSound = true;
        }
      } else if (operation === 'audio' && action === 'stimulus') {
        stimulusCalls += 1;
        result = { stimulus: 'tones', sink: 'xcsh_microphone', retention: 'none', token_sha256: null };
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('stimulus', ['tones'])).toMatchObject({
        exitCode: 0,
        original_sound: 'on',
        verified: true,
      });
      expect(originalSound).toBe(true);
      expect(stimulusCalls).toBe(1);
    } finally {
      spawn.mockRestore();
    }
  });
  it('selects and verifies the virtual microphone, virtual speaker, and musician mode before a stimulus', () => {
    let menuOpen = false;
    let microphone = false;
    let speaker = false;
    let originalSound = false;
    let stimulusCalls = 0;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session === 'console'
              ? [
                  { name: 'Mute', role: 'push button', pid: 7 },
                  { name: 'Participants', role: 'push button', pid: 7 },
                  { name: 'Share', role: 'push button', pid: 7 },
                  {
                    name: `Original Sound for Musicians: ${originalSound ? 'On' : 'Off'}`,
                    role: 'push button',
                    pid: 7,
                    box: [20, 20, 240, 30],
                  },
                  { name: 'Audio Settings', role: 'push button', pid: 7, box: [300, 20, 20, 30] },
                  ...(menuOpen
                    ? [
                        { name: 'Select a microphone', role: 'menu item', pid: 7, box: [300, 60, 300, 30] },
                        {
                          name: 'Built-in Audio Analog Stereo',
                          role: 'check box',
                          checked: !microphone,
                          pid: 7,
                          box: [300, 90, 300, 30],
                        },
                        {
                          name: 'xcsh Microphone',
                          role: 'check box',
                          checked: microphone,
                          pid: 7,
                          box: [300, 120, 300, 30],
                        },
                        { name: 'Select a speaker', role: 'menu item', pid: 7, box: [300, 150, 300, 30] },
                        {
                          name: 'Built-in Audio Digital Stereo (IEC958)',
                          role: 'check box',
                          checked: !speaker,
                          pid: 7,
                          box: [300, 180, 300, 30],
                        },
                        {
                          name: 'xorgctl_desktop',
                          role: 'check box',
                          checked: speaker,
                          pid: 7,
                          box: [300, 210, 300, 30],
                        },
                        {
                          name: 'Original sound for musicians',
                          role: 'check box',
                          checked: originalSound,
                          pid: 7,
                          box: [300, 240, 300, 30],
                        },
                      ]
                    : []),
                ]
              : [],
        };
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action !== 'click') continue;
          const y = Number(step.y);
          if (y === 35 && Number(step.x) === 310) menuOpen = true;
          if (y === 135) microphone = true;
          if (y === 225) speaker = true;
          if (y === 255) originalSound = true;
        }
      } else if (operation === 'audio' && action === 'stimulus') {
        stimulusCalls += 1;
        result = { stimulus: 'tones', sink: 'xcsh_microphone', retention: 'none', token_sha256: null };
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('stimulus', ['tones'])).toMatchObject({
        exitCode: 0,
        microphone: 'xcsh Microphone',
        speaker: 'xorgctl_desktop',
        original_sound: 'on',
        verified: true,
      });
      expect({ menuOpen, microphone, speaker, originalSound, stimulusCalls }).toEqual({
        menuOpen: true,
        microphone: true,
        speaker: true,
        originalSound: true,
        stimulusCalls: 1,
      });
    } finally {
      spawn.mockRestore();
    }
  });
  it('rejects physical audio fallback when either required virtual device is unavailable', () => {
    for (const missing of ['microphone', 'speaker'] as const) {
      let menuOpen = false;
      let stimulusCalls = 0;
      const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
        const command = [...argv] as string[];
        if (command[0] === 'python3' && command.includes('hd'))
          return {
            exitCode: 0,
            stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
            stderr: new Uint8Array(),
          } as ReturnType<typeof Bun.spawnSync>;
        const session = command[command.indexOf('--session') + 1];
        const operation = command[command.indexOf('--json') + 1];
        const action = command[command.indexOf('--json') + 2];
        const paramsIndex = command.indexOf('--params');
        const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
        let result: Record<string, unknown> = {};
        if (operation === 'window' && action === 'list') {
          result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
        } else if (operation === 'inspect' && action === 'accessibility') {
          result = {
            items:
              session === 'console'
                ? [
                    { name: 'Mute', role: 'push button', pid: 7 },
                    { name: 'Participants', role: 'push button', pid: 7 },
                    { name: 'Share', role: 'push button', pid: 7 },
                    { name: 'Original Sound for Musicians: On', role: 'push button', pid: 7 },
                    { name: 'Audio Settings', role: 'push button', pid: 7, box: [300, 20, 20, 30] },
                    ...(menuOpen
                      ? [
                          { name: 'Select a microphone', role: 'menu item', pid: 7 },
                          ...(missing === 'microphone'
                            ? []
                            : [{ name: 'xcsh Microphone', role: 'check box', checked: true, pid: 7 }]),
                          { name: 'Built-in Audio Analog Stereo', role: 'check box', checked: true, pid: 7 },
                          { name: 'Select a speaker', role: 'menu item', pid: 7 },
                          ...(missing === 'speaker'
                            ? []
                            : [{ name: 'xorgctl_desktop', role: 'check box', checked: true, pid: 7 }]),
                          {
                            name: 'Built-in Audio Digital Stereo (IEC958)',
                            role: 'check box',
                            checked: true,
                            pid: 7,
                          },
                          { name: 'Original sound for musicians', role: 'check box', checked: true, pid: 7 },
                        ]
                      : []),
                  ]
                : [],
          };
        } else if (operation === 'input' && action === 'batch') {
          for (const step of params.steps as Array<Record<string, unknown>>) {
            if (step.action === 'click' && Number(step.y) === 35 && Number(step.x) === 310) menuOpen = true;
          }
        } else if (operation === 'audio' && action === 'stimulus') {
          stimulusCalls += 1;
          result = { stimulus: 'tones', sink: 'xcsh_microphone', retention: 'none', token_sha256: null };
        }
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ result })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      });
      try {
        expect(call('stimulus', ['tones'])).toMatchObject({
          exitCode: 1,
          code: `virtual_${missing}_unavailable`,
          verified: false,
        });
        expect(stimulusCalls).toBe(0);
      } finally {
        spawn.mockRestore();
      }
    }
  });
  it('leaves through the semantic confirmation and verifies meeting exit', () => {
    let confirmation = false;
    let left = false;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = {
          windows:
            session === 'console'
              ? left
                ? [{ id: 41, pid: 7, title: 'Zoom Workplace - Free account' }]
                : [{ id: 42, pid: 7, title: 'Meeting' }]
              : [],
        };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session !== 'console'
              ? []
              : left
                ? [{ name: 'New meeting', role: 'push button', pid: 7 }]
                : confirmation
                  ? [{ name: 'Leave meeting', role: 'push button', pid: 7, box: [1314, 837, 220, 32] }]
                  : [
                      { name: 'Participants', role: 'push button', pid: 7 },
                      { name: 'Unmute', role: 'push button', pid: 7 },
                      { name: 'Leave', role: 'push button', pid: 7, box: [1464, 901, 78, 53] },
                    ],
        };
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action !== 'click') continue;
          if (Number(step.x) === 1503 && Number(step.y) === 928) confirmation = true;
          if (Number(step.x) === 1424 && Number(step.y) === 853) left = true;
        }
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('leave', [])).toMatchObject({
        exitCode: 0,
        control: 'leave',
        previous: 'in_meeting',
        current: 'left',
        changed: true,
        verified: true,
      });
      expect(left).toBe(true);
    } finally {
      spawn.mockRestore();
    }
  });
  it('keeps Zoom-specific implementation out of the Xorg substrate', async () => {
    const root = join(import.meta.dir, '..', 'plugins', 'xorg');
    const visit = async (directory: string): Promise<string[]> => {
      const entries = await readdir(directory, { withFileTypes: true });
      return (
        await Promise.all(
          entries.map(async (entry) =>
            entry.isDirectory() ? visit(join(directory, entry.name)) : [join(directory, entry.name)],
          ),
        )
      ).flat();
    };
    for (const file of await visit(root)) {
      if (!file.endsWith('.py') && !file.endsWith('.ts')) continue;
      expect((await readFile(file, 'utf8')).toLowerCase()).not.toContain('zoom');
    }
  });

  it('scopes AT-SPI observations to PIDs visible in the selected Xorg session', async () => {
    const root = join(import.meta.dir, '..', 'plugins', 'xorg', 'scripts', 'xorgctl_lib');
    const dump = await readFile(join(root, 'atspi_dump.py'), 'utf8');
    const worker = await readFile(join(root, 'worker.py'), 'utf8');
    expect(dump).toContain('node.get_process_id()');
    expect(dump).toContain('Atspi.StateType.CHECKED');
    expect(dump).toContain('Atspi.StateType.SELECTED');
    expect(worker).toMatch(/item\.get\((["'])pid\1\) in visible_pids/);
    expect(worker).toMatch(/item\.get\((["'])showing\1\) is True/);
    expect(worker).toMatch(/item\.get\((["'])visible\1\) is True/);
    expect(worker).toMatch(/["']session_pid_filter["']:\s*sorted\(visible_pids\)/);
  });
  it('declares native installer argv for macOS, Linux, and Windows', async () => {
    for (const [plugin, exportName, expectedWindowsId] of [
      ['aws', 'awsInstallArgv', 'Amazon.AWSCLI'],
      ['azure', 'azureInstallArgv', 'Microsoft.AzureCLI'],
      ['gcloud', 'gcloudInstallArgv', 'Google.CloudSDK'],
      ['github', 'githubInstallArgv', 'GitHub.cli'],
      ['gitlab', 'gitlabInstallArgv', 'GitLab.glab'],
      ['terraform', 'terraformInstallArgv', 'Hashicorp.Terraform'],
    ] as const) {
      const entrypoint = plugin === 'terraform' ? 'extensions/integration.ts' : 'src/index.ts';
      const module = await import(`../plugins/${plugin}/${entrypoint}`);
      const installArgv = module[exportName] as (platform: string) => string[];
      expect(installArgv('darwin')[0]).toBe('brew');
      if (plugin === 'terraform') {
        const args = installArgv('linux');
        expect(args[0]).toBe('python3');
        expect(args[1]).toMatch(/\/scripts\/install_terraform\.py$/);
        expect(args).not.toContain('sudo');
      } else {
        expect(installArgv('linux')).toEqual(expect.arrayContaining(['apt-get']));
      }
      expect(installArgv('win32')).toEqual(['winget', 'install', '--exact', '--id', expectedWindowsId]);
    }
  });

  it('binds unattended Linux installers to the catalog with noninteractive sudo', async () => {
    if (process.platform !== 'linux') return;
    for (const plugin of ['aws', 'azure', 'gcloud', 'gitlab']) {
      const manifest = await Bun.file(
        join(import.meta.dir, '..', 'plugins', plugin, '.xcsh-plugin/plugin.json'),
      ).json();
      const effects = manifest.lifecycle.setupEffects.filter(
        (effect: { platform?: string; unattended?: boolean }) => effect.platform === 'linux' && effect.unattended,
      );
      expect(effects).toHaveLength(1);
      expect(effects[0].argv.slice(0, 5)).toEqual([
        'sudo',
        '-n',
        'env',
        'DEBIAN_FRONTEND=noninteractive',
        'NEEDRESTART_MODE=l',
      ]);
      const definitions = await definitionsFor(plugin);
      const plan = definitions.find((definition) => definition.setup)?.setup;
      expect(plan?.steps.some((step) => JSON.stringify(step.argv) === JSON.stringify(effects[0].argv))).toBe(true);
    }

    const terraformRoot = join(import.meta.dir, '..', 'plugins', 'terraform');
    const manifest = await Bun.file(join(terraformRoot, '.xcsh-plugin/plugin.json')).json();
    const effects = manifest.lifecycle.setupEffects.filter(
      (effect: { platform?: string; unattended?: boolean }) => effect.platform === 'linux' && effect.unattended,
    );
    const definitions = await definitionsFor('terraform');
    const plan = definitions.find((definition) => definition.setup)?.setup;
    expect(effects).toHaveLength(3);
    expect(
      plan?.steps.map((step) =>
        step.argv?.map((arg) => (arg.startsWith(terraformRoot + '/') ? arg.slice(terraformRoot.length + 1) : arg)),
      ),
    ).toEqual(effects.map((effect: { argv: string[] }) => effect.argv));
  });

  it('registers exactly the manifest-declared provider integrations', async () => {
    for (const [plugin, ids] of [
      ['aws', ['aws']],
      ['azure', ['azure', 'azure_resource_graph']],
      ['gcloud', ['gcloud']],
      ['github', ['github', 'github_email']],
      ['gitlab', ['gitlab']],
      ['salesforce', ['salesforce']],
    ] as const) {
      expect((await definitionsFor(plugin)).map((definition) => definition.id)).toEqual(ids);
    }
  });

  it('discloses every GitHub person-profile category in its setup plan', async () => {
    const [, email] = await definitionsFor('github');
    expect(email.setup?.profileFields).toEqual(['accounts', 'email', 'identifiers', 'sameAs', 'additionalProperty']);
  });

  it('routes Platform setup to the native F5 login profile wizard', async () => {
    const [platform] = await definitionsFor('platform');
    expect(platform.setup).toMatchObject({
      requiredEnvironment: ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_TENANT'],
      steps: [],
      verification: [],
      guidedAction: { kind: 'login_wizard' },
    });
  });

  it('defers GitHub authorization planning until setup is requested', async () => {
    const [, email] = await definitionsFor('github');
    expect(email.setup?.steps).toEqual([]);
    expect(email.setup?.verification.map((step) => step.argv.at(-1))).toEqual(['user', 'user/emails']);
  });

  it('registers every runtime integration declared by the marketplace manifests', async () => {
    for (const [plugin, ids] of [
      ['asm-migration', ['asm_migration']],
      ['aws', ['aws']],
      ['azure', ['azure', 'azure_resource_graph']],
      ['cloudstatus', ['cloudstatus']],
      ['firecrawl', ['firecrawl']],
      ['gcloud', ['gcloud']],
      ['github', ['github', 'github_email']],
      ['gitlab', ['gitlab']],
      ['herdr', ['herdr']],
      ['kvm', ['kvm']],
      ['platform', ['platform']],
      ['salesforce', ['salesforce']],
      ['terraform', ['terraform']],
      ['xorg', ['xorg']],
      ['zoom', ['zoom']],
    ] as const) {
      expect((await definitionsFor(plugin)).map((definition) => definition.id)).toEqual(ids);
    }
  });

  it('keeps ASM conversion ready without Platform or XC credentials', async () => {
    const [asm] = await definitionsFor('asm-migration', true);
    expect(asm.dependencies).toEqual([]);
    expect(asm.setup?.pluginDependencies).toEqual([]);
    expect(asm.setup?.requiredEnvironment).toEqual([]);
    const spawn = spyOn(Bun, 'spawnSync').mockReturnValue({ exitCode: 0 } as ReturnType<typeof Bun.spawnSync>);
    try {
      expect(await asm.probe()).toEqual({ state: 'ready' });
    } finally {
      spawn.mockRestore();
    }
  });

  it('registers cloudstatus Regional Edge policy through scoped advisories', async () => {
    const cloudstatus = await definitionsFor('cloudstatus');
    expect(cloudstatus.advisories).toHaveLength(1);
    expect(cloudstatus.advisories[0]).toMatchObject({
      id: 'cloudstatus.regional-edge',
      capabilities: ['read', 'bash', 'render_map'],
    });
  });

  it('registers the complete typed GitHub lifecycle surface', async () => {
    const github = await definitionsFor('github', true);
    expect(github.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'github_workflow',
        'github_issue_create',
        'github_pr_create',
        'github_pr_auto_merge',
        'github_pr_update_branch',
        'github_worktree_prepare',
        'github_worktree_cleanup',
      ]),
    );
  });

  it('registers callable Xorg and Zoom tools through the xcsh extension API', async () => {
    expect((await definitionsFor('xorg')).tools.map((tool) => tool.name)).toEqual(['xorg_desktop']);
    const zoom = await definitionsFor('zoom');
    expect(zoom.tools.map((tool) => tool.name)).toEqual(['zoom_meeting']);
    expect(zoom.commands.map((command) => command.name)).toEqual(['zoom']);
  });

  it('preserves arbitrary documented xorgctl parameters for tool calls', async () => {
    const [tool] = (await definitionsFor('xorg')).tools;
    expect(tool.parameters).toMatchObject({
      properties: { params: { type: 'object', additionalProperties: {} } },
    });
  });

  it('keeps the Xorg setup plan within the xcsh integration timeout contract', async () => {
    const [definition] = await definitionsFor('xorg');
    for (const step of definition.setup?.steps ?? []) {
      expect(step.timeoutMs).toBeGreaterThanOrEqual(1000);
      expect(step.timeoutMs).toBeLessThanOrEqual(900000);
    }
    for (const step of definition.setup?.verification ?? []) {
      expect(step.timeoutMs).toBeGreaterThanOrEqual(1000);
      expect(step.timeoutMs).toBeLessThanOrEqual(120000);
    }
  });

  it('exposes an Ubuntu-only Xorg setup contract without IPv6 readiness gates', async () => {
    const [definition] = await definitionsFor('xorg');
    const script = join(import.meta.dir, '..', 'plugins', 'xorg', 'scripts', 'xorgctl');
    const installedLauncher = join(homedir(), '.local', 'bin', 'xorgctl');
    expect(definition.setup?.steps).toEqual([
      {
        kind: 'install',
        argv: [script, 'setup', 'apply', '--params', JSON.stringify({ expected_version: xorgVersion })],
        timeoutMs: 900000,
      },
    ]);
    expect(definition.setup?.verification).toEqual([
      {
        argv: [
          installedLauncher,
          '--json',
          'setup',
          'status',
          '--params',
          JSON.stringify({ expected_version: xorgVersion }),
        ],
        timeoutMs: 30000,
      },
    ]);
    const calls: string[][] = [];
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      calls.push(command);
      const result = command.includes('capabilities')
        ? { version: xorgVersion }
        : { state: 'ready', version: xorgVersion };
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ ok: true, result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(await definition.probe()).toMatchObject({ state: 'ready' });
      expect(calls).toEqual([
        [installedLauncher, '--json', 'capabilities'],
        [installedLauncher, '--json', 'setup', 'status', '--params', JSON.stringify({ expected_version: xorgVersion })],
      ]);
    } finally {
      spawn.mockRestore();
    }

    const probe = Bun.spawnSync([
      'python3',
      script,
      '--json',
      'setup',
      'status',
      '--params',
      JSON.stringify({ expected_version: xorgVersion }),
    ]);
    expect(probe.exitCode).toBe(0);
    const payload = JSON.parse(new TextDecoder().decode(probe.stdout)) as {
      ok: boolean;
      result: {
        state: string;
        platform: { id: string; version_id: string };
        checks: { worker: { ready: boolean; version: string | null } } & Record<string, unknown>;
      };
    };
    expect(payload.ok).toBe(true);
    if (process.platform === 'linux') expect(payload.result.platform).toEqual({ id: 'ubuntu', version_id: '24.04' });
    else {
      expect(payload.result.platform).toEqual({ id: 'unknown', version_id: 'unknown' });
      expect(payload.result.state).toBe('degraded');
    }
    expect(payload.result.version).toBe(xorgVersion);
    expect(['ready', 'degraded']).toContain(payload.result.state);
    expect(typeof payload.result.checks.worker.ready).toBe('boolean');
    expect(JSON.stringify(payload).toLowerCase()).not.toContain('ipv6');
  }, 15_000);

  it('pins Zoom controls to the owned desktop UAT session', async () => {
    const source = await readFile(
      join(import.meta.dir, '..', 'plugins', 'zoom', 'extensions', 'integration.ts'),
      'utf8',
    );
    expect(source).toContain("const DEFAULT_SESSION = 'desktop'");
    expect(source).toContain("'--session',");
  });

  it('derives normalized meeting awareness without guessing missing states', () => {
    expect(deriveMeetingId([{ name: 'Meeting ID123 4567 8901' }])).toBe('12345678901');
    expect(deriveMeetingId([{ name: 'Meeting information' }])).toBeUndefined();
    expect(
      deriveAwareness(
        [
          { name: 'Participants' },
          { name: 'Unmute' },
          { name: 'Start Video' },
          { name: 'Share Screen' },
          { name: 'Lower Hand' },
        ],
        [{ id: 7, pid: 42, title: 'Zoom Meeting' }],
      ),
    ).toMatchObject({
      meeting: 'in_meeting',
      meeting_id: 'unknown',
      audio: 'muted',
      video: 'off',
      share: 'off',
      hand: 'raised',
    });
    expect(deriveAwareness([], []).meeting).toBe('unknown');
    expect(
      discoverActiveMeetingSession({
        console: [{ title: 'Meeting', pid: 42 }],
        desktop: [{ title: 'Zoom Workplace', pid: 84 }],
      }),
    ).toBe('console');
    expect(
      discoverZoomSession({
        console: [{ title: 'Zoom Workplace - Free account', pid: 42 }],
        desktop: [{ title: 'Zoom Workplace', pid: 84 }],
      }),
    ).toBe('console');
  });
  it('resolves the active meeting identity for status from Zoom meeting information', () => {
    let informationOpen = false;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = { windows: session === 'console' ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items: informationOpen
            ? [{ name: 'Meeting ID: 123 4567 8901', role: 'label', pid: 7 }]
            : [
                { name: 'Mute', role: 'push button', pid: 7 },
                { name: 'Stop Video', role: 'push button', pid: 7 },
                { name: 'Share', role: 'push button', pid: 7 },
                { name: 'Meeting information', role: 'push button', pid: 7, box: [1, 1, 20, 20] },
              ],
        };
      } else if (operation === 'input' && action === 'batch') {
        informationOpen = true;
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('status', [])).toMatchObject({
        exitCode: 0,
        session: 'console',
        awareness: { meeting: 'in_meeting', meeting_id: '12345678901' },
      });
    } finally {
      spawn.mockRestore();
    }
  });
  it('retains verified meeting identity while Zoom replaces the meeting window during sharing', () => {
    const stateDirectory = mkdtempSync(join(tmpdir(), 'xcsh-zoom-state-'));
    const previousStateDirectory = process.env.XCSH_ZOOM_STATE_DIR;
    process.env.XCSH_ZOOM_STATE_DIR = stateDirectory;
    let sharing = false;
    let informationOpen = false;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') {
        result = {
          windows:
            session !== 'console'
              ? []
              : sharing
                ? [{ id: 43, pid: 7, title: 'zoom_linux_float_video_window' }]
                : [{ id: 42, pid: 7, title: 'Meeting' }],
        };
      } else if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items:
            session !== 'console'
              ? []
              : sharing
                ? [{ name: 'Stop Share', role: 'push button', pid: 7, box: [900, 20, 100, 40] }]
                : informationOpen
                  ? [{ name: 'Meeting ID: 123 4567 8901', role: 'label', pid: 7 }]
                  : [
                      { name: 'Mute', role: 'push button', pid: 7 },
                      { name: 'Meeting information', role: 'push button', pid: 7, box: [1, 1, 20, 20] },
                    ],
        };
      } else if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action === 'click') informationOpen = true;
          if (step.action === 'key' && step.key === 'Escape') informationOpen = false;
        }
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('status', [])).toMatchObject({
        awareness: { meeting: 'in_meeting', meeting_id: '12345678901' },
      });
      sharing = true;
      expect(call('status', [])).toMatchObject({
        awareness: { meeting: 'sharing', meeting_id: '12345678901' },
      });
    } finally {
      spawn.mockRestore();
      if (previousStateDirectory === undefined) delete process.env.XCSH_ZOOM_STATE_DIR;
      else process.env.XCSH_ZOOM_STATE_DIR = previousStateDirectory;
      rmSync(stateDirectory, { recursive: true, force: true });
    }
  });

  it('returns unchanged only when the active meeting identity matches', () => {
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      if (operation === 'window') {
        const windows = session === 'console' ? [{ title: 'Meeting', pid: 42 }] : [];
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ result: { windows } })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(
          JSON.stringify({
            result: {
              items: [
                { name: 'Meeting ID123 4567 8901', pid: 42 },
                { name: 'Stop video', role: 'push button', pid: 42 },
                { name: 'Select a camera', role: 'menu item', pid: 42 },
                { name: 'xcsh Camera', role: 'check box', checked: true, pid: 42 },
              ],
            },
          }),
        ),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('join', ['https://zoom.example.com/j/12345678901?pwd=secret'])).toMatchObject({
        exitCode: 0,
        session: 'console',
        changed: false,
        verified: true,
        meeting_identity: '12345678901',
      });
      expect(call('join', ['123456789'])).toMatchObject({
        exitCode: 1,
        code: 'active_meeting_conflict',
        changed: false,
        verified: true,
      });
    } finally {
      spawn.mockRestore();
    }
  });

  it('reuses an existing Zoom client without treating its home window as an active meeting', () => {
    let launched = false;
    const calls: string[][] = [];
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      calls.push(command);
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      if (operation === 'window') {
        const windows =
          session === 'console'
            ? launched
              ? [{ title: 'Meeting', pid: 42 }]
              : [{ title: 'Zoom Workplace - Free account', pid: 42 }]
            : [];
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ result: { windows } })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      }
      if (operation === 'app') launched = true;
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(
          JSON.stringify({
            result: {
              items: [
                { name: 'Meeting ID123 4567 8901', pid: 42 },
                { name: 'Stop video', role: 'push button', pid: 42 },
                { name: 'Select a camera', role: 'menu item', pid: 42 },
                { name: 'xcsh Camera', role: 'check box', checked: true, pid: 42 },
              ],
            },
          }),
        ),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(call('join', ['https://zoom.example.com/j/12345678901?pwd=secret'])).toMatchObject({
        exitCode: 0,
        state: 'in_meeting',
        changed: true,
        verified: true,
      });
      expect(calls).toContainEqual([
        'xorgctl',
        '--session',
        'console',
        '--json',
        'app',
        'launch',
        '--params',
        JSON.stringify({
          argv: ['zoom', 'zoommtg://zoom.example.com/join?action=join&confno=12345678901&pwd=secret'],
        }),
      ]);
    } finally {
      spawn.mockRestore();
    }
  });

  it('declares integrated plugin extension entrypoints where installed xcsh loads them', async () => {
    for (const plugin of ['ghostty', 'herdr', 'xorg', 'zoom']) {
      const manifest = JSON.parse(
        await readFile(join(import.meta.dir, '..', 'plugins', plugin, '.xcsh-plugin', 'plugin.json'), 'utf8'),
      ) as { extensions?: string[] };
      expect(manifest.extensions).toEqual(['extensions/integration.ts']);
    }
  });

  it('declares immutable argv arrays and environment names without values', async () => {
    for (const plugin of ['aws', 'azure', 'gcloud', 'github', 'gitlab', 'salesforce']) {
      const definitions = await definitionsFor(plugin);
      const plan = definitions.find((definition) => definition.setup)?.setup;
      expect(plan).toBeDefined();
      if (!plan) throw new Error(`${plugin} did not declare a setup plan`);
      expect(plan.steps.every((step) => Array.isArray(step.argv) && step.argv.length > 0)).toBe(true);
      expect(plan.requiredEnvironment.every((name) => /^[A-Z_][A-Z0-9_]*$/.test(name))).toBe(true);
      expect(JSON.stringify(plan)).not.toMatch(/token=[^"\s]+|password=[^"\s]+|secret=[^"\s]+/i);
    }
  });

  it('declares GCloud Platform installation dependency while Terraform remains optional', async () => {
    const definitions = await definitionsFor('gcloud');
    const gcloud = definitions.find((definition) => definition.id === 'gcloud');
    expect(gcloud?.dependencies).toEqual(['platform']);
    expect(gcloud?.setup?.pluginDependencies).toEqual(['platform']);
    const manifest = await Bun.file(join(import.meta.dir, '..', 'plugins/gcloud/.xcsh-plugin/plugin.json')).json();
    const catalog = await Bun.file(join(import.meta.dir, '..', '.xcsh-plugin/marketplace.json')).json();
    expect(manifest.lifecycle.pluginDependencies).toEqual(['platform']);
    expect(
      catalog.plugins.find((entry: { name: string }) => entry.name === 'gcloud').lifecycle.pluginDependencies,
    ).toEqual(['platform']);
  });

  it('runs KVM setup through its idempotent v2 controller', async () => {
    const [kvm] = await definitionsFor('kvm');
    const controller = join(import.meta.dir, '..', 'plugins', 'kvm', 'scripts', 'kvm-smsv2ctl');
    expect(kvm.dependencies).toEqual(supportsKvmController() ? ['platform'] : []);
    expect(kvm.setup?.pluginDependencies).toEqual(['platform']);
    expect(kvm.setup?.steps).toHaveLength(1);
    expect(kvm.setup?.steps[0]).toMatchObject({
      kind: 'install',
      argv: [controller, '--json', 'setup', 'apply'],
      timeoutMs: 7_200_000,
      environment: ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_NAMESPACE'],
      isSatisfied: expect.any(Function),
    });
    expect(kvm.setup?.steps[0]).not.toHaveProperty('stdin');
    expect(kvm.setup?.verification).toEqual([{ argv: [controller, '--json', 'setup', 'status'], timeoutMs: 60_000 }]);
  });

  it('keeps non-human principals as account associations only', async () => {
    const [aws] = await definitionsFor('aws');
    if (!aws.profile) throw new Error('AWS did not declare a profile projection');
    const projection = aws.profile({
      Account: '123456789012',
      Arn: 'arn:aws:sts::123456789012:assumed-role/ci/job',
    });
    expect(projection.facts.accounts).toEqual([
      {
        provider: 'aws',
        identifier: 'arn:aws:sts::123456789012:assumed-role/ci/job',
        principalType: 'role',
        accountId: '123456789012',
      },
    ]);
    expect(projection.facts.email).toBeUndefined();
    expect(projection.facts.givenName).toBeUndefined();

    const [salesforce] = await definitionsFor('salesforce');
    if (!salesforce.profile) throw new Error('Salesforce did not declare a profile projection');
    const automated = salesforce.profile({
      orgId: '<organization-id>',
      userId: '005000000000001',
      username: 'automation@example.com',
      userType: 'AutomatedProcess',
      instanceUrl: '<instance-url>',
      collectedAt: '2026-01-01T00:00:00.000Z',
      managerName: 'Must Not Escape',
      discoveredRole: 'bot',
    });
    expect(automated.facts.accounts).toEqual([
      {
        provider: 'salesforce',
        identifier: '005000000000001',
        principalType: 'service',
        accountId: '<organization-id>',
        username: 'automation@example.com',
      },
    ]);
    expect(automated.facts.identifiers).toBeUndefined();
    expect(automated.facts.manager).toBeUndefined();
    expect(automated.facts.role).toBeUndefined();
  });

  it('uses exact Salesforce probe argv and propagates retry headers', async () => {
    const [definition] = await definitionsFor('salesforce');
    const spawn = spyOn(Bun, 'spawnSync').mockReturnValue({
      exitCode: 1,
      stdout: new Uint8Array(),
      stderr: new TextEncoder().encode('HTTP 429\nRetry-After: 120'),
    } as ReturnType<typeof Bun.spawnSync>);
    try {
      expect(await definition.probe()).toEqual({
        state: 'rate_limited',
        reason: 'rate_limited',
        retryAfterMs: 120_000,
      });
      expect(spawn.mock.calls.map(([argv]) => [...argv])).toEqual([['sf', 'org', 'display', '--json']]);
    } finally {
      spawn.mockRestore();
    }
  });

  it('declares terminal-camera setup with all three explicit plugin dependencies', async () => {
    const [zoom] = await definitionsFor('zoom');
    const setup = join(import.meta.dir, '..', 'plugins', 'zoom', 'scripts', 'zoom-setup.py');
    expect(zoom.setup).toEqual({
      pluginDependencies: ['xorg', 'herdr', 'ghostty'],
      requiredEnvironment: [],
      profileFields: [],
      steps: [{ kind: 'install', argv: ['python3', setup, 'apply', '--json'], timeoutMs: 900000 }],
      verification: [{ argv: ['python3', setup, 'verify', '--json'], timeoutMs: 120000 }],
    });
  });

  it.each([
    { existing: false, videoOn: false, cameraAvailable: true, match: true },
    { existing: true, videoOn: false, cameraAvailable: true, match: true },
    { existing: true, videoOn: true, cameraAvailable: true, match: true },
    { existing: true, videoOn: false, cameraAvailable: false, match: true },
    { existing: true, videoOn: false, cameraAvailable: true, match: false },
  ])('enables and verifies virtual camera video for matching joins', (scenario) => {
    let joined = scenario.existing;
    let joinedSession = 'console';
    let videoOn = scenario.videoOn;
    let menuOpen = false;
    let toggles = 0;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const session = command[command.indexOf('--session') + 1];
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const index = command.indexOf('--params');
      const params = index >= 0 ? JSON.parse(command[index + 1]) : {};
      let result = {};
      if (operation === 'app' && action === 'launch') {
        joined = true;
        joinedSession = session;
      }
      if (operation === 'window' && action === 'list')
        result = { windows: joined && session === joinedSession ? [{ id: 42, pid: 7, title: 'Meeting' }] : [] };
      if (operation === 'inspect')
        result = {
          items: [
            { name: scenario.match ? 'Meeting ID 123456789' : 'Meeting ID 987654321', pid: 7 },
            { name: videoOn ? 'Stop video' : 'Start video', role: 'push button', pid: 7 },
            { name: 'Unmute', role: 'push button', pid: 7 },
            { name: 'Video Settings, menu item', role: 'push button', pid: 7, box: [10, 10, 20, 20] },
            ...(menuOpen
              ? [
                  { name: 'Select a camera', role: 'menu item', pid: 7 },
                  ...(scenario.cameraAvailable
                    ? [{ name: 'xcsh Camera', role: 'check box', checked: true, pid: 7 }]
                    : []),
                ]
              : []),
          ],
        };
      if (operation === 'input')
        for (const step of params.steps ?? []) {
          if (step.action === 'click' && step.y === 20) menuOpen = true;
          if (step.action === 'key' && step.key === 'Escape') menuOpen = false;
          if (step.action === 'chord' && step.keys?.includes('v')) {
            videoOn = !videoOn;
            toggles++;
          }
        }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      const result = call('join', ['123456789']);
      if (!scenario.match) expect(result).toMatchObject({ exitCode: 1, code: 'active_meeting_conflict' });
      else if (!scenario.cameraAvailable)
        expect(result).toMatchObject({ exitCode: 1, code: 'virtual_camera_unavailable' });
      else {
        expect(result).toMatchObject({ exitCode: 0, video: 'on', camera: 'xcsh Camera', verified: true });
        expect(videoOn).toBe(true);
      }
      expect(toggles).toBe(scenario.match && scenario.cameraAvailable && !scenario.videoOn ? 1 : 0);
    } finally {
      spawn.mockRestore();
    }
  });

  it.each([true, false])('requires verified HD before video-on succeeds', (verified) => {
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: verified ? 0 : 1,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: verified, verified, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const operation = command[command.indexOf('--json') + 1];
      const result =
        operation === 'window'
          ? { windows: [{ id: 42, pid: 7, title: 'Meeting' }] }
          : operation === 'inspect'
            ? {
                items: [
                  { name: 'Stop video', role: 'push button', pid: 7 },
                  { name: 'Select a camera', role: 'menu item', pid: 7 },
                  { name: 'xcsh Camera', role: 'check box', checked: true, pid: 7 },
                ],
              }
            : {};
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      const result = call('video', ['on']);
      expect(result.exitCode).toBe(verified ? 0 : 1);
      if (verified) expect(result).toMatchObject({ hd: true, verified: true });
      else expect(result).toMatchObject({ code: 'zoom_hd_verification_failed', verified: false });
    } finally {
      spawn.mockRestore();
    }
  });

  it('selects and verifies only xcsh Camera before enabling video', () => {
    let menuOpen = false;
    let selected = false;
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const paramsIndex = command.indexOf('--params');
      const params = paramsIndex >= 0 ? (JSON.parse(command[paramsIndex + 1]) as Record<string, unknown>) : {};
      let result: Record<string, unknown> = {};
      if (operation === 'window' && action === 'list') result = { windows: [{ id: 42, pid: 7, title: 'Meeting' }] };
      if (operation === 'inspect' && action === 'accessibility') {
        result = {
          items: [
            { name: 'Stop Video', role: 'push button', pid: 7 },
            { name: 'Video Settings', role: 'push button', pid: 7, box: [20, 20, 20, 30] },
            ...(menuOpen
              ? [
                  { name: 'Select a camera', role: 'menu item', pid: 7, box: [20, 60, 200, 30] },
                  { name: 'Integrated Camera', role: 'check box', checked: !selected, pid: 7, box: [20, 90, 200, 30] },
                  { name: 'xcsh Camera', role: 'check box', checked: selected, pid: 7, box: [20, 120, 200, 30] },
                ]
              : []),
          ],
        };
      }
      if (operation === 'input' && action === 'batch') {
        for (const step of params.steps as Array<Record<string, unknown>>) {
          if (step.action !== 'click') continue;
          if (Number(step.y) === 35) menuOpen = true;
          if (Number(step.y) === 135) selected = true;
        }
      }
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(ensureVirtualCamera('console')).toMatchObject({
        exitCode: 0,
        camera: 'xcsh Camera',
        verified: true,
      });
      expect(selected).toBe(true);
    } finally {
      spawn.mockRestore();
    }
  });

  it('refuses physical-camera fallback when xcsh Camera is unavailable', () => {
    const spawn = spyOn(Bun, 'spawnSync').mockImplementation((argv) => {
      const command = [...argv] as string[];
      if (command[0] === 'python3' && command.includes('hd'))
        return {
          exitCode: 0,
          stdout: new TextEncoder().encode(JSON.stringify({ hd: true, verified: true, changed: false })),
          stderr: new Uint8Array(),
        } as ReturnType<typeof Bun.spawnSync>;
      const operation = command[command.indexOf('--json') + 1];
      const action = command[command.indexOf('--json') + 2];
      const result =
        operation === 'window' && action === 'list'
          ? { windows: [{ id: 42, pid: 7, title: 'Meeting' }] }
          : operation === 'inspect'
            ? {
                items: [
                  { name: 'Video Settings', role: 'push button', pid: 7, box: [20, 20, 20, 30] },
                  { name: 'Select a camera', role: 'menu item', pid: 7, box: [20, 60, 200, 30] },
                  { name: 'Integrated Camera', role: 'check box', checked: true, pid: 7, box: [20, 90, 200, 30] },
                ],
              }
            : {};
      return {
        exitCode: 0,
        stdout: new TextEncoder().encode(JSON.stringify({ result })),
        stderr: new Uint8Array(),
      } as ReturnType<typeof Bun.spawnSync>;
    });
    try {
      expect(ensureVirtualCamera('console')).toMatchObject({
        exitCode: 1,
        code: 'virtual_camera_unavailable',
        verified: false,
      });
    } finally {
      spawn.mockRestore();
    }
  });
});

describe('catalog tool presentation mappings', () => {
  for (const plugin of [
    'salesforce',
    'platform',
    'aws',
    'azure',
    'gcloud',
    'github',
    'gitlab',
    'kvm',
    'asm-migration',
    'xorg',
    'zoom',
  ]) {
    it(`${plugin} maps all registered tools without runtime renderer imports`, async () => {
      const definitions = await definitionsFor(plugin, true);
      expect(definitions.tools.length).toBeGreaterThan(0);
      if (plugin === 'salesforce') expect(definitions.tools).toHaveLength(8);
      for (const tool of definitions.tools) {
        const presentation = (
          tool as typeof tool & {
            presentation: {
              call(args: unknown, options: unknown): unknown;
              result(result: unknown, options: unknown, args: unknown): unknown;
            };
          }
        ).presentation;
        expect(presentation).toBeDefined();
        expect(presentation.call({ count: 0, enabled: false }, { expanded: false, isPartial: false })).toBeDefined();
        expect(
          presentation.result(
            {
              content: [{ type: 'text', text: '{"records":[{"total":0,"enabled":false,"missing":null}]}' }],
            },
            { expanded: false, isPartial: false },
            {},
          ),
        ).toBeDefined();
        expect(
          JSON.stringify(
            presentation.result(
              {
                isError: true,
                content: [{ type: 'text', text: 'Corrective guidance for a synthetic invalid field' }],
              },
              { expanded: false, isPartial: false },
              {},
            ),
          ),
        ).toContain(plugin === 'zoom' ? 'readiness is unverified' : 'Corrective guidance');
      }
    });
  }
});

describe('Ghostty unsupported host readiness', () => {
  for (const reason of [
    'unsupported_platform:os_release_unavailable',
    'unsupported_platform:requires_ubuntu_24.04_amd64_or_arm64',
  ]) {
    it(`classifies ${reason} as unavailable and skips install-authorized setup`, async () => {
      const definition = (await definitionsFor('ghostty'))[0];
      if (!definition) throw new Error('Ghostty integration fixture was not registered');
      const spawn = spyOn(Bun, 'spawnSync').mockReturnValue({
        exitCode: 1,
        stdout: new TextEncoder().encode(JSON.stringify({ state: 'unavailable', reason })),
      } as ReturnType<typeof Bun.spawnSync>);
      try {
        const snapshot = await definition.probe();
        expect(snapshot).toMatchObject({ state: 'unavailable', reason });
        const { executeInstallAuthorizedSetup } = await import(
          '../scripts/agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/integrations/setup'
        );
        let setupRuns = 0;
        const result = await executeInstallAuthorizedSetup({
          plugin: 'ghostty',
          lifecycle: { setupRequired: true, setupAuthorization: 'install' },
          trigger: 'direct-install',
          handles: [
            { id: 'ghostty', plugin: 'ghostty', setupPlan: definition.setup, get: async () => snapshot },
          ] as never,
          run: async () => {
            setupRuns++;
            throw new Error('Unsupported hosts must never execute setup');
          },
        });
        expect(result).toMatchObject({ state: 'unavailable', reason });
        expect(setupRuns).toBe(0);
        expect(spawn).toHaveBeenCalledTimes(1);
      } finally {
        spawn.mockRestore();
      }
    });
  }
});

describe('registered health and authenticated readiness probes', () => {
  it('only reports Platform ready after an authenticated namespace read', async () => {
    const platform = (await definitionsFor('platform'))[0];
    const names = ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_TENANT'] as const;
    const before = names.map((name) => process.env[name]);
    let status = 200;
    let body = { items: [] as unknown[] };
    let method = '';
    let route = '';
    let authenticated = false;
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(request) {
        method = request.method;
        route = new URL(request.url).pathname;
        authenticated = request.headers.get('authorization') === 'APIToken fixture-token';
        return Response.json(body, { status });
      },
    });
    try {
      delete process.env.XCSH_API_TOKEN;
      expect(await platform.probe()).toMatchObject({ state: 'setup_required', reason: 'not_authenticated' });
      process.env.XCSH_API_URL = server.url.href;
      process.env.XCSH_API_TOKEN = 'fixture-token';
      process.env.XCSH_TENANT = 'fixture';
      expect(await platform.probe()).toMatchObject({ state: 'ready' });
      expect({ method, route, authenticated }).toEqual({
        method: 'GET',
        route: '/api/web/namespaces',
        authenticated: true,
      });
      status = 403;
      expect(await platform.probe()).toMatchObject({ state: 'unavailable', reason: 'permission_denied' });
      status = 401;
      expect(await platform.probe()).toMatchObject({ state: 'setup_required', reason: 'expired' });
      status = 503;
      expect(await platform.probe()).toMatchObject({ state: 'unavailable', reason: 'network' });
      status = 200;
      body = {} as typeof body;
      expect(await platform.probe()).toMatchObject({ state: 'error', reason: 'invalid_response' });
    } finally {
      server.stop(true);
      names.forEach((name, index) => {
        if (before[index] === undefined) delete process.env[name];
        else process.env[name] = before[index];
      });
    }
  });

  it('returns Firecrawl outage and recovery without a setup command', async () => {
    const firecrawl = (await definitionsFor('firecrawl'))[0];
    const original = process.env.FIRECRAWL_API_URL;
    let status = 503;
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () =>
        Response.json({ message: 'Firecrawl API', documentation_url: 'https://docs.firecrawl.dev' }, { status }),
    });
    try {
      process.env.FIRECRAWL_API_URL = server.url.href;
      expect(await firecrawl.probe()).toMatchObject({ state: 'unavailable', reason: 'network' });
      expect(firecrawl.setup?.steps).toEqual([]);
      status = 200;
      expect(await firecrawl.probe()).toMatchObject({ state: 'ready' });
    } finally {
      server.stop(true);
      if (original === undefined) delete process.env.FIRECRAWL_API_URL;
      else process.env.FIRECRAWL_API_URL = original;
    }
  });
});
