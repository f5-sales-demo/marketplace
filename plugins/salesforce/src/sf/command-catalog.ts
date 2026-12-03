import { createHash } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import { findMutation } from '../tools/sf-exec-guard';

export interface FlagDefinition {
  type: 'boolean' | 'option';
  char?: string;
  aliases?: string[];
  required?: boolean;
  multiple?: boolean;
  multipleNonGreedy?: boolean;
  delimiter?: string;
  allowNo?: boolean;
  options?: string[];
  default?: string | number | boolean | unknown[];
  dependsOn?: string[];
  exclusive?: string[];
  exactlyOne?: string[];
  atLeastOne?: string[];
  relationships?: { type: 'all' | 'some' | 'none'; flags: { name: string; value?: string }[] }[];
}
export interface CommandDefinition {
  id: string;
  aliases: string[];
  summary: string;
  flags: Record<string, FlagDefinition>;
  args: Record<string, { required?: boolean; options?: string[] }>;
  strict: boolean;
}
export interface Catalog {
  commands: Map<string, CommandDefinition>;
  paths: Map<string, CommandDefinition>;
  unavailable: Map<string, string>;
}
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9:_-]*$/;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string');
const allowed = (id: string) => !findMutation([id]).blocked;

/** Retain only reviewed syntax fields; never collect dynamic defaults, environment or examples. */
export function buildCatalog(raw: unknown): Catalog {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20_000)
    throw new Error('Invalid Salesforce command metadata.');
  const catalog: Catalog = { commands: new Map(), paths: new Map(), unavailable: new Map() };
  for (const item of raw) {
    if (!object(item) || typeof item.id !== 'string' || !identifier.test(item.id))
      throw new Error('Invalid Salesforce command identity metadata.');
    if (!allowed(item.id)) continue;
    try {
      if (!object(item.flags) || !object(item.args) || typeof item.strict !== 'boolean' || !strings(item.aliases))
        throw new Error('Missing flags, arguments, aliases or parser mode');
      const flags: Record<string, FlagDefinition> = {};
      const names = new Set<string>();
      for (const [name, rawFlag] of Object.entries(item.flags)) {
        if (!identifier.test(name) || !object(rawFlag) || !['option', 'boolean'].includes(String(rawFlag.type)))
          throw new Error('Invalid flag definition');
        const f: FlagDefinition = { type: rawFlag.type as FlagDefinition['type'] };
        for (const key of ['required', 'multiple', 'multipleNonGreedy', 'allowNo'] as const) {
          if (rawFlag[key] !== undefined && typeof rawFlag[key] !== 'boolean') throw new Error('Invalid flag arity');
          if (rawFlag[key] !== undefined) f[key] = rawFlag[key] as boolean;
        }
        if (rawFlag.delimiter !== undefined) {
          if (rawFlag.delimiter !== ',') throw new Error('Unsupported flag delimiter');
          f.delimiter = ',';
        }
        if (rawFlag.char !== undefined) {
          if (typeof rawFlag.char !== 'string' || !/^[a-zA-Z0-9]$/.test(rawFlag.char))
            throw new Error('Invalid short flag');
          f.char = rawFlag.char;
        }
        for (const key of ['aliases', 'options', 'dependsOn', 'exclusive', 'exactlyOne', 'atLeastOne'] as const) {
          if (rawFlag[key] === undefined) continue;
          if (!strings(rawFlag[key])) throw new Error('Invalid flag constraints');
          f[key] = [...rawFlag[key]];
        }
        if (rawFlag.relationships !== undefined) {
          if (!Array.isArray(rawFlag.relationships)) throw new Error('Invalid relationships');
          f.relationships = rawFlag.relationships.map((r) => {
            if (!object(r) || !['all', 'some', 'none'].includes(String(r.type)) || !Array.isArray(r.flags))
              throw new Error('Unsupported relationship');
            return {
              type: r.type as 'all' | 'some' | 'none',
              flags: r.flags.map((x) => {
                if (!object(x) || typeof x.name !== 'string' || (x.value !== undefined && typeof x.value !== 'string'))
                  throw new Error('Unsupported conditional relationship');
                return { name: x.name, ...(x.value !== undefined ? { value: x.value as string } : {}) };
              }),
            };
          });
        }
        if (
          !['target-org', 'target-dev-hub'].includes(name) &&
          rawFlag.default !== undefined &&
          !rawFlag.noCacheDefault
        ) {
          const d = rawFlag.default;
          if (['string', 'number', 'boolean'].includes(typeof d) || (Array.isArray(d) && d.length === 0))
            f.default = d as FlagDefinition['default'];
        }
        for (const alias of [name, ...(f.char ? [f.char] : []), ...(f.aliases ?? [])]) {
          if (!identifier.test(alias) || names.has(alias)) throw new Error('Ambiguous flag alias');
          names.add(alias);
        }
        flags[name] = f;
      }
      for (const f of Object.values(flags)) {
        for (const name of [
          ...(f.dependsOn ?? []),
          ...(f.exclusive ?? []),
          ...(f.exactlyOne ?? []),
          ...(f.atLeastOne ?? []),
          ...(f.relationships ?? []).flatMap((r) => r.flags.map((x) => x.name)),
        ])
          if (!flags[name]) throw new Error('Unknown relationship flag');
      }
      const args: CommandDefinition['args'] = {};
      for (const [name, a] of Object.entries(item.args)) {
        if (
          !identifier.test(name) ||
          !object(a) ||
          (a.required !== undefined && typeof a.required !== 'boolean') ||
          (a.options !== undefined && !strings(a.options))
        )
          throw new Error('Invalid argument definition');
        args[name] = { required: a.required as boolean | undefined, options: a.options as string[] | undefined };
      }
      const installedAliases = ['aliases', 'hiddenAliases', 'aliasPermutations', 'permutations'].flatMap((key) => {
        if (item[key] === undefined) return [];
        if (!strings(item[key])) throw new Error('Invalid command aliases');
        return item[key];
      });
      const aliases = [...new Set(installedAliases)].filter((a) => a !== item.id && identifier.test(a) && allowed(a));
      const command: CommandDefinition = {
        id: item.id,
        aliases,
        summary:
          typeof item.summary === 'string'
            ? Array.from(item.summary)
                .map((c) => (c.charCodeAt(0) < 32 ? ' ' : c))
                .join('')
                .slice(0, 240)
            : '',
        flags,
        args,
        strict: item.strict,
      };
      if (catalog.commands.has(command.id)) throw new Error('Duplicate command');
      catalog.commands.set(command.id, command);
      for (const path of [command.id, ...aliases]) {
        const previous = catalog.paths.get(path);
        if (previous) {
          catalog.unavailable.set(previous.id, `Ambiguous command alias: ${path}`);
          catalog.commands.delete(previous.id);
          for (const [alias, definition] of catalog.paths)
            if (definition.id === previous.id) catalog.paths.delete(alias);
          throw new Error('Ambiguous command alias');
        }
        catalog.paths.set(path, command);
      }
    } catch (error) {
      catalog.unavailable.set(item.id, `Untrustworthy metadata for ${item.id}: ${String(error)}`);
      catalog.commands.delete(item.id);
      for (const [path, c] of catalog.paths) if (c.id === item.id) catalog.paths.delete(path);
    }
  }
  return catalog;
}
export interface ParsedCommand {
  command: CommandDefinition;
  values: Record<string, string[]>;
  positionals: string[];
  explicit: Set<string>;
  inputs: Record<string, string[]>;
  /** Fully canonical argv; flag values remain opaque and unchanged. */
  argv: string[];
}
export class CommandValidationError extends Error {
  constructor(
    message: string,
    readonly command?: CommandDefinition,
  ) {
    super(message);
  }
}
export function parseCommand(catalog: Catalog, args: string[], checkRequired = false): ParsedCommand {
  let command: CommandDefinition | undefined,
    consumed = 0,
    path = '';
  for (let i = 0; i < args.length && !args[i].startsWith('-'); i++) {
    path += (path ? ':' : '') + args[i];
    const match = catalog.paths.get(path);
    if (match) {
      command = match;
      consumed = i + 1;
    }
  }
  if (!command)
    throw new CommandValidationError(
      catalog.unavailable.get(path) ?? `No trustworthy installed command metadata for ${path || '(empty command)'}.`,
    );
  const selectedCommand = command;
  const fail = (message: string): never => {
    throw new CommandValidationError(message, command);
  };
  let activeOption: string | undefined;
  const inputs: Record<string, string[]> = {};
  const values: Record<string, string[]> = {},
    positionals: string[] = [],
    argv = command.id.split(':');
  const long = new Map<string, string>(),
    short = new Map<string, string>();
  for (const [name, f] of Object.entries(command.flags)) {
    long.set(name, name);
    if (f.char) short.set(f.char, name);
    for (const alias of f.aliases ?? []) {
      long.set(alias, name);
      if (alias.length === 1) short.set(alias, name);
    }
  }
  const add = (name: string, value: string, explicit = true) => {
    const f = selectedCommand.flags[name];
    if (name === 'flags-dir') fail('Opaque --flags-dir imports are not supported.');
    if (values[name] && !f.multiple) fail(`Repeated or conflicting --${name}.`);
    const parts =
      f.multiple && f.delimiter
        ? value.split(/(?<!\\),/).map((v) =>
            v
              .trim()
              .replaceAll('\\,', ',')
              .replace(/^"(.*)"$/, '$1')
              .replace(/^'(.*)'$/, '$1'),
          )
        : [value];
    if (f.options && parts.some((part) => !f.options?.includes(part)))
      fail(`Invalid value for --${name}; choose ${f.options.join(', ')}.`);
    values[name] = [...(values[name] ?? []), ...parts];
    if (explicit) inputs[name] = [...(inputs[name] ?? []), value];
    if (explicit)
      argv.push(...(f.type === 'boolean' ? [value === 'false' ? `--no-${name}` : `--${name}`] : [`--${name}`, value]));
  };
  for (let i = consumed; i < args.length; i++) {
    const token = args[i];
    if (token === '--') {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const [rawName] = token.slice(2).split('=');
      const negative = rawName.startsWith('no-') && !long.has(rawName);
      const name = long.get(negative ? rawName.slice(3) : rawName) ?? fail(`Unknown flag --${rawName}.`);
      const f = command.flags[name],
        equals = token.indexOf('=');
      if (f.type === 'boolean') {
        if (equals >= 0 || (negative && !f.allowNo)) fail(`Invalid boolean --${rawName}.`);
        add(name, negative ? 'false' : 'true');
      } else {
        const value = equals >= 0 ? token.slice(equals + 1) : args[++i];
        if (value === undefined || value === '') fail(`Missing value for --${rawName}.`);
        activeOption = name;
        add(name, value);
      }
    } else if (token.startsWith('-') && token !== '-') {
      for (let j = 1; j < token.length; j++) {
        const name = short.get(token[j]) ?? fail(`Unknown flag -${token[j]}.`);
        if (command.flags[name].type === 'boolean') add(name, 'true');
        else {
          const value = j + 1 < token.length ? token.slice(j + 1).replace(/^=/, '') : args[++i];
          if (value === undefined || value === '') fail(`Missing value for -${token[j]}.`);
          activeOption = name;
          add(name, value);
          break;
        }
      }
    } else if (activeOption && command.flags[activeOption].multiple && !command.flags[activeOption].multipleNonGreedy)
      add(activeOption, token);
    else positionals.push(token);
  }
  // Check the effective request after consuming every metadata-defined flag value.
  if (command.id.startsWith('api:request:') && ((values.method?.[0] ?? 'GET') !== 'GET' || values.body || values.file))
    fail('sf_exec API requests require a bodyless GET.');
  if (['data:query', 'data:search', 'data:export:bulk'].includes(command.id)) {
    const alternative = command.id === 'data:export:bulk' ? 'query-file' : 'file';
    if (Number(!!values.query) + Number(!!values[alternative]) !== 1)
      fail(`Provide exactly one of --query or --${alternative}.`);
  }
  if (command.strict && positionals.length > Object.keys(command.args).length) fail('Unexpected positional argument.');
  for (const [i, [name, a]] of Object.entries(command.args).entries()) {
    if (checkRequired && a.required && positionals[i] === undefined) fail(`Missing required argument ${name}.`);
    if (a.options && positionals[i] !== undefined && !a.options.includes(positionals[i]))
      fail(`Invalid value for argument ${name}.`);
  }
  const explicit = new Set(Object.keys(values));
  for (const [name, f] of Object.entries(command.flags))
    if (!values[name] && f.default !== undefined && !Array.isArray(f.default)) add(name, String(f.default), false);
  const present = (name: string) => values[name] !== undefined;
  for (const [name, f] of Object.entries(command.flags)) {
    if (f.required && (checkRequired || !['target-org', 'target-dev-hub'].includes(name)) && !present(name))
      fail(`Missing required --${name}.`);
    if (!present(name)) continue;
    if (f.dependsOn?.some((n) => !present(n))) fail(`--${name} requires ${f.dependsOn.join(', ')}.`);
    if (explicit.has(name) && f.exclusive?.some((n) => explicit.has(n)))
      fail(`--${name} conflicts with ${f.exclusive.join(', ')}.`);
    if (f.exactlyOne && [name, ...f.exactlyOne].filter(present).length !== 1)
      fail(`--${name} requires exactly one alternative.`);
    if (f.atLeastOne && !f.atLeastOne.some(present)) fail(`--${name} requires at least one alternative.`);
    for (const r of f.relationships ?? []) {
      const matches = r.flags.map(
        (x) => present(x.name) && (x.value === undefined || values[x.name].includes(x.value)),
      );
      if (
        (r.type === 'all' && !matches.every(Boolean)) ||
        (r.type === 'some' && !matches.some(Boolean)) ||
        (r.type === 'none' && matches.some(Boolean))
      )
        fail(`Unsatisfied ${r.type} relationship for --${name}.`);
    }
  }
  if (command.id.startsWith('api:request:') && ((values.method?.[0] ?? 'GET') !== 'GET' || values.body || values.file))
    fail('sf_exec API requests require a bodyless GET.');
  argv.push(...(positionals.length ? ['--', ...positionals] : []));
  return { command, values, positionals, explicit, inputs, argv };
}

