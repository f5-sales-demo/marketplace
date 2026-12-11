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
  const commands: string[] = [];
  let integrationReads = 0;
  await factory({
    presentation,
    typebox,
    host: { findExecutable: () => process.execPath },
    software: { prepareSetup: async (_recipe: unknown, plan: unknown) => plan },
    personProfile: { get: async () => ({ facts: {} }) },
    integrations: {
      register: () => ({
        get: async () => {
          integrationReads++;
          return { state: 'setup_required' };
        },
      }),
    },
    exec: async (_path: string, args: string[]) => {
      commands.push(args[0]);
      return {
        stdout: JSON.stringify(
          args[0] === 'version'
            ? { cliVersion: 'synthetic' }
            : args[0] === 'plugins'
              ? [{ name: 'synthetic', version: '1' }]
              : fixture,
        ),
        stderr: '',
        code: 0,
      };
    },
    setLabel() {},
    registerTool: (tool: { name: string }) => tools.push(tool.name),
    on: (event: string, handler: (...args: unknown[]) => Promise<unknown>) => handlers.set(event, handler),
    logger: { debug() {} },
  } as never);
  expect(tools).toHaveLength(8);
  const retained = { role: 'user', content: 'ordinary request' };
  const event = {
    messages: [
      retained,
      { role: 'custom', customType: 'salesforce_command_guidance', content: 'superseded' },
      { role: 'custom', customType: 'salesforce_hint', content: 'previous pipeline' },
    ],
  };
  for (const prompt of [
    'Why is the sky blue?',
    'Run sf_query to count Opportunities',
    'Show sf_help for data query',
    'Generate my pipeline report',
  ]) {
    await handlers.get('before_agent_start')?.({ prompt });
    const result = (await handlers.get('context')?.(event)) as { messages: { customType?: string }[] };
    expect(result.messages[0]).toBe(retained);
    expect(result.messages.some((message) => message.customType === 'salesforce_hint')).toBe(false);
    expect(commands).toHaveLength(0);
    expect(integrationReads).toBe(0);
  }
  await handlers.get('before_agent_start')?.({
    prompt: 'Use sf_exec for a Salesforce data query SELECT Id FROM Account as JSON',
  });
  expect(commands).toHaveLength(0);
  await handlers.get('context')?.(event);
  await handlers.get('tool_result')?.({
    toolName: 'sf_exec',
    input: { args: ['data:query', '--query', 'private-query-text', '--target-org', 'private-org'] },
  });
  const first = (await handlers.get('context')?.(event)) as { messages: { content: string; customType?: string }[] };
  expect(first.messages[0]).toBe(retained);
  expect(first.messages.filter((m) => m.customType === 'salesforce_command_guidance')).toHaveLength(1);
  const guidance = first.messages.at(-1)?.content ?? '';
  expect(guidance).toContain('--query');
  expect(guidance).not.toContain('private-query-text');
  expect(guidance).not.toContain('private-org');
  expect(guidance).not.toContain('superseded');
  expect(Buffer.byteLength(guidance)).toBeLessThanOrEqual(16384);
  expect(commands).toEqual(['version', 'plugins', 'commands']);
  expect(integrationReads).toBe(0);
  await handlers.get('before_agent_start')?.({ prompt: 'Summarize this file' });
  const unrelated = (await handlers.get('context')?.(event)) as { messages: unknown[] };
  expect(unrelated.messages).toEqual([retained]);
  expect(commands).toHaveLength(3);
  await handlers.get('session_shutdown')?.();
});
