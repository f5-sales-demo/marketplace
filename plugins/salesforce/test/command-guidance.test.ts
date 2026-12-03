import { describe, expect, it } from 'bun:test';
import { buildCatalog, CommandCatalog, parseCommand } from '../src/sf/command-catalog';
import { commandGuidance } from '../src/sf/command-guidance';
import fixture from './fixtures/commands.json';

const catalog = () => buildCatalog(fixture);
describe('installed command validation', () => {
  it('consumes header values before enforcing the actual API method', () => {
    const c = catalog();
    expect(() => parseCommand(c, ['api:request:rest', '-H', '-XGET', '-XPOST', '/services/data'])).toThrow(
      'bodyless GET',
    );
    expect(parseCommand(c, ['api:request:rest', '-H', '-XPOST', '/services/data']).values.header).toEqual([
      '-XPOST',
      '/services/data',
    ]);
  });
  it('validates query alternatives and canonical target aliases', () => {
    const c = catalog();
    expect(() => parseCommand(c, ['data:query'])).toThrow('query');
    expect(() => parseCommand(c, ['data:query', '-q', 'SELECT Id FROM Account', '-f', 'q.soql'])).toThrow(
      'exactly one',
    );
    const p = parseCommand(c, ['data:query', '-tq', 'SELECT Id FROM Account', '-u', 'example']);
    expect(p.values.query).toEqual(['SELECT Id FROM Account']);
    expect(p.values['target-org']).toEqual(['example']);
  });
  it('rejects unknown flags, opaque imports and conflicting values', () => {
    expect(() => parseCommand(catalog(), ['org:list', '--what'])).toThrow('Unknown flag');
    expect(() => parseCommand(catalog(), ['org:list', '--flags-dir', 'x'])).toThrow('flags-dir');
    expect(() => parseCommand(catalog(), ['data:query', '-q', 'q', '--result-format', 'xml'])).toThrow('value');
  });
  it('supplies bounded query guidance without org defaults', () => {
    const c = catalog();
    const guide = commandGuidance(c, 'Run a Salesforce SOQL data query SELECT Id FROM Account');
    expect(guide).toContain('data query');
    expect(guide).toContain('--query');
    expect(guide).not.toContain('private-default');
    expect(Buffer.byteLength(guide)).toBeLessThanOrEqual(16384);
  });
});

describe('catalog lifecycle and coverage', () => {
  it('validates every discovered permitted command and alias using safe arguments', () => {
    const c = catalog();
    expect(c.unavailable.size).toBe(0);
    expect(c.commands.size).toBe(31);
    for (const command of c.commands.values()) {
      const args: string[] = [];
      for (const [name, f] of Object.entries(command.flags))
        if (f.required && !['target-org', 'target-dev-hub', 'body'].includes(name) && f.default === undefined)
          args.push(`--${name}`, f.options?.[0] ?? 'synthetic');
      if (['data:query', 'data:search', 'data:export:bulk'].includes(command.id))
        args.push('--query', 'SELECT Id FROM Account');
      for (const path of [command.id, ...command.aliases]) {
        if (command.id === 'api:request:graphql') expect(() => parseCommand(c, [path, ...args])).toThrow('body');
        else expect(parseCommand(c, [path, ...args]).command.id).toBe(command.id);
      }
    }
  });
  it('rejects partial and malformed metadata per command', () => {
    expect(() => buildCatalog({ result: fixture })).toThrow('metadata');
    const raw = structuredClone(fixture);
    const entry = raw.find((c) => c.id === 'data:query') as unknown as { flags?: unknown };
    delete entry.flags;
    const c = buildCatalog(raw);
    expect(c.unavailable.has('data:query')).toBe(true);
    expect(() => parseCommand(c, ['data:query', '--query', 'q'])).toThrow('metadata');
    expect(parseCommand(c, ['version']).command.id).toBe('version');
  });
  it('checks CLI/plugin upgrades, executable changes and deduplicates discovery', async () => {
    let cli = '1',
      plugin = '1',
      identity = 'a';
    const calls: string[] = [];
    const cache = new CommandCatalog({
      executable: () => '/synthetic/sf',
      identity: async () => identity,
      exec: async (_path, args) => {
        calls.push(args[0]);
        return {
          stdout: JSON.stringify(
            args[0] === 'version'
              ? { cliVersion: cli }
              : args[0] === 'plugins'
                ? [{ name: 'plugin', version: plugin }]
                : fixture,
          ),
          exitCode: 0,
        };
      },
    });
    const [first, second] = await Promise.all([cache.get(), cache.get()]);
    expect(first).toBe(second);
    expect(calls).toEqual(['version', 'plugins', 'commands']);
    await cache.get();
    expect(calls.filter((c) => c === 'commands')).toHaveLength(1);
    plugin = '2';
    await cache.get();
    cli = '2';
    await cache.get();
    identity = 'b';
    await cache.get();
    expect(calls.filter((c) => c === 'commands')).toHaveLength(4);
    cache.clear();
    await cache.get();
    expect(calls.filter((c) => c === 'commands')).toHaveLength(5);
  });
  it('cancels a waiting caller without poisoning another caller and clears pending discovery', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cache = new CommandCatalog({
      executable: () => '/synthetic/sf',
      identity: async () => 'a',
      exec: async (_path, args, signal) => {
        await held;
        signal.throwIfAborted();
        return {
          stdout: JSON.stringify(
            args[0] === 'version'
              ? { cliVersion: '1' }
              : args[0] === 'plugins'
                ? [{ name: 'p', version: '1' }]
                : fixture,
          ),
          exitCode: 0,
        };
      },
    });
    const controller = new AbortController();
    const cancelled = cache.get(controller.signal);
    const active = cache.get();
    controller.abort();
    await expect(cancelled).rejects.toHaveProperty('name', 'AbortError');
    release();
    expect((await active).commands.size).toBe(31);
    cache.clear();
    const pending = cache.get();
    cache.clear();
    await expect(pending).rejects.toHaveProperty('name', 'AbortError');
  });
  it('limits cards, uses stable ranking and never emits dynamic defaults or plugin prose', () => {
    const raw = structuredClone(fixture);
    const entry = raw.find((c) => c.id === 'data:query');
    if (!entry) throw new Error('Missing fixture command');
    Object.assign(entry.flags['target-org'], { default: 'private-default' });
    const c = buildCatalog(raw);
    const a = commandGuidance(c, 'data query org list apex log', ['data:query']);
    expect(a).toBe(commandGuidance(c, 'data query org list apex log', ['data:query']));
    expect(a.split('\n\nsf ').length - 1).toBeLessThanOrEqual(4);
    expect(a).not.toContain('private-default');
    expect(Buffer.byteLength(commandGuidance(c, 'data query', [], 700))).toBeLessThanOrEqual(700);
  });
  it('honors dependencies, relationships, arity and flag-looking values', () => {
    const c = catalog();
    expect(() => parseCommand(c, ['apex:get:test', '--test-run-id', 'x', '--detailed-coverage'])).toThrow('requires');
    expect(() => parseCommand(c, ['org:list', '--no-prompt'])).toThrow('relationship');
    expect(() => parseCommand(c, ['data:query', '--query'])).toThrow('Missing value');
    expect(parseCommand(c, ['data:query', '-q', '-looks-like-a-flag']).values.query).toEqual(['-looks-like-a-flag']);
    expect(() => parseCommand(c, ['org:list', '--json=fields'])).toThrow('boolean');
    expect(() => parseCommand(c, ['org:list', 'unexpected'])).toThrow('positional');
    expect(() => parseCommand(c, ['api:request:rest', '--method', 'HEAD'])).toThrow('bodyless GET');
  });
});

