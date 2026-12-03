import { afterEach, expect, it } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import * as typebox from '@sinclair/typebox';
import {
  configurePersonProfile,
  configureSalesforceContext,
  configureSalesforceExecutor,
} from '../src/context/salesforce-context';
import factory from '../src/index';
import fixture from './fixtures/commands.json';

afterEach(() => {
  configurePersonProfile();
  configureSalesforceContext();
  configureSalesforceExecutor();
});
it('replaces progressive guidance, preserves other context and never reflects private tool arguments', async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const tools: string[] = [];
  await factory({
    presentation,
    typebox,
    host: { findExecutable: () => process.execPath },
    software: { prepareSetup: async (_recipe: unknown, plan: unknown) => plan },
    personProfile: { get: async () => ({ facts: {} }) },
    integrations: { register: () => ({ get: async () => ({ state: 'setup_required' }) }) },
    exec: async (_path: string, args: string[]) => ({
      stdout: JSON.stringify(
        args[0] === 'version'
          ? { cliVersion: 'synthetic' }
          : args[0] === 'plugins'
            ? [{ name: 'synthetic', version: '1' }]
            : fixture,
      ),
      stderr: '',
      code: 0,
    }),
    setLabel() {},
    registerTool: (tool: { name: string }) => tools.push(tool.name),
    on: (event: string, handler: (...args: unknown[]) => Promise<unknown>) => handlers.set(event, handler),
    logger: { debug() {} },
  } as never);
  expect(tools).toHaveLength(6);
  await handlers.get('before_agent_start')?.({
    prompt: 'Execute Salesforce data query SELECT Id FROM Account as JSON',
  });
  await handlers.get('tool_result')?.({
    toolName: 'sf_exec',
    input: { args: ['data:query', '--query', 'private-query-text', '--target-org', 'private-org'] },
  });
  const retained = { role: 'user', content: 'ordinary request' };
  const event = {
    messages: [retained, { role: 'custom', customType: 'salesforce_command_guidance', content: 'superseded' }],
  };
  const first = (await handlers.get('context')?.(event)) as { messages: { content: string; customType?: string }[] };
  expect(first.messages[0]).toBe(retained);
  expect(first.messages.filter((m) => m.customType === 'salesforce_command_guidance')).toHaveLength(1);
  const guidance = first.messages.at(-1)?.content ?? '';
  expect(guidance).toContain('--query');
  expect(guidance).not.toContain('private-query-text');
  expect(guidance).not.toContain('private-org');
  expect(guidance).not.toContain('superseded');
  expect(Buffer.byteLength(guidance)).toBeLessThanOrEqual(16384);
  await handlers.get('session_shutdown')?.();
});
