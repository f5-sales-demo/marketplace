import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import observe from '../scripts/observe-marketplace-campaign';

async function harness(
  mode: string,
  check: (state: any) => Promise<void>,
  prepare?: (plugin: string, scenario: string) => void,
  runtime = { registered: ['read', 'aws_sts_whoami'], active: (names: string[]) => names },
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'marketplace-observer-')));
  const previous = { ...process.env };
  let stopCapture: (() => void) | undefined;
  try {
    const plugin = join(root, 'plugin');
    mkdirSync(join(plugin, '.xcsh-plugin'), { recursive: true });
    writeFileSync(
      join(plugin, '.xcsh-plugin/plugin.json'),
      JSON.stringify({
        name: 'aws',
        version: '2.3.0',
        extensions: ['entry.ts'],
      }),
    );
    writeFileSync(
      join(plugin, 'entry.ts'),
      `export default function(api) {
      api.registerTool({ name: 'aws_sts_whoami', execute: async () => api.exec('aws', ['sts', 'get-caller-identity']) });
      api.registerCommand('identity', { handler: async (args, ctx) => { ctx.ui.notify(args, 'info'); return 'exact-result'; } });
      api.on('before_agent_start', async (_event, ctx) => { ctx.ui.setStatus('identity', 'synthetic'); api.sendMessage({customType:'identity', content:'synthetic', display:false}); return {message:{customType:'hint',content:'synthetic',display:false}}; });
    }`,
    );
    const scenario = join(root, 'scenario.json');
    writeFileSync(
      scenario,
      JSON.stringify({
        id: 'identity',
        calls: [{ tool: 'aws_sts_whoami', args: {} }],
        guidance: [],
        commands: [{ name: 'identity', args: 'reviewed' }],
      }),
    );
    const registry = join(root, 'registry.json');
    writeFileSync(
      registry,
      JSON.stringify({
        plugins: {
          'aws@synthetic': [{ installPath: plugin, version: '2.3.0' }],
        },
      }),
    );
    const fixtures = join(root, 'fixtures.json');
    writeFileSync(
      fixtures,
      JSON.stringify([
        {
          id: 'identity',
          tool: 'aws_sts_whoami',
          args: {},
          result: { content: [{ type: 'text', text: 'synthetic' }] },
        },
      ]),
    );
    const captureRoot = join(root, 'capture');
    Object.assign(process.env, {
      MARKETPLACE_CAMPAIGN_ROOT: captureRoot,
      MARKETPLACE_CAMPAIGN_PLUGIN: plugin,
      MARKETPLACE_CAMPAIGN_NAME: 'aws',
      MARKETPLACE_CAMPAIGN_SCENARIO: scenario,
      MARKETPLACE_CAMPAIGN_REGISTRY: registry,
      MARKETPLACE_CAMPAIGN_MODE: mode,
      MARKETPLACE_CAMPAIGN_FIXTURES: fixtures,
    });
    const handlers = new Map<string, any[]>();
    const commands = new Map<string, any>();
    const tools = new Map<string, any>();
    let executed = 0;
    let activeTools: string[] = [];
    let appearanceGate: Promise<void> = Promise.resolve();
    const api = {
      pi: {
        VERSION: '23.9.3',
        ToolExecutionComponent: class {
          setArgsComplete() {}
          updateResult() {}
          setExpanded() {}
          stopAnimation() {}
          invalidate() {}
          render() {
            return ['synthetic identity'];
          }
        },
        AssistantMessageComponent: class {},
        setSymbolPreset: () => appearanceGate,
      },
      on: (name: string, handler: any) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
      registerTool: (tool: any) => tools.set(tool.name, tool),
      registerCommand: (name: string, command: any) => commands.set(name, command),
      exec: async () => {
        executed++;
        return 'executed';
      },
      sendMessage: () => {},
      getAllTools: () => runtime.registered,
      getActiveTools: () => activeTools,
      setActiveTools: async (names: string[]) => {
        activeTools = runtime.active(names);
      },
    };
    prepare?.(plugin, scenario);
    await observe(api);
    await check({
      handlers,
      commands,
      tools,
      executed: () => executed,
      activeTools: () => activeTools,
      root: captureRoot,
      gate: (promise: Promise<void>) => {
        appearanceGate = promise;
      },
      capture: async () => {
        let component: any;
        let closed = 0;
        await commands.get('marketplace-campaign-capture').handler('', {
          ui: {
            setTheme: async () => ({ success: true }),
            custom: async (factory: any) => {
              component = factory({ requestRender() {} }, {}, {}, () => closed++);
            },
          },
        });
        stopCapture = () => component.handleInput('\u001b');
        return { component, closed: () => closed };
      },
    });
  } finally {
    stopCapture?.();
    await new Promise((resolve) => setTimeout(resolve, 80));
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
    rmSync(root, { recursive: true });
  }
}

const shellCommand = 'printf "%s\\n" "$QUERY"\n';
function prepareGuidance(plugin: string, path: string) {
  writeFileSync(join(plugin, 'guide.md'), '# Safe identity guidance\n\nRead-only synthetic example.\n');
  const scenario = JSON.parse(readFileSync(path, 'utf8'));
  scenario.guidance = ['guide.md'];
  scenario.guidanceOptions = [{ sel: '', timeout: 20 }];
  writeFileSync(path, JSON.stringify(scenario));
}