export interface DiscoveryHost {
  executable(): string | undefined;
  identity?(path: string): Promise<string>;
  exec(path: string, args: string[], signal: AbortSignal): Promise<{ stdout: string; exitCode: number }>;
}
export async function executableIdentity(path: string) {
  const resolved = await realpath(path),
    info = await stat(resolved);
  return `${resolved}:${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}`;
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function pluginVersions(raw: unknown): unknown {
  if (!Array.isArray(raw)) throw new Error('Invalid Salesforce plugin metadata.');
  return raw
    .map((p) => {
      if (!object(p) || typeof p.name !== 'string' || typeof p.version !== 'string')
        throw new Error('Invalid Salesforce plugin version.');
      return [
        p.name,
        p.version,
        p.plugins === undefined && p.children === undefined ? [] : pluginVersions(p.plugins ?? p.children),
      ];
    })
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}
/** One catalog per session. Every caller checks versions; simultaneous callers share that check. */
export class CommandCatalog {
  private cached?: { key: string; catalog: Catalog };
  private pending?: Promise<Catalog>;
  private controller = new AbortController();
  constructor(private readonly host: DiscoveryHost) {}
  clear() {
    this.controller.abort();
    this.controller = new AbortController();
    this.cached = undefined;
    this.pending = undefined;
  }
  async get(signal?: AbortSignal, force = false): Promise<Catalog> {
    signal?.throwIfAborted();
    if (!this.pending) {
      const lifetime = this.controller;
      const pending = this.load(lifetime.signal, force)
        .then((result) => {
          if (!lifetime.signal.aborted) this.cached = result;
          return result.catalog;
        })
        .finally(() => {
          if (this.pending === pending) this.pending = undefined;
        });
      this.pending = pending;
    }
    if (!signal) return this.pending;
    const pending = this.pending;
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }
  private async load(signal: AbortSignal, force: boolean) {
    const path = this.host.executable();
    if (!path) throw new Error('Salesforce CLI executable is unavailable.');
    const identity = await (this.host.identity ?? executableIdentity)(path);
    const read = async (args: string[]) => {
      const bounded = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
      bounded.throwIfAborted();
      const result = await this.host.exec(path, args, bounded);
      bounded.throwIfAborted();
      if (result.exitCode !== 0 || Buffer.byteLength(result.stdout) > 16 * 1024 * 1024)
        throw new Error(`Salesforce metadata discovery failed: ${args.join(' ')}.`);
      try {
        return JSON.parse(result.stdout) as unknown;
      } catch {
        throw new Error(`Malformed Salesforce metadata: ${args.join(' ')}.`);
      }
    };
    const version = await read(['version', '--json']);
    if (!object(version) || typeof version.cliVersion !== 'string')
      throw new Error('Invalid Salesforce CLI version metadata.');
    const pluginMetadata = await read(['plugins', '--core', '--json']);
    if (!Array.isArray(pluginMetadata) || !pluginMetadata.length)
      throw new Error('Missing Salesforce plugin metadata.');
    const plugins = pluginVersions(pluginMetadata);
    const key = hash([identity, version.cliVersion, version.nodeVersion, plugins]);
    if (!force && this.cached?.key === key) return this.cached;
    const catalog = buildCatalog(await read(['commands', '--json']));
    if ((await (this.host.identity ?? executableIdentity)(path)) !== identity)
      throw new Error('Salesforce CLI changed during metadata discovery.');
    return { key, catalog };
  }
}
