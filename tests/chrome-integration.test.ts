import { expect, mock, spyOn, test } from 'bun:test';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  IntegrationDefinition,
  ToolDefinition,
} from '@f5-sales-demo/xcsh';
import { parseDiagnostics } from '../plugins/chrome/src/diagnostics';
import chromePlugin from '../plugins/chrome/src/index';

type RunConsole = NonNullable<ExtensionContext['chromeConsole']>;

function register(verify = mock(async () => {}), missing: string[] = []) {
  let integration: IntegrationDefinition<unknown> | undefined;
  let tool: ToolDefinition | undefined;
  let diagnostics: ToolDefinition | undefined;
  let diagnosticsCommand: Parameters<ExtensionAPI['registerCommand']>[1] | undefined;
  chromePlugin({
    chromeConsoleHost: { requirements: () => missing, verify },
    chromeDiagnosticsAvailable: true,
    integrations: {
      register: (value: IntegrationDefinition<unknown>) => {
        integration = value;
      },
    },
    registerCommand(name: string, value: Parameters<ExtensionAPI['registerCommand']>[1]) {
      if (name === 'chrome-diagnostics') diagnosticsCommand = value;
    },
    registerTool(value: ToolDefinition) {
      if (value.name === 'chrome_console') tool = value;
      if (value.name === 'xcsh_chrome') diagnostics = value;
    },
    typebox: {
      Type: new Proxy(
        {},
        {
          get:
            (_target, kind) =>
            (...args: unknown[]) => ({ kind, args }),
        },
      ),
    },
    presentation: {},
  } as unknown as ExtensionAPI);
  if (!integration || !tool || !diagnostics || !diagnosticsCommand)
    throw new Error('Chrome must register its integration and both tools');
  return { integration, tool, diagnostics, diagnosticsCommand, verify };
}

test('ChatGPT optional null values preserve the requested Audit Logs view', async () => {
  const { tool } = register();
  const chromeConsole = mock<RunConsole>(async () => ({ state: 'open', view: 'audit-logs', timeRange: 'Last 7 days' }));
  const ctx = { chromeConsole } as unknown as ExtensionContext;
  const evidence = await tool.execute(
    'audit',
    { action: 'open', view: 'audit-logs', range: '7d', link: null },
    undefined,
    undefined,
    ctx,
  );
  expect(chromeConsole).toHaveBeenCalledWith({ action: 'open', view: 'audit-logs', range: '7d' }, undefined);
  expect(evidence.details).toMatchObject({ state: 'open', view: 'audit-logs', timeRange: 'Last 7 days' });
  await expect(
    tool.execute('invalid', { action: 'follow', link: 'http://localhost' }, undefined, undefined, ctx),
  ).rejects.toThrow('link ID');
  expect(chromeConsole).toHaveBeenCalledTimes(1);
});

test.skipIf(process.platform !== 'linux')(
  'setup selects only missing unattended dependencies and always declares verification',
  async () => {
    const missing = ['Install Google Chrome.', 'Install xvfb and xauth.'];
    const { integration, verify } = register(undefined, missing);
    const which = spyOn(Bun, 'which').mockReturnValue(null);
    try {
      expect((await integration.probe()).state).toBe('setup_required');
      expect(verify).toHaveBeenCalledTimes(0);
      const plan = await integration.prepareSetup?.();
      expect(plan?.steps.map((step) => step.argv.at(-1))).toEqual(['display', 'chrome']);
      expect(plan?.steps.every((step) => step.stdin === undefined)).toBe(true);
      expect(plan?.verification[0]?.argv.at(-1)).toBe('verify');
      missing.length = 0;
      which.mockReturnValue('/fixture/executable');
      expect((await integration.prepareSetup?.())?.steps).toEqual([]);
      expect((await integration.probe()).state).toBe('ready');
      expect(verify).toHaveBeenCalledTimes(1);
    } finally {
      which.mockRestore();
    }
  },
);

test('diagnostics dispatch uses explicit capture IDs and nullable tool input', async () => {
  const { diagnostics } = register();
  const chromeDiagnostics = mock<NonNullable<ExtensionContext['chromeDiagnostics']>>(async () => ({
    state: 'complete',
  }));
  const ctx = { chromeDiagnostics } as unknown as ExtensionContext;
  expect(parseDiagnostics('inspect network 123 type=Script failed=true')).toEqual({
    action: 'inspect',
    area: 'network',
    id: '123',
    filter: { type: 'Script', failed: true },
  });
  expect(() => parseDiagnostics('capture export')).toThrow('/chrome diagnostics');
  await diagnostics.execute(
    'inspect',
    { action: 'inspect', area: 'network', id: '123', filter: null },
    undefined,
    undefined,
    ctx,
  );
  expect(chromeDiagnostics).toHaveBeenCalledWith(
    { action: 'inspect', area: 'network', id: '123', filter: undefined },
    undefined,
  );
  await expect(diagnostics.execute('invalid', { action: 'capture-export' }, undefined, undefined, ctx)).rejects.toThrow(
    'IDs',
  );
  expect(chromeDiagnostics).toHaveBeenCalledTimes(1);
});

test('the diagnostics slash handler dispatches local-only file import and screenshot review', async () => {
  const { diagnosticsCommand } = register();
  const importChromeDiagnosticsHar = mock(async () => ({ state: 'complete' }));
  const exportChromeDiagnosticsScreenshot = mock(async () => ({ state: 'cancelled' }));
  const notify = mock((_message: string, _level: string) => {});
  const ctx = {
    importChromeDiagnosticsHar,
    exportChromeDiagnosticsScreenshot,
    ui: { notify },
  } as unknown as ExtensionCommandContext;
  await diagnosticsCommand.handler('capture import https://app.example.test "/tmp/browser capture.har"', ctx);
  await diagnosticsCommand.handler('screenshot test-session', ctx);
  expect(importChromeDiagnosticsHar).toHaveBeenCalledWith('https://app.example.test', '/tmp/browser capture.har');
  expect(exportChromeDiagnosticsScreenshot).toHaveBeenCalledWith('test-session');
  expect(notify.mock.calls.map((call) => call[1])).toEqual(['info', 'info']);
});
