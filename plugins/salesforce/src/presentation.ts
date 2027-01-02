import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { toolArgv } from './presentation/command';
import { describeView } from './presentation/describe';
import { commandContext, execView } from './presentation/exec';
import { helpView } from './presentation/help';
import { decorate, type SymbolResolver } from './presentation/icons';
import { orgView } from './presentation/org';
import { pipelineView } from './presentation/pipeline';
import { queryView } from './presentation/query';
import type { Args, Options, Result, View } from './presentation/shared';
import { code, context, evidence, fields, hint, incomplete, literal, record, texts } from './presentation/shared';
import { type CommandEvidence, commandEvidenceText } from './sf/command-evidence';
import { salesforceArgvEvidence, sanitize } from './sf/sanitize';
import type { WriteReceipt } from './tools/sf-write';

function safeArgs(input: unknown): Args {
  const args = record(input);
  if (Array.isArray(args.args) && args.args.every((value) => typeof value === 'string'))
    return sanitize({ ...args, args: salesforceArgvEvidence(args.args).args });
  return sanitize(args);
}

function resultArgv(name: string, args: Args, evidence?: CommandEvidence) {
  const requested = toolArgv(name, args);
  if (!evidence || !requested) return requested;
  if (name === 'sf_exec') {
    if (evidence.withheld) return;
    const original = commandContext(args);
    return evidence.commands.find((argv) => {
      const executed = commandContext({ args: argv.slice(1) });
      return (
        Boolean(original.family) &&
        original.family === executed.family &&
        (!original.params.query || executed.params.query === original.params.query)
      );
    });
  }
  const valueFlag = name === 'sf_query' ? '--query' : name === 'sf_describe' ? '--sobject' : undefined;
  const valueIndex = valueFlag ? requested.indexOf(valueFlag) : -1;
  return evidence.commands.find(
    (argv) =>
      requested.slice(0, 3).every((value, index) => argv[index] === value) &&
      (!valueFlag || valueIndex < 0 || argv[argv.indexOf(valueFlag) + 1] === requested[valueIndex + 1]),
  );
}

