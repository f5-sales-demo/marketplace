import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const parameters = {
  typed: { query: 'SELECT COUNT(Id) total FROM Opportunity WHERE Id = null' },
  wide: { query: 'SELECT Name, Amount, CurrencyIsoCode, IsClosed, NextStep FROM Opportunity' },
};

export default async function register(api: any) {
  const directory = process.env.SF_AUDIT_DIR;
  const plugin = process.env.SF_AUDIT_PLUGIN;
  if (!directory || !plugin) throw new Error('Synthetic audit environment is missing.');
  const log = join(directory, 'events.jsonl');
  const record = (event: string, fields: Record<string, unknown> = {}) => {
    appendFileSync(log, JSON.stringify({ event, at: performance.now(), ...fields }) + '\n', { mode: 0o600 });
  };

  api.on('session_start', async () => {
    await api.setActiveTools(['sf_query', 'sf_exec']);
    record('ready', { width: process.stdout.columns, height: process.stdout.rows });
  });
  api.on('before_agent_start', () => record('start'));
  api.on('tool_execution_end', (event: any) => {
    const result = event.result;
    const data = result?.details?.queryResult ?? result?.content?.[0] ?? null;
    record('tool', {
      name: event.toolName,
      failed: event.isError === true,
      digest: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
    });
  });
  api.on('message_end', ({ message }: any) => {
    if (message.role === 'assistant' && message.stopReason === 'stop') record('answer');
  });
  api.on('agent_end', () => {
    const cli = readFileSync(join(directory, 'cli.log'), 'utf8').split('\n').filter(Boolean);
    record('end', { processes: cli.length });
  });
  await (await import(join(plugin, 'src/index.ts'))).default(api);

  api.registerProvider('salesforce-audit', {
    baseUrl: 'http://127.0.0.1/unused',
    apiKey: 'synthetic',
    api: 'salesforce-audit',
    models: [
      {
        id: 'offline',
        name: 'Salesforce synthetic audit',
        reasoning: false,
        input: ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128_000,
        maxTokens: 8192,
      },
    ],
    streamSimple(model: any, context: any) {
      record('model', { width: process.stdout.columns, height: process.stdout.rows });
      const user = context.messages.findLastIndex((message: any) => message.role === 'user');
      const prompt = JSON.stringify(context.messages[user]?.content);
      const afterTool = context.messages.slice(user + 1).some((message: any) => message.role === 'toolResult');
      const sequence = /\bAUDIT_(typed|wide|advanced)\b/.exec(prompt)?.[1];
      const tool = afterTool || !sequence ? undefined : sequence === 'advanced' ? 'sf_exec' : 'sf_query';
      const args =
        sequence === 'advanced'
          ? { args: ['data', 'query', '--query', parameters.typed.query, '--json'] }
          : sequence === 'wide'
            ? parameters.wide
            : parameters.typed;
      const message = {
        role: 'assistant',
        content: tool
          ? [{ type: 'toolCall', id: crypto.randomUUID(), name: tool, arguments: args }]
          : [{ type: 'text', text: 'Synthetic audit complete.', phase: 'final_answer' }],
        model: model.id,
        provider: model.provider,
        api: model.api,
        stopReason: tool ? 'toolUse' : 'stop',
        timestamp: Date.now(),
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      };
      return {
        async *[Symbol.asyncIterator]() {
          yield { type: 'start', partial: { ...message, content: [] } };
          yield { type: 'done', reason: message.stopReason, message };
        },
        result: () => Promise.resolve(message),
      };
    },
  });
}