test('admitted guidance reads have a separate rendering lane and preserve workflow case IDs', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md'), sel: '', timeout: 20 };
      const call = { toolName: 'read', toolCallId: 'guidance', input };
      expect(handlers.get('tool_call')[0](call)).toBeUndefined();
      handlers.get('tool_execution_start')[0]({ ...call, args: input });
      handlers.get('tool_execution_end')[0]({
        toolName: 'read',
        toolCallId: 'guidance',
        result: { content: [{ type: 'text', text: '# Safe identity guidance' }] },
        isError: false,
      });
      handlers.get('tool_execution_start')[0]({ toolName: 'aws_sts_whoami', toolCallId: 'identity', args: {} });
      handlers.get('tool_execution_end')[0]({
        toolName: 'aws_sts_whoami',
        toolCallId: 'identity',
        result: { content: [{ type: 'text', text: 'synthetic identity' }] },
        isError: false,
      });
      const ctx = { ui: { custom: async () => {} } };
      await commands.get('marketplace-campaign-guidance-capture').handler('', ctx);
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'))).toEqual([
        {
          id: 'guidance-0-read',
          tool: 'read',
          guidancePath: 'guide.md',
          guidanceSha256: createHash('sha256')
            .update('# Safe identity guidance\n\nRead-only synthetic example.\n')
            .digest('hex'),
        },
      ]);
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'ready.json'), 'utf8')).evidenceTier).toBe(
        'installed-shipped-guidance-rendering',
      );
      await commands.get('marketplace-campaign-capture').handler('', ctx);
      expect(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))).toEqual([
        { id: 'tool-0-aws_sts_whoami', tool: 'aws_sts_whoami' },
      ]);
      await expect(commands.get('marketplace-campaign-guidance-capture').handler('', ctx)).rejects.toThrow(
        'Preserve prior',
      );
    },
    prepareGuidance,
  );
});

test('published runtime start before admission captures exact guidance once', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md'), sel: '', timeout: 20 };
      const call = { toolName: 'read', toolCallId: 'runtime-order', input };
      handlers.get('tool_execution_start')[0]({ ...call, args: input });
      expect(handlers.get('tool_call')[0](call)).toBeUndefined();
      handlers.get('tool_execution_end')[0]({
        toolName: 'read',
        toolCallId: call.toolCallId,
        result: { content: [{ type: 'text', text: '# Safe identity guidance' }] },
        isError: false,
      });
      await commands.get('marketplace-campaign-guidance-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'))).toHaveLength(1);
    },
    prepareGuidance,
  );
});

test('published read start materializes omitted optional fields as null', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md') };
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'nullable-read', input })).toBeUndefined();
      handlers.get('tool_execution_start')[0]({
        toolName: 'read',
        toolCallId: 'nullable-read',
        args: { ...input, sel: null, timeout: null },
      });
      handlers.get('tool_execution_end')[0]({
        toolName: 'read',
        toolCallId: 'nullable-read',
        result: { content: [{ type: 'text', text: '# Safe identity guidance' }] },
        isError: false,
      });
      await commands.get('marketplace-campaign-guidance-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'))).toHaveLength(1);
    },
    (plugin, path) => {
      prepareGuidance(plugin, path);
      const scenario = JSON.parse(readFileSync(path, 'utf8'));
      delete scenario.guidanceOptions;
      writeFileSync(path, JSON.stringify(scenario));
    },
  );
});

test('optional read normalization never accepts selectors, timeouts or extra fields', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md') };
      for (const [index, extra] of [
        { sel: '1:2', timeout: null },
        { sel: null, timeout: 20 },
        { sel: null, timeout: null, offset: 1 },
      ].entries()) {
        const toolCallId = `invalid-optional-${index}`;
        expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId, input })).toBeUndefined();
        handlers.get('tool_execution_start')[0]({ toolName: 'read', toolCallId, args: { ...input, ...extra } });
        handlers.get('tool_execution_end')[0]({
          toolName: 'read',
          toolCallId,
          result: { content: [{ type: 'text', text: 'synthetic' }] },
          isError: false,
        });
      }
      await expect(commands.get('marketplace-campaign-guidance-capture').handler('', {})).rejects.toThrow('No actual');
    },
    (plugin, path) => {
      prepareGuidance(plugin, path);
      const scenario = JSON.parse(readFileSync(path, 'utf8'));
      delete scenario.guidanceOptions;
      writeFileSync(path, JSON.stringify(scenario));
    },
  );
});

