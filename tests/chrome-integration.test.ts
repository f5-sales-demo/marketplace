import { expect, mock, spyOn, test } from 'bun:test';
import type { ExtensionAPI, ExtensionContext, IntegrationDefinition, ToolDefinition } from '@f5-sales-demo/xcsh';
import chromePlugin from '../plugins/chrome/src/index';

type RunConsole = NonNullable<ExtensionContext['chromeConsole']>;

function register(verify = mock(async () => {}), missing: string[] = []) {
  let integration: IntegrationDefinition<unknown> | undefined;
  let tool: ToolDefinition | undefined;
  chromePlugin({
    chromeConsoleHost: { requirements: () => missing, verify },
    integrations: {
      register: (value: IntegrationDefinition<unknown>) => {
        integration = value;
      },
    },
    registerCommand() {},
    registerTool(value: ToolDefinition) {
      tool = value;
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
  if (!integration || !tool) throw new Error('Chrome Console must register an integration and tool');
  return { integration, tool, verify };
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
