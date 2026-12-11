import type { Catalog, CommandDefinition } from './command-catalog';

const example: Record<string, string> = {
  'data:query': 'sf data query --query "SELECT Id FROM Account LIMIT 5" --json',
  'data:search': 'sf data search --query "FIND {example} IN ALL FIELDS RETURNING Account(Id,Name)" --json',
  'api:request:rest': 'sf api request rest /services/data --method GET --json',
};
const tokens = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
export function commandCard(command: CommandDefinition, prose = true): string {
  const args = Object.entries(command.args)
    .map(([name, a]) => (a.required ? `<${name}>` : `[${name}]`))
    .join(' ');
  const lines = [`sf ${command.id.replaceAll(':', ' ')} ${args}`.trim()];
  if (prose && command.summary) lines.push(command.summary);
  if (command.aliases.length) lines.push(`Allowed aliases: ${command.aliases.join(', ')}`);
  for (const [name, f] of Object.entries(command.flags)) {
    if (name === 'flags-dir') continue;
    lines.push(
      [
        `--${name}${f.char ? `/-${f.char}` : ''}${f.type === 'option' ? ' <value>' : ''}`,
        f.required
          ? ['target-org', 'target-dev-hub'].includes(name)
            ? '(required unless effective CLI default exists)'
            : '(required)'
          : '',
        f.multiple ? '(repeatable)' : '',
        f.allowNo ? `(supports --no-${name})` : '',
        f.options?.length ? `values: ${f.options.join('|')}` : '',
        f.dependsOn?.length ? `requires: ${f.dependsOn.join(',')}` : '',
        f.exclusive?.length ? `conflicts: ${f.exclusive.join(',')}` : '',
        f.exactlyOne?.length ? `exactly one with: ${f.exactlyOne.join(',')}` : '',
        f.atLeastOne?.length ? `at least one: ${f.atLeastOne.join(',')}` : '',
        ...(f.relationships ?? []).map(
          (r) => `${r.type}: ${r.flags.map((x) => x.name + (x.value === undefined ? '' : `=${x.value}`)).join(',')}`,
        ),
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  if (['data:query', 'data:search'].includes(command.id)) lines.push('Provide exactly one of --query or --file.');
  if (command.id === 'data:export:bulk') lines.push('Provide exactly one of --query or --query-file.');
  if (command.id.startsWith('api:request:'))
    lines.push('Only bodyless GET is permitted. A command requiring a body has no permitted sf_exec invocation.');
  if (prose && example[command.id]) lines.push(`Example: ${example[command.id]}`);
  return lines.join('\n');
}
export const ROUTING_GUIDE =
  'Salesforce: use sf_create_record or sf_update_record for single-record writes, including Case when allowed. Ask for the intended org, exact record ID (update), or field values when unresolved. The user approves the proposed values in an interactive xcsh terminal. Keep field values and write commands out of receipts. Verify unknown outcomes by reading Salesforce before considering another write. Prefer sf_query, sf_describe, sf_org_display and sf_pipeline_report for reads they cover. For other reads use sf_exec. Consult installed command cards when provided, or use sf_help for explicit help or unavailable guidance. --json is boolean; it takes no fields or jq expression. --flags-dir is unsupported. Org schema and permissions still require live evidence. API requests permit bodyless GET only.';
/** Deterministic lexical ranking; recent activity contains command IDs only, never arguments. */
export function commandGuidance(
  catalog: Catalog,
  request: string,
  recent: readonly string[] = [],
  budget = 16 * 1024,
): string {
  const words = tokens(request);
  const ranked = [...catalog.commands.values()]
    .map((command) => {
      const path = tokens(command.id),
        all = tokens(`${command.id} ${command.summary}`);
      const score =
        [...words].reduce((sum, word) => sum + (path.has(word) ? 8 : all.has(word) ? 1 : 0), 0) +
        (recent.includes(command.id) ? 12 : 0);
      return { command, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.command.id < b.command.id ? -1 : a.command.id > b.command.id ? 1 : 0))
    .slice(0, 4);
  const index = `Installed sf_exec commands: ${[...catalog.paths.keys()].sort().join(', ')}. Unavailable definitions: ${[...catalog.unavailable.keys()].sort().join(', ') || 'none'}.`;
  let result = `${ROUTING_GUIDE}\n${index}`;
  if (Buffer.byteLength(result) > budget)
    result = `${ROUTING_GUIDE}\nCommand index exceeds guidance budget; request explicit help for unselected commands.`;
  for (const { command } of ranked) {
    let card = commandCard(command);
    if (Buffer.byteLength(`${result}\n\n${card}`) > budget) card = commandCard(command, false);
    if (Buffer.byteLength(`${result}\n\n${card}`) <= budget) result += `\n\n${card}`;
  }
  return Buffer.byteLength(result) <= budget ? result : '';
}
