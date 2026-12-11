import type { PayloadRun, RunResult } from './run';
import type { TelemetryResult } from './telemetry';
import type { Verdict } from './verify';

const VERDICT_ORDER: readonly Verdict[] = [
  'blocked',
  'altered',
  'passed',
  'present',
  'absent',
  'origin-fixture-required',
  'error',
];

export function verdictCounts(rows: readonly PayloadRun[]): Record<Verdict, number> {
  const counts = Object.fromEntries(VERDICT_ORDER.map((verdict) => [verdict, 0])) as Record<Verdict, number>;
  for (const row of rows) counts[row.verdict] += 1;
  return counts;
}

function countsLine(rows: readonly PayloadRun[]): string {
  const counts = verdictCounts(rows);
  const parts = VERDICT_ORDER.filter((verdict) => counts[verdict] > 0).map(
    (verdict) => `${verdict} ${counts[verdict]}`,
  );
  return parts.length ? parts.join(' · ') : 'no verdicts';
}

function statusText(row: PayloadRun): string {
  if (row.statuses.length === 0) return 'no response';
  if (row.statuses.length === 1) return String(row.statuses[0]);
  const counts = new Map<number, number>();
  for (const sample of row.samples) {
    if (sample.status === undefined) continue;
    counts.set(sample.status, (counts.get(sample.status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left - right)
    .map(([status, count]) => `${status}×${count}`)
    .join(', ');
}

function rowLine(row: PayloadRun): string {
  const match = row.matched ? 'yes' : 'no';
  const exchanges = row.exchangeIds?.length ?? (row.exchangeId ? 1 : 0);
  const evidence = exchanges > 1 ? ` · exchanges ${exchanges}` : row.exchangeId ? ` · exchange ${row.exchangeId}` : '';
  return `| \`${row.payload.id}\` | ${row.payload.attackClass} | ${statusText(row)} | ${row.verdict} | ${row.expected} | ${match} | ${row.bytes}${evidence} |`;
}

function table(rows: readonly PayloadRun[]): string[] {
  const lines = [
    '| Payload | Attack class | HTTP | Verdict | Expected | Match | Bytes |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) lines.push(rowLine(row));
  return lines;
}

function telemetryLines(telemetry: TelemetryResult, host: string): string[] {
  const lines = ['', `## XC telemetry (access logs, domain \`${host}\`)`];
  if (!telemetry.available) {
    lines.push(
      '',
      `XC telemetry unavailable: ${telemetry.reason ?? 'unknown reason'}. This report is ARTEX evidence only; it does not show XC-side handling.`,
    );
    return lines;
  }
  lines.push(
    '',
    `Namespace \`${telemetry.namespace}\` · window ${telemetry.window.start} to ${telemetry.window.end} · matched ${telemetry.sampled} of ${telemetry.scanned} scanned records${
      telemetry.totalHits ? ` (window total ${telemetry.totalHits})` : ''
    }.`,
  );
  if (telemetry.scanned === 0) {
    lines.push(
      '',
      'No records were in the window yet. Access logs arrive about a minute after the request; re-read this window shortly after the run.',
    );
  }
  const codes = Object.entries(telemetry.codes);
  if (codes.length === 0) {
    lines.push('', 'No response codes could be read from the sampled records.');
  } else {
    lines.push('', '| Response code | Records |', '| --- | --- |');
    for (const [code, count] of codes.sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true }),
    ))
      lines.push(`| ${code} | ${count} |`);
  }
  const reasons = Object.entries(telemetry.reasons);
  if (reasons.length > 0) {
    lines.push('', '| Response detail | Records |', '| --- | --- |');
    for (const [reason, count] of reasons.sort(([left], [right]) => left.localeCompare(right)))
      lines.push(`| ${reason} | ${count} |`);
  }
  if (telemetry.undecoded > 0)
    lines.push('', `${telemetry.undecoded} sampled records carried no readable response code.`);
  if (telemetry.suspicious) {
    if (telemetry.suspicious.available) {
      lines.push(
        '',
        `Suspicious-user logs: ${telemetry.suspicious.sampled} record(s)${
          telemetry.suspicious.totalHits ? `, total hits ${telemetry.suspicious.totalHits}` : ''
        }.`,
      );
    } else {
      lines.push('', `Suspicious-user logs unavailable: ${telemetry.suspicious.reason ?? 'unknown reason'}.`);
    }
  }
  return lines;
}

function trafficLine(result: RunResult): string {
  if (!result.traffic.available) {
    return `Traffic binding: unavailable (${result.traffic.reason ?? 'unknown reason'}).`;
  }
  return `Traffic binding: ${result.traffic.bound} of ${result.requestCount} requests matched to recorded exchanges (${result.traffic.recorded} recorded for this host).`;
}

/** Markdown report for one verification run. */
export function renderReport(result: RunResult): string {
  const matched = result.rows.filter((row) => row.matched).length;
  const lines = [
    `# ARTEX verification — ${result.host}`,
    '',
    `Catalog v${result.catalogVersion} · suites ${result.suites.join(', ')} · ${result.rows.length} payloads, ${result.requestCount} requests · ${result.durationMs} ms`,
    '',
    `Baseline: HTTP ${result.baseline.status ?? 'no response'}, ${result.baseline.bytes} bytes.`,
    `Verdicts: ${countsLine(result.rows)}. Expectations met: ${matched}/${result.rows.length}.`,
    '',
    ...table(result.rows),
    '',
    trafficLine(result),
  ];
  if (result.telemetry) lines.push(...telemetryLines(result.telemetry, result.host));
  else lines.push('', 'XC telemetry: not requested.');
  lines.push('', `ARTEX: ${result.artexUrl}`);
  const notes = result.rows.filter((row) => row.note);
  if (notes.length) {
    lines.push('', '## Payload notes');
    for (const row of notes) lines.push(`- \`${row.payload.id}\`: ${row.note}`);
  }
  return lines.join('\n');
}