test('start-first guidance still rejects mismatch, cancellation, duplicates and unadmitted results', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md'), sel: '', timeout: 20 };
      const start = handlers.get('tool_execution_start')[0];
      const call = handlers.get('tool_call')[0];
      const end = handlers.get('tool_execution_end')[0];
      const result = { content: [{ type: 'text', text: 'synthetic' }] };
      start({ toolName: 'read', toolCallId: 'unadmitted-first', args: input });
      end({ toolName: 'read', toolCallId: 'unadmitted-first', result, isError: false });
      start({ toolName: 'read', toolCallId: 'mismatch-first', args: { ...input, timeout: 21 } });
      expect(call({ toolName: 'read', toolCallId: 'mismatch-first', input })).toBeUndefined();
      end({ toolName: 'read', toolCallId: 'mismatch-first', result, isError: false });
      start({ toolName: 'read', toolCallId: 'cancelled-first', args: input });
      expect(call({ toolName: 'read', toolCallId: 'cancelled-first', input })).toBeUndefined();
      handlers.get('agent_end')[0]({}, { hasUI: true });
      end({ toolName: 'read', toolCallId: 'cancelled-first', result, isError: false });
      await expect(commands.get('marketplace-campaign-guidance-capture').handler('', {})).rejects.toThrow('No actual');
      start({ toolName: 'read', toolCallId: 'one-use-first', args: input });
      expect(call({ toolName: 'read', toolCallId: 'one-use-first', input })).toBeUndefined();
      end({ toolName: 'read', toolCallId: 'one-use-first', result, isError: false });
      start({ toolName: 'read', toolCallId: 'one-use-first', args: input });
      expect(call({ toolName: 'read', toolCallId: 'one-use-first', input })).toMatchObject({ block: true });
      end({ toolName: 'read', toolCallId: 'one-use-first', result, isError: false });
      await commands.get('marketplace-campaign-guidance-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'))).toHaveLength(1);
    },
    prepareGuidance,
  );
});

test('unadmitted, mismatched and repeated late guidance dispatch cannot become evidence', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(root, '..', 'plugin', 'guide.md'), sel: '', timeout: 20 };
      const start = handlers.get('tool_execution_start')[0];
      const end = handlers.get('tool_execution_end')[0];
      const result = { content: [{ type: 'text', text: 'synthetic' }] };
      start({ toolName: 'read', toolCallId: 'unadmitted', args: input });
      end({ toolName: 'read', toolCallId: 'unadmitted', result, isError: false });
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'mismatch', input })).toBeUndefined();
      start({ toolName: 'read', toolCallId: 'mismatch', args: { ...input, timeout: 21 } });
      end({ toolName: 'read', toolCallId: 'mismatch', result, isError: false });
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'cancelled', input })).toBeUndefined();
      handlers.get('agent_end')[0]({}, { hasUI: true });
      start({ toolName: 'read', toolCallId: 'cancelled', args: input });
      end({ toolName: 'read', toolCallId: 'cancelled', result, isError: false });
      await expect(commands.get('marketplace-campaign-guidance-capture').handler('', {})).rejects.toThrow('No actual');
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'approved', input })).toBeUndefined();
      start({ toolName: 'read', toolCallId: 'approved', args: input });
      end({ toolName: 'read', toolCallId: 'approved', result, isError: true });
      start({ toolName: 'read', toolCallId: 'approved', args: input });
      end({ toolName: 'read', toolCallId: 'approved', result, isError: false });
      await commands.get('marketplace-campaign-guidance-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'))).toHaveLength(1);
    },
    prepareGuidance,
  );
});
const shellArgs = {
  command: shellCommand,
  env: { QUERY: 'synthetic' },
  timeout: 20,
};
function prepareShell(plugin: string, path: string) {
  writeFileSync(join(plugin, 'commands.md'), `## inspect\n\n\`\`\`bash\n${shellCommand}\`\`\`\n`);
  const scenario = JSON.parse(readFileSync(path, 'utf8'));
  scenario.shellCalls = [
    {
      path: 'commands.md',
      section: 'inspect',
      sha256: createHash('sha256').update(shellCommand).digest('hex'),
      args: shellArgs,
    },
  ];
  writeFileSync(path, JSON.stringify(scenario));
}

test('reviewed built-in Bash is activated, guarded and journals actual full results', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      await handlers.get('session_start')[0]({}, { hasUI: true });
      expect(
        await handlers.get('tool_call')[0]({
          toolName: 'bash',
          toolCallId: 'shell',
          input: shellArgs,
        }),
      ).toBeUndefined();
      expect(
        await handlers.get('tool_call')[0]({
          toolName: 'task',
          input: shellArgs,
        }),
      ).toMatchObject({ block: true });
      handlers.get('tool_execution_start')[0]({
        toolName: 'bash',
        toolCallId: 'shell',
        args: shellArgs,
      });
      const result = {
        content: [{ type: 'text', text: 'synthetic complete result' }],
        details: { exitCode: 0 },
      };
      handlers.get('tool_execution_end')[0]({
        toolName: 'bash',
        toolCallId: 'shell',
        result,
        isError: false,
      });
      const events = readFileSync(join(root, 'events.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(events.find((e) => e.event === 'ready').activeTools).toContain('bash');
      expect(events.find((e) => e.event === 'execution_result').result).toEqual(result);
      await commands.get('marketplace-campaign-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))).toEqual([{ id: 'tool-0-bash', tool: 'bash' }]);
    },
    prepareShell,
  );
});

test('published runtime start before admission captures a reviewed shell once', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const start = handlers.get('tool_execution_start')[0];
      const end = handlers.get('tool_execution_end')[0];
      const call = { toolName: 'bash', toolCallId: 'runtime-shell', input: shellArgs };
      start({ ...call, args: shellArgs });
      expect(handlers.get('tool_call')[0](call)).toBeUndefined();
      const result = { content: [{ type: 'text', text: 'synthetic' }] };
      end({ ...call, result, isError: false });
      start({ ...call, args: shellArgs });
      end({ ...call, result, isError: false });
      start({ ...call, toolCallId: 'unadmitted-shell', args: shellArgs });
      end({ ...call, toolCallId: 'unadmitted-shell', result, isError: false });
      await commands.get('marketplace-campaign-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))).toHaveLength(1);
    },
    prepareShell,
  );
});