const adapters = {
  sf_exec: execView,
  sf_query: queryView,
  sf_describe: describeView,
  sf_org_display: orgView,
  sf_help: helpView,
  sf_pipeline_report: pipelineView,
};
export function presentTool<T extends { name: string; label?: string }>(
  tool: T,
  p: PresentationAPI,
  symbols: SymbolResolver = () => undefined,
) {
  const writeOperation =
    tool.name === 'sf_create_record' ? 'Create' : tool.name === 'sf_update_record' ? 'Update' : undefined;
  const styled = (view: View, options: Options) =>
    decorate(
      {
        ...view,
        sections: view.sections.map((section) =>
          section.kind === 'fields' ? { ...section, previewFields: 'all' } : section,
        ),
      },
      symbols,
      options,
    );
  const presented = p.withPresentation(tool, {
    call: (input: unknown, options: Options): View => {
      if (writeOperation)
        return styled({ sections: [hint(`${writeOperation} one Salesforce record with terminal approval`)] }, options);
      const args = safeArgs(input);
      if (options.expanded)
        // The host labels expanded call arguments; the result owns the runnable block.
        return { sections: [literal(args)] };
      if (tool.name === 'sf_exec') {
        const c = commandContext(args);
        return styled(
          {
            sections: [p.command(['sf', ...c.argv]), ...context(c.operation, c.params)],
          },
          options,
        );
      }
      const argv = toolArgv(tool.name, args);
      return styled(
        {
          sections: argv ? [p.command(argv), ...context('', args)] : p.data(args),
        },
        options,
      );
    },
    result: (result: Result, options: Options, input: unknown): View => {
      if (writeOperation) {
        const receipt = record(result.details).write as WriteReceipt | undefined;
        const outcomes: Record<WriteReceipt['outcome'], string> = {
          created: 'Created',
          updated: 'Updated',
          not_sent: 'Never sent',
          conflict: 'Conflict',
          rejected: 'Rejected',
          unknown: 'Unknown',
        };
        return styled(
          {
            expandedEvidence: 'provided',
            completeness: 'provided',
            sections: [
              fields({
                Operation: writeOperation,
                Outcome: receipt ? outcomes[receipt.outcome] : 'Unknown',
                ...(receipt?.org ? { Org: receipt.org } : {}),
                ...(receipt?.object ? { Object: receipt.object } : {}),
                ...(receipt?.recordId ? { 'Record ID': receipt.recordId } : {}),
              }),
              ...(result.isError ? texts(result).map((text) => hint(text)) : []),
            ],
          },
          options,
        );
      }
      const modelEvidence = record(result.details).commandEvidence as CommandEvidence | undefined;
      if (modelEvidence) {
        const { commandEvidence: _modelEvidence, ...details } = record(result.details);
        result = {
          ...result,
          details,
          content: result.content.filter((block) => block.text !== commandEvidenceText(modelEvidence)),
        };
      }
      const args = safeArgs(input);
      const argv = resultArgv(tool.name, args, modelEvidence);
      if (result.isError && tool.name !== 'sf_exec')
        return styled(
          {
            summary: 'Salesforce operation failed',
            expandedEvidence: 'provided',
            completeness: 'provided',
            sections: [
              ...texts(result).map((t) => code(t, 'Complete corrective guidance')),
              ...(options.expanded && argv ? [p.command(argv)] : []),
              ...(options.expanded && result.details !== undefined ? [literal(result.details, 'Metadata')] : []),
            ],
          },
          options,
        );
      const adapter = adapters[tool.name as keyof typeof adapters];
      const view = adapter ? adapter(p, result, options, args) : { sections: evidence(p, result, args) };
      if (options.expanded && modelEvidence?.withheld)
        view.sections.push(hint('Sensitive arguments were removed from command evidence.'));
      if (argv)
        view.sections = [
          ...view.sections.filter((section) => !['SOQL', 'SOSL', 'Query'].includes(section.title ?? '')),
          ...(options.expanded ? [p.command(argv)] : []),
        ];
      const warnings = record(result.details).cliWarnings;
      if (Array.isArray(warnings)) view.warnings = [...(view.warnings ?? []), ...warnings.map(String)];
      // Completion explanations belong to the decoded Salesforce adapter.
      const details = record(result.details);
      let decoded: unknown;
      if (tool.name === 'sf_exec') {
        try {
          decoded = JSON.parse(texts(result)[0] ?? '');
        } catch {
          /* Opaque CLI output uses runtime warnings. */
        }
      }
      const recognized = Boolean(
        result.isError ||
          (tool.name === 'sf_exec' && decoded !== undefined) ||
          (tool.name === 'sf_query' && Array.isArray(record(details.queryResult).records)) ||
          (tool.name === 'sf_describe' && Array.isArray(record(details.described).fields)) ||
          (tool.name === 'sf_org_display' && Object.keys(record(details.orgEvidence)).length) ||
          (tool.name === 'sf_help' && /^(?:USAGE|DESCRIPTION|FLAGS)$/m.test(texts(result).join('\n'))) ||
          (tool.name === 'sf_pipeline_report' &&
            (Object.keys(record(details.pipelineReport)).length ||
              /^(?:Pipeline queries: \d+ completed, \d+ running\.|Discovering pipeline scope and schema\.)$/.test(
                texts(result).join('\n'),
              ))),
      );
      if (recognized && !view.warnings?.some((warning) => warning.startsWith('Malformed'))) {
        view.completeness = 'provided';
        if (options.isPartial && tool.name !== 'sf_pipeline_report')
          view.states = [...(view.states ?? []), { kind: 'running', text: 'Provisional results' }];
        if (incomplete(decoded ?? details) && !JSON.stringify(view.states).includes('Partial'))
          view.warnings = [...(view.warnings ?? []), 'Partial results; conclusions apply only to returned data.'];
      }
      view.expandedEvidence = 'provided';
      return styled(view, options);
    },
  });
  return presented;
}
