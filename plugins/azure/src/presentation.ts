import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { accountArgs, groupArgs, helpArgs, jsonArgs, resourceArgs } from './az/arguments';
import { sanitizeAzureArgv, sanitizeAzureText, sanitizeAzureValue } from './az/evidence';
import { ceSummary } from './presentation/ce';
import { buildActivityLogArgs } from './tools/az-activity-log-list';
import { buildAzArgs } from './tools/az-exec';
import { buildResourceGraphArgs } from './tools/az-resource-graph-query';
import { buildVmArgs } from './tools/az-vm-list';

type Result = { content: readonly { type: string; text?: string }[]; details?: unknown; isError?: boolean };
type Options = { expanded: boolean; isPartial: boolean };
type Section = ReturnType<PresentationAPI['data']>[number];
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const fields = (values: Record<string, unknown>, title: string): Section => ({
  kind: 'fields',
  title,
  values,
  previewFields: 'all',
});
const rowArray = (v: unknown): v is Record<string, unknown>[] =>
  Array.isArray(v) && v.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x));
function argv(name: string, args: Record<string, unknown>): string[] | undefined {
  switch (name) {
    case 'az_account_show':
      return ['az', ...jsonArgs(accountArgs(args))];
    case 'az_group_list':
      return ['az', ...jsonArgs(groupArgs(args))];
    case 'az_resource_list':
      return typeof args.resource_group === 'string'
        ? ['az', ...jsonArgs(resourceArgs(args as Parameters<typeof resourceArgs>[0]))]
        : undefined;
    case 'az_vm_list':
      return ['az', ...jsonArgs(buildVmArgs(args))];
    case 'az_resource_graph_query':
      return typeof args.query === 'string'
        ? ['az', ...buildResourceGraphArgs(args as Parameters<typeof buildResourceGraphArgs>[0])]
        : undefined;
    case 'az_activity_log_list':
      return typeof args.subscription === 'string'
        ? ['az', ...buildActivityLogArgs(args as Parameters<typeof buildActivityLogArgs>[0])]
        : undefined;
    case 'az_exec':
      return Array.isArray(args.args) && args.args.every((x) => typeof x === 'string')
        ? ['az', ...buildAzArgs(args.args)]
        : undefined;
    case 'az_help':
      return ['az', ...helpArgs(typeof args.command_path === 'string' ? args.command_path : undefined)];
  }
}
const labels: Record<string, string> = Object.fromEntries([
  ['id', 'Resource ID'],
  ['name', 'Name'],
  ['location', 'Location'],
  ['type', 'Resource type'],
  ['resourceGroup', 'Resource group'],
  ['state', 'State'],
  ['tenantId', 'Tenant ID'],
  ['isDefault', 'Default subscription'],
  ['vmSize', 'VM size'],
  ['powerState', 'Power state'],
  ['provisioningState', 'Provisioning state'],
  ['osType', 'OS type'],
]);
/** Domain data only; xcsh owns layout, command quoting, themes and lifecycle. */
export function presentTool<T extends { name: string; label?: string }>(tool: T, p: PresentationAPI) {
  const prefix = (args: Record<string, unknown>, command?: string[]): Section[] => {
    const scope = Object.fromEntries(
      Object.entries(args).filter(([key]) =>
        [
          'action',
          'name',
          'tag',
          'subscriptionId',
          'resourceGroup',
          'vmName',
          'subscription',
          'subscriptions',
          'resource_group',
          'resource_type',
          'first',
          'skip',
          'max_events',
          'lookback_days',
          'include_power_state',
          'include_network_identifiers',
        ].includes(key),
      ),
    );
    if (
      ['az_account_show', 'az_group_list', 'az_resource_list', 'az_vm_list'].includes(tool.name) &&
      !Object.hasOwn(scope, 'subscription') &&
      !(tool.name === 'az_account_show' && args.action === 'list')
    )
      scope.subscription = 'Active Azure CLI subscription';
    return [
      ...(command ? [p.command(command)] : []),
      ...(Object.keys(scope).length ? [fields(scope, 'Requested scope')] : []),
    ];
  };
  return p.withPresentation(tool, {
    call: (input: unknown, options: Options) => {
      const args = record(input);
      const safe = Object.fromEntries(
        Object.entries(args).filter(([key]) => !['source', 'bootstrapRef', 'bootstrapRefs'].includes(key)),
      );
      const command = argv(tool.name, safe);
      const sections = prefix(safe, command ? sanitizeAzureArgv(command) : undefined);
      return {
        sections: options.expanded
          ? [
              ...sections,
              ...p.data(
                sanitizeAzureValue(
                  command ? Object.fromEntries(Object.entries(safe).filter(([key]) => key !== 'args')) : safe,
                ),
              ),
            ]
          : sections,
      };
    },
    result: (result: Result, options: Options, input: unknown) => {
      const args = record(input);
      const details = record(result.details);
      const command =
        Array.isArray(details.command) && details.command.every((part) => typeof part === 'string')
          ? (details.command as string[])
          : tool.name !== 'az_exec'
            ? argv(tool.name, args)
            : undefined;
      const base = prefix(args, command ? sanitizeAzureArgv(command) : undefined);
      const texts = result.content
        .filter((b) => b.type === 'text')
        .map((b) => ({
          kind: 'code' as const,
          title: result.isError ? 'Complete corrective guidance' : 'CLI evidence',
          text: sanitizeAzureText(b.text ?? ''),
        }));
      if (result.isError) {
        const ce = ceSummary(tool.name, details);
        return {
          summary: 'Azure operation failed',
          sections: [
            ...base,
            ...texts,
            ...(ce ?? []),
            ...(options.expanded ? p.data(details, 'Failure evidence') : []),
          ],
        };
      }
      if (Object.hasOwn(details, 'projection')) {
        return {
          expandedEvidence: 'provided' as const,
          sections: [
            ...base,
            fields({ Outcome: details.outcome, 'Projection applied': true }, 'Resource Graph'),
            ...p.data(details.projection, 'Projected result'),
            ...(options.expanded ? p.data(details.extension, 'Resource Graph extension') : []),
          ],
        };
      }
      const collection = (
        {
          az_account_show: 'subscriptions',
          az_group_list: 'resourceGroups',
          az_resource_list: 'resources',
          az_vm_list: 'vms',
          az_resource_graph_query: 'data',
          az_activity_log_list: 'events',
        } as Record<string, string>
      )[tool.name];
      if (collection && rowArray(details[collection])) {
        const rows = details[collection];
        const { [collection]: _rows, ...metadata } = details;
        const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
        const section =
          tool.name === 'az_account_show' && args.action !== 'list' && rows.length === 1
            ? fields(rows[0], 'Subscription identity')
            : {
                ...p.table(
                  rows,
                  keys.map((key) => ({ key, label: labels[key] ?? key })),
                  collection,
                ),
                previewRows: 12,
              };
        return {
          expandedEvidence: 'provided' as const,
          summary: rows.length === 0 ? 'Azure returned no matching records' : `Azure returned ${rows.length} record(s)`,
          warnings: [
            ...(details.outcome === 'partial_scope'
              ? ['Some subscription scopes were inaccessible; results do not cover all requested scopes.']
              : []),
            ...(details.truncated === true
              ? [
                  tool.name === 'az_resource_graph_query'
                    ? 'More results are available. Use the page token or offset to continue.'
                    : 'The requested limit was reached. Narrow the scope or time window for complete coverage.',
                ]
              : []),
          ],
          sections: [
            ...base,
            fields({ 'Returned rows': rows.length }, 'Results'),
            section,
            fields(
              Object.fromEntries(
                Object.entries(metadata).filter(([key]) =>
                  [
                    'outcome',
                    'count',
                    'totalRecords',
                    'truncated',
                    'skipToken',
                    'inaccessibleScopeCount',
                    'coverage',
                    'scopeEvidence',
                  ].includes(key),
                ),
              ),
              'Coverage and pagination',
            ),
            ...(options.expanded
              ? p.data(
                  Object.fromEntries(
                    Object.entries(metadata).filter(
                      ([key]) =>
                        ![
                          'outcome',
                          'count',
                          'totalRecords',
                          'truncated',
                          'skipToken',
                          'inaccessibleScopeCount',
                          'coverage',
                          'scopeEvidence',
                        ].includes(key),
                    ),
                  ),
                  'Metadata',
                )
              : []),
          ],
        };
      }
      const ce = ceSummary(tool.name, details);
      if (ce)
        return {
          expandedEvidence: 'provided' as const,
          sections: [...base, ...(options.expanded ? p.data(details, 'Complete safe CE evidence') : ce)],
        };
      if (
        tool.name === 'az_exec' &&
        typeof details.fullOutput === 'string' &&
        (details.modelPreviewTruncated === true || result.content.some((block) => block.text === details.fullOutput))
      ) {
        const { fullOutput, stderr, command: _command, ...metadata } = details;
        let output: unknown;
        try {
          output = JSON.parse(fullOutput);
        } catch {
          output = undefined;
        }
        const outputText =
          typeof stderr === 'string' ? [{ kind: 'code' as const, title: 'CLI warnings', text: stderr }] : [];
        const preview = result.content.find((block) => block.type === 'text')?.text ?? '';
        const evidence =
          output === undefined
            ? [{ kind: 'code' as const, title: 'Complete CLI output', text: fullOutput }]
            : p.data(output, 'Complete CLI result');
        const summary = Array.isArray(output)
          ? `Azure CLI returned ${output.length} record(s)`
          : fullOutput.trim()
            ? 'Azure CLI returned a result'
            : 'Azure CLI returned no output';
        return {
          summary,
          expandedEvidence: 'provided' as const,
          sections: [
            ...base,
            ...(options.expanded
              ? [...evidence, ...outputText, ...p.data(metadata, 'Metadata')]
              : output !== undefined && Array.isArray(output) && output.length > 0
                ? p.data(output.slice(0, 12), 'Result preview')
                : [{ kind: 'code' as const, title: 'Result preview', text: preview.slice(0, 1_000) }]),
          ],
          warnings: [
            ...(typeof stderr === 'string' ? ['Azure CLI issued warnings. Expand for details.'] : []),
            ...(details.modelPreviewTruncated
              ? ['Model preview was truncated; complete CLI output is available.']
              : []),
          ],
        };
      }
      if (tool.name === 'az_help' && texts.some((b) => /^(?:Group|Command|Arguments|Examples|usage:)/m.test(b.text)))
        return { expandedEvidence: 'provided' as const, sections: [...base, ...texts] };
      return { sections: [...base, ...texts] };
    },
  });
}
