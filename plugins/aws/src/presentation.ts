import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { awsArgvEvidence, sanitizeAwsOutput, sanitizeAwsValue } from './aws/evidence';
import { ceSummary } from './presentation/ce';
import { toolArgv } from './presentation/command';

type Section = ReturnType<PresentationAPI['data']>[number];
type Result = { content: readonly { type: string; text?: string }[]; details?: unknown; isError?: boolean };
type Options = { expanded: boolean; isPartial: boolean };
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const texts = (result: Result) =>
  result.content.filter((b) => b.type === 'text').map((b) => sanitizeAwsOutput(b.text ?? ''));
const literal = (text: string, title: string): Section => ({ kind: 'code', title, text });
const fields = (values: Record<string, unknown>, title: string): Section => ({
  kind: 'fields',
  title,
  values,
  previewFields: 'all',
});
const rows = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every((v) => v !== null && typeof v === 'object' && !Array.isArray(v));
const columns = {
  instances: [
    { key: 'instanceId', label: 'Instance ID' },
    { key: 'name', label: 'Name' },
    { key: 'state', label: 'State' },
    { key: 'type', label: 'Instance type' },
    { key: 'az', label: 'Availability zone' },
    { key: 'privateIp', label: 'Private IP' },
    { key: 'publicIp', label: 'Public IP' },
  ],
  buckets: [
    { key: 'name', label: 'Bucket' },
    { key: 'creationDate', label: 'Creation date' },
  ],
  objects: [
    { key: 'key', label: 'Object key' },
    { key: 'size', label: 'Size (bytes)', align: 'right' as const },
    { key: 'lastModified', label: 'Last modified' },
  ],
};

/** Domain data only; xcsh owns commands, previews, layout, theme and lifecycle. */
export function presentTool<T extends { name: string; label?: string }>(tool: T, p: PresentationAPI) {
  const scope = (args: Record<string, unknown>, details: Record<string, unknown> = {}) =>
    fields(
      {
        ...(details.accountId ? { Account: details.accountId } : {}),
        Profile:
          details.profile ??
          (typeof args.profile === 'string' && !/^ *$/.test(args.profile) ? args.profile : 'Existing CLI context'),
        Region: details.region ?? args.region ?? 'Existing CLI context',
        ...(args.target !== undefined ? { Target: args.target } : {}),
        ...(args.instanceIds !== undefined ? { 'Instance IDs': args.instanceIds } : {}),
        ...(args.filters !== undefined ? { Filters: args.filters } : {}),
      },
      'Scope',
    );
  return p.withPresentation(tool, {
    call: (input: unknown, options: Options) => {
      const args = record(input);
      const argv = toolArgv(tool.name, args);
      // Do not expose cloud-init source or bootstrap material in call presentation.
      const safeArgs = Object.fromEntries(
        Object.entries(args).filter(([key]) => !['source', 'bootstrapRef', 'bootstrapRefs'].includes(key)),
      );
      if (Array.isArray(safeArgs.args) && safeArgs.args.every((arg) => typeof arg === 'string'))
        safeArgs.args = awsArgvEvidence(safeArgs.args).command;
      const data = record(sanitizeAwsValue(safeArgs));
      return {
        sections: options.expanded
          ? p.data(data)
          : [...(argv ? [p.command(awsArgvEvidence(argv).command)] : []), scope(data)],
      };
    },
    result: (result: Result, options: Options, input: unknown) => {
      const args = record(sanitizeAwsValue(input));
      const details = record(sanitizeAwsValue(result.details));
      const argv =
        Array.isArray(details.command) && details.command.every((arg) => typeof arg === 'string')
          ? details.command
          : toolArgv(tool.name, record(input));
      const prefix: Section[] = [
        ...(argv ? [p.command(awsArgvEvidence(argv).command)] : []),
        scope(args, record(details.scope)),
      ];
      const evidence = () => [
        ...(typeof details.fullOutput === 'string' && details.fullOutput
          ? [literal(details.fullOutput, 'Complete CLI output')]
          : []),
        ...(typeof details.stderr === 'string' && details.stderr ? [literal(details.stderr, 'CLI diagnostics')] : []),
      ];
      const warnings = [
        ...(options.isPartial || details.partial ? ['AWS returned partial results or a diagnostic.'] : []),
        ...(details.modelPreviewTruncated
          ? ['Model preview was truncated; this view includes the complete CLI result.']
          : []),
      ];
      if (result.isError)
        return {
          summary: 'AWS operation failed',
          sections: [
            ...prefix,
            ...texts(result).map((t) => literal(t, 'Complete corrective guidance')),
            ...(options.expanded ? evidence() : []),
          ],
          warnings,
        };
      if (tool.name === 'aws_sts_whoami' && Object.keys(record(details.identity)).length) {
        const { identity, fullOutput: _output, stderr: _stderr, ...metadata } = details;
        return {
          expandedEvidence: 'provided' as const,
          warnings,
          sections: [
            ...prefix,
            fields(record(identity), 'Caller identity'),
            ...(options.expanded ? [...p.data(metadata, 'Metadata'), ...evidence()] : []),
          ],
        };
      }
      const collection =
        tool.name === 'aws_ec2_describe_instances'
          ? 'instances'
          : tool.name === 'aws_s3_ls'
            ? args.target
              ? 'objects'
              : 'buckets'
            : undefined;
      if (collection && rows(details[collection])) {
        const data = details[collection];
        const declared = columns[collection];
        const known = new Set(declared.map((c) => c.key));
        const extra = [...new Set(data.flatMap((row) => Object.keys(row)))].filter((key) => !known.has(key));
        const section = {
          ...p.table(data, [...declared, ...extra.map((key) => ({ key, label: key }))], collection),
          previewRows: 12,
        };
        const { [collection]: _data, fullOutput: _output, stderr: _stderr, ...metadata } = details;
        return {
          expandedEvidence: 'provided' as const,
          warnings,
          sections: [
            ...prefix,
            fields({ 'Returned rows': data.length }, 'Results'),
            section,
            ...(options.expanded ? [...p.data(metadata, 'Metadata'), ...evidence()] : []),
          ],
        };
      }
      if (tool.name === 'aws_help' && /^(?:USAGE|DESCRIPTION|OPTIONS|AWS)/m.test(texts(result).join('\n'))) {
        return {
          expandedEvidence: 'provided' as const,
          sections: [...prefix, ...texts(result).map((t) => literal(t, 'Complete AWS CLI help'))],
        };
      }
      if (tool.name === 'aws_exec' && typeof details.fullOutput === 'string') {
        const output = details.fullOutput;
        let data: Section[];
        try {
          data = p.data(JSON.parse(output), 'CLI result');
        } catch {
          data = output ? [literal(output, 'Complete CLI output')] : [fields({ Output: 'No output' }, 'Result')];
        }
        return {
          expandedEvidence: 'provided' as const,
          sections: [
            ...prefix,
            ...data,
            ...(options.expanded && typeof details.stderr === 'string' && details.stderr
              ? [literal(details.stderr, 'CLI diagnostics')]
              : []),
          ],
          warnings,
        };
      }
      // Multi-command CE tools preserve their domain-authored summary and safe evidence.
      const ce = ceSummary(tool.name, details);
      if (ce)
        return {
          expandedEvidence: 'provided' as const,
          sections: [
            ...prefix,
            ...(options.expanded ? p.data(details, 'Domain evidence') : ce),
            ...texts(result).map((t) => literal(t, 'AWS Customer Edge summary')),
          ],
        };
      return { sections: [...prefix, ...texts(result).map((t) => literal(t, 'CLI evidence'))] };
    },
  });
}