test('shell admission is consumed once even on failure; blocked and late results never become captures', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const call = handlers.get('tool_call')[0];
      const start = handlers.get('tool_execution_start')[0];
      const end = handlers.get('tool_execution_end')[0];
      const denied = { toolName: 'bash', toolCallId: 'unreviewed', input: { ...shellArgs, timeout: 21 } };
      expect(call(denied)).toMatchObject({ block: true });
      const approved = { toolName: 'bash', toolCallId: 'first', input: shellArgs };
      expect(call(approved)).toBeUndefined();
      expect(call({ ...approved, toolCallId: 'duplicate' })).toMatchObject({ block: true });
      const result = { content: [{ type: 'text', text: 'failed collector' }] };
      start({ toolName: 'bash', toolCallId: 'first', args: shellArgs });
      end({ toolName: 'bash', toolCallId: 'first', result, isError: true });
      expect(call({ ...approved, toolCallId: 'retry' })).toMatchObject({ block: true });
      for (const toolCallId of ['unreviewed', 'duplicate', 'retry', 'never-admitted', 'first']) {
        start({ toolName: 'bash', toolCallId, args: shellArgs });
        end({ toolName: 'bash', toolCallId, result, isError: true });
      }
      await commands.get('marketplace-campaign-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))).toEqual([{ id: 'tool-0-bash', tool: 'bash' }]);
    },
    prepareShell,
  );
  // A fresh observer, with its own private root, may admit the reviewed collector again.
  await harness(
    'service',
    async ({ handlers }) => {
      expect(handlers.get('tool_call')[0]({ toolName: 'bash', toolCallId: 'fresh', input: shellArgs })).toBeUndefined();
    },
    prepareShell,
  );
});

test('fixture mode denies even reviewed built-in Bash and startup rejects changed shipped source', async () => {
  await harness(
    'fixture',
    async ({ handlers }) => {
      expect(
        await handlers.get('tool_call')[0]({
          toolName: 'bash',
          input: shellArgs,
        }),
      ).toMatchObject({ block: true });
    },
    prepareShell,
  );
  await expect(
    harness(
      'service',
      async () => {},
      (plugin, scenario) => {
        prepareShell(plugin, scenario);
        writeFileSync(join(plugin, 'commands.md'), '## inspect\n\n```bash\nfalse\n```\n');
      },
    ),
  ).rejects.toThrow('changed');
});

test('fixture observer never executes an admitted tool or plugin command and suppresses lifecycle', async () => {
  await harness('fixture', async ({ handlers, tools, commands, executed }) => {
    expect(handlers.has('before_agent_start')).toBe(false);
    expect(() => tools.get('aws_sts_whoami').execute('call', {})).toThrow('cannot execute tools');
    await expect(commands.get('identity').handler('reviewed', {})).rejects.toThrow('reviewed scenario commands');
    expect(
      await handlers.get('tool_call')[0]({
        toolName: 'aws_sts_whoami',
        input: {},
      }),
    ).toMatchObject({
      block: true,
    });
    expect(executed()).toBe(0);
  });
});

