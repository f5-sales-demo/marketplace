import { resolveIdentity, sameIdentity } from '../configuration';
import { CommandCatalog, CommandValidationError, type ParsedCommand, parseCommand } from './command-catalog';
import { recordSalesforceCommand } from './command-evidence';
import { commandCard } from './command-guidance';
import { execSfJson, execSfRaw, type SfExecApi } from './exec';

/** Validate syntax first, then resolve only targeting that the installed command supports. */
export async function executeValidatedCommand(
  catalog: CommandCatalog,
  api: SfExecApi,
  args: string[],
  signal?: AbortSignal,
) {
  let metadata = await catalog.get(signal);
  let parsed: ParsedCommand;
  try {
    parsed = parseCommand(metadata, args);
  } catch (error) {
    signal?.throwIfAborted();
    metadata = await catalog.get(signal, true);
    // Refresh diagnostics only; a preflight failure never starts the requested operation.
    let refreshed: ParsedCommand;
    try {
      refreshed = parseCommand(metadata, args);
    } catch (fresh) {
      if (fresh instanceof CommandValidationError)
        throw new CommandValidationError(
          `${fresh.message}${fresh.command ? `\n\n${commandCard(fresh.command)}` : ''}`,
          fresh.command,
        );
      throw error;
    }
    throw new CommandValidationError(
      `Command metadata refreshed after validation failure. Review the updated syntax before another operation.\n\n${commandCard(refreshed.command)}`,
      refreshed.command,
    );
  }
  const targetFlag = parsed.command.flags['target-org']
    ? 'target-org'
    : parsed.command.flags['target-dev-hub']
      ? 'target-dev-hub'
      : undefined;
  let target = targetFlag ? parsed.values[targetFlag]?.[0] : undefined;
  if (targetFlag === 'target-dev-hub' && !target) {
    target = process.env.SF_TARGET_DEV_HUB || process.env.SFDX_DEFAULTDEVHUBUSERNAME;
    if (!target) {
      const config = (await execSfJson(api, ['config', 'get', 'target-dev-hub'], signal)).result as {
        name?: string;
        value?: string;
      }[];
      target = Array.isArray(config) ? config.find((x) => x.name === 'target-dev-hub')?.value : undefined;
    }
    if (!target)
      throw new CommandValidationError(
        'Missing required --target-dev-hub and no effective CLI default.',
        parsed.command,
      );
  }
  if (target !== undefined && !/^[A-Za-z0-9._@-]+$/.test(target))
    throw new CommandValidationError('Invalid target organization.', parsed.command);
  const identity = targetFlag ? await resolveIdentity(api, target, signal) : undefined;
  const argv: string[] = parsed.command.id.split(':');
  for (const [name, values] of Object.entries(parsed.values)) {
    if (name === targetFlag || (!parsed.explicit.has(name) && name !== 'method')) continue;
    const f = parsed.command.flags[name];
    // Preserve explicit flags; API method defaults are pinned to the validated value.
    for (const value of parsed.inputs[name] ?? values)
      argv.push(...(f.type === 'boolean' ? [value === 'false' ? `--no-${name}` : `--${name}`] : [`--${name}`, value]));
  }
  if (targetFlag && identity) argv.push(`--${targetFlag}`, identity.username);
  if (parsed.positionals.length) argv.push('--', ...parsed.positionals);
  parseCommand(metadata, argv, true);
  signal?.throwIfAborted();
  // Metadata preflight does not decorate argv; capture the actual requested execution here.
  const result = await execSfRaw(api, argv, signal).catch(async (error) => {
    if (/unknown flag|nonexistent flag|unexpected argument|missing required flag/i.test(String(error))) {
      const refreshed = await catalog.get(signal, true);
      const card = refreshed.commands.get(parsed.command.id);
      throw new Error(
        `${String(error)}\nCommand metadata refreshed; review the command card before another operation.\n${card ? commandCard(card) : 'Command metadata is unavailable.'}`,
      );
    }
    throw error;
  });
  if (identity && !sameIdentity(identity, await resolveIdentity(api, target, signal)))
    throw new Error('Salesforce organization changed during tool execution; discard the result.');
  return result;
}
export function createCommandCatalog(
  api: SfExecApi,
  executable: () => string | undefined = () => Bun.which('sf') ?? undefined,
) {
  return new CommandCatalog({
    executable,
    exec: async (_path, args, signal) => {
      if (!api.recordsCommands) recordSalesforceCommand(args);
      return api.exec('sf', args, { signal });
    },
  });
}