import { Type } from '@sinclair/typebox';
import { executeValidatedCommand } from '../src/sf/validated-command';
import { createSfExecTool } from '../src/tools/sf-exec';
import { fixtureCatalog } from './catalog-fixture';
import { syntheticApi } from './synthetic';

describe('execution preflight', () => {
  it('pins target aliases supported by metadata and preserves global listing', async () => {
    const calls: string[][] = [];
    const api = syntheticApi(calls);
    await executeValidatedCommand(fixtureCatalog(), api, [
      'data:query',
      '-u',
      'synthetic',
      '-q',
      'SELECT Id FROM Account',
      '--json',
    ]);
    const operation = calls.find((a) => a.includes('SELECT Id FROM Account'));
    if (!operation) throw new Error('Missing operation');
    expect(operation).toContain('--target-org');
    expect(operation).toContain('reader@example.com');
    expect(operation).not.toContain('-u');
    calls.length = 0;
    await executeValidatedCommand(fixtureCatalog(), api, ['org:list', '--json']);
    expect(calls).toEqual([['org', 'list', '--json']]);
  });
  it('preflight rejection never records or executes the requested operation', async () => {
    let calls = 0;
    const tool = createSfExecTool(
      { typebox: { Type } } as never,
      () => ({
        exec: async () => {
          calls++;
          throw new Error('must not execute');
        },
      }),
      fixtureCatalog(),
    );
    const result = await tool.execute(
      'x',
      { args: ['data:query', '--query', 'q', '--result-format', 'xml'] },
      undefined,
      undefined,
      { cwd: '/tmp' },
    );
    expect(result.isError).toBe(true);
    expect(calls).toBe(0);
    expect(result.details.commandEvidence).toEqual({ commands: [], withheld: 0 });
    expect(result.content[0].text).toContain('--query');
  });
  it('missing default org prevents operation execution', async () => {
    const calls: string[][] = [];
    const api = {
      exec: async (_command: string, args: string[]) => {
        calls.push(args);
        return { stdout: '', stderr: 'No default org', exitCode: 1 };
      },
    };
    await expect(executeValidatedCommand(fixtureCatalog(), api, ['data:query', '-q', 'q'])).rejects.toThrow('default');
    expect(calls).toEqual([['org', 'display', '--json']]);
  });
});

it('matches greedy multiple flags and delimiter enums without changing original inputs', () => {
  const parsed = parseCommand(catalog(), ['commands', '--columns', 'id, summary', 'type', '--json']);
  expect(parsed.values.columns).toEqual(['id', 'summary', 'type']);
  expect(parsed.inputs.columns).toEqual(['id, summary', 'type']);
  const api = parseCommand(catalog(), ['api:request:rest', '--header', 'Accept: json', '--include', '/services/data']);
  expect(api.positionals).toEqual([]);
  expect(api.values.header).toEqual(['Accept: json', '/services/data']);
});

it('covers installed hidden aliases and permitted command permutations', () => {
  const c = catalog();
  expect(parseCommand(c, ['org:list:record-counts:sobject']).command.id).toBe('org:list:sobject:record-counts');
  expect(parseCommand(c, ['schema:sobject:describe:force', '--sobject', 'Account']).command.id).toBe(
    'sobject:describe',
  );
  expect(parseCommand(c, ['info:display:releasenotes']).command.id).toBe('info:releasenotes:display');
  expect(c.paths.size).toBe(60);
});