test('service observer preserves normal results and records commands, hidden messages and lifecycle UI', async () => {
  await harness('service', async ({ handlers, tools, commands, executed, root }) => {
    const ctx = {
      hasUI: true,
      ui: { notify: () => {}, setStatus: () => {} },
    };
    expect(await tools.get('aws_sts_whoami').execute('call', {})).toBe('executed');
    expect(executed()).toBe(1);
    expect(() => tools.get('aws_sts_whoami').execute('call', { profile: 'unexpected' })).toThrow('exact arguments');
    await expect(commands.get('identity').handler('unreviewed', ctx)).rejects.toThrow('reviewed scenario commands');
    expect(await commands.get('identity').handler('reviewed', ctx)).toBe('exact-result');
    expect(await handlers.get('before_agent_start')[0]({}, ctx)).toMatchObject({
      message: { display: false, content: 'synthetic' },
    });
    const events = readFileSync(join(root, 'events.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(events.some((e) => e.event === 'plugin_ui_dispatch' && e.method === 'notify')).toBe(true);
    expect(events.some((e) => e.event === 'plugin_command_end' && e.result === 'exact-result')).toBe(true);
    expect(events.some((e) => e.event === 'plugin_message_dispatch' && e.args[0].display === false)).toBe(true);
    expect(events.some((e) => e.event === 'plugin_dispatch' && e.message.display === false)).toBe(true);
  });
});

const frameControl = {
  id: 'frame',
  case: 'identity',
  width: 40,
  expanded: false,
  theme: 'xcsh-dark',
  preset: 'ascii',
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 100));

test('capture cancellation is idempotent and discards late appearance frames', async () => {
  await harness('fixture', async (state) => {
    let release!: () => void;
    state.gate(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const capture = await state.capture();
    writeFileSync(join(state.root, 'control.json'), JSON.stringify(frameControl));
    await tick();
    capture.component.handleInput('\u001b');
    capture.component.handleInput('\u001b');
    release();
    await tick();
    expect(capture.closed()).toBe(1);
    expect(existsSync(join(state.root, 'frames/frame.json'))).toBe(false);
    expect(existsSync(join(state.root, 'ack.json'))).toBe(false);
  });
});

test('shutdown closes capture once and discards a late appearance update', async () => {
  await harness('fixture', async (state) => {
    let release!: () => void;
    state.gate(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const capture = await state.capture();
    writeFileSync(join(state.root, 'control.json'), JSON.stringify(frameControl));
    await tick();
    for (const handler of state.handlers.get('session_shutdown')) handler({}, { hasUI: true });
    release();
    await tick();
    expect(capture.closed()).toBe(1);
    expect(existsSync(join(state.root, 'frames/frame.json'))).toBe(false);
    expect(existsSync(join(state.root, 'ack.json'))).toBe(false);
    await expect(state.commands.get('marketplace-campaign-guidance-capture').handler('', {})).rejects.toThrow('closed');
  });
});

test('capture rejects invalid scroll offsets instead of accepting misleading viewports', async () => {
  for (const scroll of [-1, 0.5, '1']) {
    await harness('fixture', async (state) => {
      const capture = await state.capture();
      writeFileSync(join(state.root, 'control.json'), JSON.stringify({ ...frameControl, scroll }));
      await tick();
      expect(capture.closed()).toBe(1);
      expect(existsSync(join(state.root, 'error.json'))).toBe(true);
      expect(existsSync(join(state.root, 'frames/frame.json'))).toBe(false);
    });
  }
});

test('normal finish closes capture and ignores subsequent frame controls', async () => {
  await harness('fixture', async (state) => {
    const capture = await state.capture();
    writeFileSync(join(state.root, 'control.json'), JSON.stringify({ action: 'finish' }));
    await tick();
    expect(capture.closed()).toBe(1);
    writeFileSync(join(state.root, 'control.json'), JSON.stringify(frameControl));
    await tick();
    expect(existsSync(join(state.root, 'frames/frame.json'))).toBe(false);
    expect(readFileSync(join(state.root, 'events.jsonl'), 'utf8')).toContain('capture_closed');
  });
});

test('exact guidance ranges retain their selector and reject contents changed during execution', async () => {
  for (const variant of ['accepted', 'changed', 'mismatched']) {
    await harness(
      'guidance',
      async ({ handlers, commands, root }) => {
        const path = join(root, '..', 'plugin', 'guide.md');
        const input = { path, sel: 'L301-L420', timeout: 120 };
        const call = { toolName: 'read', toolCallId: 'range', input };
        expect(handlers.get('tool_call')[0](call)).toBeUndefined();
        handlers.get('tool_execution_start')[0]({
          ...call,
          args: { ...input, ...(variant === 'mismatched' ? { sel: 'L1-L300' } : {}) },
        });
        if (variant === 'changed') writeFileSync(path, 'changed');
        handlers.get('tool_execution_end')[0]({
          toolName: 'read',
          toolCallId: 'range',
          result: { content: [{ type: 'text', text: 'selected evidence' }] },
          isError: false,
        });
        const ctx = { ui: { custom: async () => {} } };
        if (variant !== 'accepted')
          await expect(commands.get('marketplace-campaign-guidance-capture').handler('', ctx)).rejects.toThrow(
            'No actual',
          );
        else {
          await commands.get('marketplace-campaign-guidance-capture').handler('', ctx);
          const cases = JSON.parse(readFileSync(join(root, 'guidance', 'cases.json'), 'utf8'));
          expect(cases[0].guidanceSelector).toBe('L301-L420');
          expect(cases[0].guidancePath).toBe('guide.md');
        }
      },
      (plugin, scenarioPath) => {
        const source = Array.from({ length: 420 }, (_, i) => `line ${i + 1}`).join('\n');
        writeFileSync(join(plugin, 'guide.md'), source);
        const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'));
        scenario.guidance = ['guide.md'];
        scenario.guidanceRanges = [
          {
            path: 'guide.md',
            sha256: createHash('sha256').update(source).digest('hex'),
            args: { sel: 'L301-L420', timeout: 120 },
          },
        ];
        writeFileSync(scenarioPath, JSON.stringify(scenario));
      },
    );
  }
});

function prepareFixtureRead(plugin: string, path: string) {
  const root = realpathSync(join(plugin, '..'));
  const file = join(root, 'review.mdx');
  writeFileSync(file, 'synthetic review\n');
  const scenario = JSON.parse(readFileSync(path, 'utf8'));
  scenario.calls = [];
  scenario.fixtureReads = [
    {
      root,
      path: file,
      sha256: createHash('sha256').update('synthetic review\n').digest('hex'),
      args: { path: file, sel: '', timeout: 120 },
    },
  ];
  writeFileSync(path, JSON.stringify(scenario));
}

test('reviewed fixture reads capture actual workflow evidence separately from shipped guidance', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(realpathSync(join(root, '..')), 'review.mdx'), sel: '', timeout: 120 };
      const start = { toolName: 'read', toolCallId: 'fixture', args: input };
      handlers.get('tool_execution_start')[0](start);
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'fixture', input })).toBeUndefined();
      const end = {
        toolName: 'read',
        toolCallId: 'fixture',
        result: { content: [{ type: 'text', text: 'synthetic review' }] },
        isError: false,
      };
      handlers.get('tool_execution_end')[0](end);
      handlers.get('tool_execution_end')[0](end);
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'repeat', input })).toMatchObject({
        block: true,
      });
      await expect(commands.get('marketplace-campaign-guidance-capture').handler('', {})).rejects.toThrow('No actual');
      await commands.get('marketplace-campaign-capture').handler('', { ui: { custom: async () => {} } });
      expect(JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'))).toEqual([
        {
          id: 'tool-0-read',
          tool: 'read',
          fixturePath: input.path,
          fixtureSha256: createHash('sha256').update('synthetic review\n').digest('hex'),
        },
      ]);
    },
    prepareFixtureRead,
  );
});

