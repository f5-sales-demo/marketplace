import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';

type Options = { expanded: boolean; isPartial: boolean };
type Section = ReturnType<PresentationAPI['data']>[number];
type Result = { content: readonly { type: string; text?: string }[]; details?: unknown; isError?: boolean };

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => record(row) === row) : [];

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

function reportSections(details: Record<string, unknown>, p: PresentationAPI) {
  const runRows = rows(details.rows).map((row) => {
    const payload = record(row.payload);
    const statuses = Array.isArray(row.statuses) ? row.statuses.join(', ') : '';
    return {
      payload: text(payload.id) ?? '',
      class: text(payload.attackClass) ?? '',
      http: statuses,
      verdict: text(row.verdict) ?? '',
      expected: text(row.expected) ?? '',
      match: row.matched === true ? 'yes' : 'no',
      bytes: typeof row.bytes === 'number' ? row.bytes : 0,
    };
  });
  const counts = rows(details.rows).reduce<Record<string, number>>((totals, row) => {
    const verdict = text(row.verdict);
    if (verdict) totals[verdict] = (totals[verdict] ?? 0) + 1;
    return totals;
  }, {});
  const matched = rows(details.rows).filter((row) => row.matched === true).length;
  const baseline = record(details.baseline);
  const scope = {
    ...(text(details.runId) ? { run: text(details.runId) } : {}),
    ...(text(details.host) ? { host: text(details.host) } : {}),
    ...(Array.isArray(details.suites) ? { suites: (details.suites as unknown[]).join(', ') } : {}),
    ...(typeof details.requestCount === 'number' ? { requests: details.requestCount } : {}),
    ...(typeof baseline.status === 'number' ? { baseline: `HTTP ${baseline.status}, ${baseline.bytes} bytes` } : {}),
    ...(rows(details.rows).length ? { expectations: `${matched}/${rows(details.rows).length} met` } : {}),
    ...Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right))),
  };
  const suiteRows = rows(details.suiteVerdicts).map((verdict) => ({
    suite: text(verdict.suite) ?? '',
    verdict: text(verdict.verdict) ?? '',
    payloads: `${typeof verdict.matched === 'number' ? verdict.matched : 0}/${
      typeof verdict.total === 'number' ? verdict.total : 0
    }`,
    layer: text(verdict.actingLayer) ?? 'unattributed',
    basis: text(verdict.basis) ?? '',
  }));
  const sections: Section[] = [p.fields(scope, 'Verification')];
  const apiEvidence = record(details.apiEnforcementEvidence);
  if (Object.keys(apiEvidence).length)
    sections.push(
      p.fields(
        {
          path: text(apiEvidence.path),
          result: `HTTP ${apiEvidence.responseCode}`,
          XC: `${apiEvidence.responseDetail} / ${apiEvidence.requestStatus}`,
          request: text(apiEvidence.xcRequestId),
        },
        'API enforcement proof',
      ),
    );
  if (suiteRows.length)
    sections.push({
      ...p.table(
        suiteRows,
        [{ key: 'suite' }, { key: 'verdict' }, { key: 'payloads' }, { key: 'layer' }, { key: 'basis' }],
        'Suite verdicts',
      ),
      previewRows: 8,
    });
  if (runRows.length)
    sections.push({
      ...p.table(
        runRows,
        [
          { key: 'payload' },
          { key: 'class' },
          { key: 'http' },
          { key: 'verdict' },
          { key: 'expected' },
          { key: 'match' },
          { key: 'bytes', align: 'right' as const },
        ],
        'Payload verdicts',
      ),
      previewRows: 12,
    });
  const telemetry = record(details.telemetry);
  if (Object.keys(telemetry).length) {
    const codes = Object.entries(record(telemetry.codes)).map(([code, count]) => ({ code, records: count }));
    const reasons = Object.entries(record(telemetry.reasons)).map(([reason, count]) => ({ reason, records: count }));
    sections.push(
      p.fields(
        {
          available: telemetry.available === true ? 'yes' : 'no',
          ...(text(telemetry.reason) ? { reason: text(telemetry.reason) } : {}),
          ...(text(telemetry.namespace) ? { namespace: text(telemetry.namespace) } : {}),
          scanned: telemetry.scanned ?? 0,
          matched: telemetry.sampled ?? 0,
        },
        'XC telemetry',
      ),
    );
    if (codes.length)
      sections.push(p.table(codes, [{ key: 'code' }, { key: 'records', align: 'right' as const }], 'Response codes'));
    if (reasons.length)
      sections.push(
        p.table(reasons, [{ key: 'reason' }, { key: 'records', align: 'right' as const }], 'Response details'),
      );
  }
  return sections;
}

/** Domain data only; the runtime owns framing, quoting, themes, pagination and timers. */
export function presentTool<T extends { name: string; label?: string }>(tool: T, p: PresentationAPI) {
  const fragments = (result: Result) =>
    result.content
      .filter((block) => block.type === 'text')
      .map((block) => ({
        kind: 'code' as const,
        title: result.isError ? 'Complete corrective guidance' : 'Complete output',
        text: block.text ?? '',
      }));

  return p.withPresentation(tool, {
    call: (input: unknown, options: Options) => {
      const scope = Object.fromEntries(
        Object.entries(record(input)).filter(([, value]) => value !== undefined && typeof value !== 'object'),
      );
      return {
        summary: tool.label ?? tool.name,
        sections: [
          ...(Object.keys(scope).length ? [p.fields(scope, 'Requested scope')] : []),
          ...(options.expanded ? p.data(input, 'Complete request') : []),
        ],
      };
    },
    result: (result: Result, _options: Options) => {
      const summary = tool.label ?? tool.name;
      const details = record(result.details);
      if (result.isError || !text(details.tool)) return { summary, sections: fragments(result) };
      const view = fragments(result);
      return {
        summary,
        expandedEvidence: 'provided' as const,
        sections: [...reportSections(details, p), ...view],
      };
    },
  });
}