test('fixture evidence rejects changed files, mismatched arguments and unadmitted late results', async () => {
  await harness(
    'service',
    async ({ handlers, commands, root }) => {
      const input = { path: join(realpathSync(join(root, '..')), 'review.mdx'), sel: '', timeout: 120 };
      const call = { toolName: 'read', toolCallId: 'changed', input };
      expect(handlers.get('tool_call')[0](call)).toBeUndefined();
      handlers.get('tool_execution_start')[0]({ ...call, args: input });
      writeFileSync(input.path, 'changed');
      handlers.get('tool_execution_end')[0]({
        toolName: 'read',
        toolCallId: 'changed',
        result: { content: [{ type: 'text', text: 'changed' }] },
        isError: false,
      });
      handlers.get('tool_execution_start')[0]({ toolName: 'read', toolCallId: 'unadmitted', args: input });
      handlers.get('tool_execution_end')[0]({
        toolName: 'read',
        toolCallId: 'unadmitted',
        result: { content: [] },
        isError: false,
      });
      await expect(commands.get('marketplace-campaign-capture').handler('', {})).rejects.toThrow('No actual');
    },
    prepareFixtureRead,
  );
});

const attachedSource = '23d74a3b49bec23db62104a910a1b763ed1faa5f';
const attachedGuidance = '# Safe identity guidance\n\nRead-only synthetic example.\n';

function prepareAttached(plugin: string, path: string) {
  prepareGuidance(plugin, path);
  const scenario = JSON.parse(readFileSync(path, 'utf8'));
  delete scenario.commands;
  scenario.calls.push({ tool: 'aws_sts_whoami', args: { profile: '' } });
  scenario.guidanceOptions.push({});
  scenario.sequence = [
    {
      kind: 'guidance',
      path: 'guide.md',
      sha256: createHash('sha256').update(attachedGuidance).digest('hex'),
    },
    { kind: 'tool', tool: 'aws_sts_whoami' },
  ];
  writeFileSync(path, JSON.stringify(scenario));
  process.env.MARKETPLACE_CAMPAIGN_SOURCE = attachedSource;
}

function attachedEvents(root: string) {
  return readFileSync(join(root, 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

test('attached service verifies the installed tool names, arms once and never registers the plugin itself', async () => {
  await harness(
    'attached-service',
    async ({ handlers, commands, tools, root, activeTools, executed }) => {
      const arm = commands.get('marketplace-campaign-arm').handler;
      expect(tools.size).toBe(0);
      expect(commands.has('identity')).toBe(false);
      expect(handlers.has('before_agent_start')).toBe(false);
      expect(commands.has('marketplace-campaign-capture')).toBe(false);
      const display = { toolName: 'aws_sts_whoami', toolCallId: 'display', input: {} };
      const call = handlers.get('tool_call')[0];
      expect(call(display).block).toBe(true);
      await handlers.get('session_start')[0]({}, { hasUI: true });
      expect(activeTools()).toEqual([]);
      await expect(arm('other-plugin')).rejects.toThrow('selected plugin');
      expect(call(display).block).toBe(true);
      await arm('aws');
      expect(activeTools()).toEqual(['aws_sts_whoami', 'read']);
      expect(call(display).block).toBe(true);
      await expect(arm('aws')).rejects.toThrow('fresh session');
      const ready = attachedEvents(root).find((event) => event.event === 'ready');
      expect(ready).toMatchObject({
        evidenceTier: 'installed-native-service-transcript',
        readiness: 'operator-attested-in-session',
        source: attachedSource,
        runtimeVersion: '23.9.3',
        pluginVersion: '2.3.0',
        pluginId: 'aws@synthetic',
        pluginPath: join(root, '..', 'plugin'),
        entrypoints: [join(root, '..', 'plugin', 'entry.ts')],
      });
      expect(executed()).toBe(0);
    },
    prepareAttached,
  );
});

test('attached service cannot arm absent or unexpectedly active tools', async () => {
  await harness(
    'attached-service',
    async ({ handlers, commands, activeTools }) => {
      await expect(handlers.get('session_start')[0]({}, { hasUI: true })).rejects.toThrow('selected installed tools');
      expect(activeTools()).toEqual([]);
      await expect(commands.get('marketplace-campaign-arm').handler('aws')).rejects.toThrow('fresh session');
    },
    prepareAttached,
    { registered: ['read'], active: (names) => names },
  );
  await harness(
    'attached-service',
    async ({ handlers, commands, root }) => {
      await handlers.get('session_start')[0]({}, { hasUI: true });
      await expect(commands.get('marketplace-campaign-arm').handler('aws')).rejects.toThrow('active tools differ');
      handlers.get('agent_start')[0]();
      expect(handlers.get('tool_call')[0]({ toolName: 'read', toolCallId: 'unarmed', input: {} }).block).toBe(true);
      expect(attachedEvents(root).some((event) => event.event === 'ready')).toBe(false);
    },
    prepareAttached,
    { registered: ['read', 'aws_sts_whoami'], active: (names) => [...names, 'unexpected'] },
  );
});

test.each([{}, { profile: '' }])(
  'attached service admits exact reviewed arguments after one byte-exact guidance read %j',
  async (displayArgs) => {
    await harness(
      'attached-service',
      async ({ handlers, commands, root }) => {
        await handlers.get('session_start')[0]({}, { hasUI: true });
        await commands.get('marketplace-campaign-arm').handler('aws');
        handlers.get('agent_start')[0]();
        const call = handlers.get('tool_call')[0];
        const start = handlers.get('tool_execution_start')[0];
        const end = handlers.get('tool_execution_end')[0];
        const guidanceInput = { path: join(root, '..', 'plugin', 'guide.md') };
        const guidance = { toolName: 'read', toolCallId: 'guidance', input: guidanceInput };
        const display = { toolName: 'aws_sts_whoami', toolCallId: 'display', input: displayArgs };
        expect(call({ ...display, toolCallId: 'before-guidance' }).block).toBe(true);
        expect(call({ ...guidance, toolCallId: 'partial', input: { ...guidanceInput, sel: 'L1-L1' } }).block).toBe(
          true,
        );
        expect(
          call({ ...guidance, toolCallId: 'wrong-path', input: { path: join(root, '..', 'scenario.json') } }).block,
        ).toBe(true);
        start({ ...guidance, args: { ...guidanceInput, sel: null, timeout: null } });
        expect(call(guidance)).toBeUndefined();
        expect(call({ ...guidance, toolCallId: 'repeat' }).block).toBe(true);
        expect(call({ ...display, toolCallId: 'before-guidance-end' }).block).toBe(true);
        end({ ...guidance, result: { content: [{ type: 'text', text: attachedGuidance }] }, isError: false });
        const rejected = [{ extra: true }, { profile: 'wrong-org' }, { profile: null }, { profile: '', extra: 1 }];
        for (const [index, input] of rejected.entries())
          expect(call({ ...display, toolCallId: `wrong-scope-${index}`, input }).block).toBe(true);
        expect(call({ ...display, toolCallId: 'before-guidance' }).block).toBe(true);
        expect(call(display)).toBeUndefined();
        start({ ...display, args: displayArgs });
        const result = { content: [{ type: 'text', text: 'synthetic default scope' }] };
        end({ ...display, toolCallId: 'unadmitted', result, isError: false });
        end({ ...display, result, isError: false });
        end({ ...display, result, isError: false });
        expect(call({ ...display, toolCallId: 'repeat-display', input: {} }).block).toBe(true);
        handlers.get('agent_end')[0]();
        handlers.get('agent_start')[0]();
        expect(call({ ...guidance, toolCallId: 'second-turn' }).block).toBe(true);
        const receipt = attachedEvents(root);
        expect(receipt.filter((event) => event.event === 'execution_result')).toMatchObject([
          { toolCallId: 'guidance', guidancePath: 'guide.md', isError: false },
          { toolCallId: 'display', args: displayArgs, isError: false, result },
        ]);
        expect(receipt.find((event) => event.event === 'agent_end')).toMatchObject({
          completedSteps: 2,
          expectedSteps: 2,
        });
        expect(
          receipt.filter((event) => event.event === 'tool_call' && event.blocked).every((event) => !('input' in event)),
        ).toBe(true);
      },
      prepareAttached,
    );
  },
);

test.each(['missing start', 'changed args', 'duplicate start', 'truncated read', 'failed read'] as const)(
  'attached service denies later tools after %s',
  async (failure) => {
    await harness(
      'attached-service',
      async ({ handlers, commands, root }) => {
        await handlers.get('session_start')[0]({}, { hasUI: true });
        await commands.get('marketplace-campaign-arm').handler('aws');
        handlers.get('agent_start')[0]();
        const call = handlers.get('tool_call')[0];
        const start = handlers.get('tool_execution_start')[0];
        const end = handlers.get('tool_execution_end')[0];
        const input = { path: join(root, '..', 'plugin', 'guide.md') };
        const guidance = { toolName: 'read', toolCallId: 'guidance', input };
        expect(call(guidance)).toBeUndefined();
        if (failure !== 'missing start')
          start({ ...guidance, args: failure === 'changed args' ? { ...input, sel: 'L1-L1' } : input });
        if (failure === 'duplicate start') start({ ...guidance, args: input });
        const text = failure === 'truncated read' ? attachedGuidance.slice(0, -2) : attachedGuidance;
        const failed = failure === 'failed read';
        end({ ...guidance, result: { content: [{ type: 'text', text }] }, isError: failed });
        expect(call({ toolName: 'aws_sts_whoami', toolCallId: 'display', input: {} }).block).toBe(true);
        const receipt = attachedEvents(root);
        expect(receipt.filter((event) => event.event === 'execution_rejected')).toHaveLength(failed ? 0 : 1);
        expect(receipt.filter((event) => event.event === 'execution_result')).toHaveLength(failed ? 1 : 0);
        if (failed) expect(receipt.find((event) => event.event === 'execution_result').isError).toBe(true);
      },
      prepareAttached,
    );
  },
);

test.each(['agent start', 'execution result'] as const)(
  'attached service keeps admission closed when writing the %s fails',
  async (failure) => {
    await harness(
      'attached-service',
      async ({ handlers, commands, root }) => {
        await handlers.get('session_start')[0]({}, { hasUI: true });
        await commands.get('marketplace-campaign-arm').handler('aws');
        const begin = handlers.get('agent_start')[0];
        const call = handlers.get('tool_call')[0];
        const input = { path: join(root, '..', 'plugin', 'guide.md') };
        const guidance = { toolName: 'read', toolCallId: 'guidance', input };
        if (failure === 'execution result') {
          begin();
          expect(call(guidance)).toBeUndefined();
          handlers.get('tool_execution_start')[0]({ ...guidance, args: input });
        }

        const journal = join(root, 'events.jsonl');
        const saved = join(root, 'events.saved');
        renameSync(journal, saved);
        mkdirSync(journal);
        try {
          const end = () =>
            handlers.get('tool_execution_end')[0]({
              ...guidance,
              result: { content: [{ type: 'text', text: attachedGuidance }] },
              isError: false,
            });
          expect(failure === 'agent start' ? begin : end).toThrow('EISDIR');
        } finally {
          rmdirSync(journal);
          renameSync(saved, journal);
        }

        expect(call({ ...guidance, toolCallId: 'fresh-repeat' })).toMatchObject({ block: true });
        expect(call({ toolName: 'aws_sts_whoami', toolCallId: 'next-step', input: {} })).toMatchObject({
          block: true,
        });
        handlers.get('agent_end')[0]();
        const events = attachedEvents(root);
        expect(events.filter((event) => event.event === 'execution_result')).toHaveLength(0);
        expect(events.find((event) => event.event === 'agent_end')).toMatchObject({
          completedSteps: 0,
          expectedSteps: 2,
        });
      },
      prepareAttached,
    );
  },
);

test.each(['session_switch', 'session_branch', 'session_start'] as const)(
  'attached service closes admission and discards pending evidence on %s',
  async (replacement) => {
    await harness(
      'attached-service',
      async ({ handlers, commands, root }) => {
        await handlers.get('session_start')[0]({}, { hasUI: true });
        const arm = commands.get('marketplace-campaign-arm').handler;
        await arm('aws');
        handlers.get('agent_start')[0]();
        const call = handlers.get('tool_call')[0];
        const input = { path: join(root, '..', 'plugin', 'guide.md') };
        const guidance = { toolName: 'read', toolCallId: 'guidance-before-replacement', input };
        expect(call(guidance)).toBeUndefined();
        handlers.get('tool_execution_start')[0]({ ...guidance, args: input });

        await handlers.get(replacement)[0]({}, { hasUI: true });
        handlers.get('tool_execution_end')[0]({
          ...guidance,
          result: { content: [{ type: 'text', text: attachedGuidance }] },
          isError: false,
        });
        await expect(arm('aws')).rejects.toThrow('fresh session');
        expect(call({ ...guidance, toolCallId: 'fresh-read-after-replacement' })).toMatchObject({ block: true });
        expect(call({ toolName: 'aws_sts_whoami', toolCallId: 'display-after-replacement', input: {} })).toMatchObject({
          block: true,
        });

        const events = attachedEvents(root);
        const invalidationEvent = replacement === 'session_start' ? 'session_start_repeated' : replacement;
        expect(events.filter((event) => event.event === invalidationEvent)).toMatchObject([{ completedSteps: 0 }]);
        expect(events.filter((event) => event.event === 'observer_loaded')).toHaveLength(1);
        expect(events.filter((event) => event.event === 'ready')).toHaveLength(1);
        expect(events.filter((event) => event.event === 'execution_result')).toHaveLength(0);
      },
      prepareAttached,
    );
  },
);

test('a second session start during observer initialization cannot leave either session armed', async () => {
  await harness(
    'attached-service',
    async ({ handlers, commands, root }) => {
      const start = handlers.get('session_start')[0];
      await Promise.all([start({}, { hasUI: true }), start({}, { hasUI: true })]);
      await expect(commands.get('marketplace-campaign-arm').handler('aws')).rejects.toThrow('fresh session');
      const events = attachedEvents(root);
      expect(events.map((event) => event.event)).toEqual(['session_start_repeated']);
    },
    prepareAttached,
  );
});

test('invalid attached configuration retains the deny guard when startup rejects the scenario', async () => {
  for (const change of ['duplicate step', 'unverified source', 'command rule', 'foreign tool'] as const) {
    await harness(
      'attached-service',
      async ({ handlers, commands, tools, activeTools }) => {
        expect(tools.size).toBe(0);
        expect(commands.has('marketplace-campaign-arm')).toBe(false);
        await expect(handlers.get('session_start')[0]({}, { hasUI: true })).rejects.toThrow(
          /appear once|exact source|full shipped guidance|cataloged for the selected plugin/,
        );
        expect(activeTools()).toEqual([]);
        expect(
          handlers.get('tool_call')[0]({ toolName: 'aws_sts_whoami', toolCallId: 'not-reviewed', input: {} }),
        ).toMatchObject({ block: true });
      },
      (plugin, path) => {
        prepareAttached(plugin, path);
        const scenario = JSON.parse(readFileSync(path, 'utf8'));
        if (change === 'duplicate step') scenario.sequence.push(scenario.sequence[1]);
        if (change === 'unverified source') delete process.env.MARKETPLACE_CAMPAIGN_SOURCE;
        if (change === 'command rule') scenario.commands = [{ name: 'identity', args: 'reviewed' }];
        if (change === 'foreign tool') {
          scenario.calls = [{ tool: 'sf_org_display', args: {} }];
          scenario.sequence[1].tool = 'sf_org_display';
        }
        writeFileSync(path, JSON.stringify(scenario));
      },
    );
  }
});
