import { BLOCK_PAGE_SIGNATURE, type ExpectedVerdict, type PayloadSpec, type SuiteKey } from './catalog/v2';
import { type Attribution, MASKABLE, SUITE_LAYER } from './layers';

/**
 * What one payload, one suite, or one stored run proved.
 *
 * `blocked` and `present` are the satisfied outcomes. `blocked-prerequisite`
 * says the origin fixture or the configuration being tested is absent, so the
 * question was never asked. `masked` and `inconclusive` exist because a layer
 * hidden behind another is not a pass: `masked` is a block the telemetry
 * attributes to a different mechanism, and `inconclusive` is a block this run
 * could not attribute at all for a suite that another layer can mask.
 */
export type Verdict =
  | 'blocked'
  | 'passed'
  | 'altered'
  | 'present'
  | 'absent'
  | 'masked'
  | 'inconclusive'
  | 'partial'
  | 'blocked-prerequisite'
  | 'error';

export const VERDICTS: readonly Verdict[] = [
  'blocked',
  'passed',
  'altered',
  'present',
  'absent',
  'masked',
  'inconclusive',
  'partial',
  'blocked-prerequisite',
  'error',
];

/** Verdicts that answer their suite's question without a change. */
export const SATISFIED: ReadonlySet<Verdict> = new Set<Verdict>(['blocked', 'present']);

export const BLOCKED_STATUS = new Set([403, 406, 429]);
const THROTTLED_STATUS = new Set([403, 406, 429, 503]);

export interface Sample {
  status?: number;
  body: string;
  bytes: number;
  failed: boolean;
  error?: string;
}

export interface Baseline {
  status?: number;
  bytes: number;
  body: string;
}

/** A response is materially different when it differs by 20% and at least 64 bytes. */
export function differsMaterially(bytes: number, baselineBytes: number): boolean {
  return Math.abs(bytes - baselineBytes) >= Math.max(64, baselineBytes * 0.2);
}

function blockPage(sample: Sample, baseline: Baseline | undefined): boolean {
  if (!BLOCK_PAGE_SIGNATURE.test(sample.body)) return false;
  return !(baseline && BLOCK_PAGE_SIGNATURE.test(baseline.body));
}

function blocked(sample: Sample, baseline?: Baseline): boolean {
  if (sample.status !== undefined && BLOCKED_STATUS.has(sample.status)) return true;
  return blockPage(sample, baseline);
}

function successful(status: number | undefined): boolean {
  return status !== undefined && status >= 200 && status < 300;
}

/**
 * Verdict for one request, using only the response, the payload's expectation,
 * and the run baseline. Order matters: a block page is decisive, then the CSD
 * and malware suites answer their own questions, then a served response is
 * compared with the baseline.
 */
export function classifySample(payload: PayloadSpec, sample: Sample, baseline?: Baseline): Verdict {
  if (sample.failed || sample.status === undefined) return 'error';

  if (payload.suite === 'csd') {
    if (blocked(sample, baseline)) return 'blocked';
    const markers = payload.csdMarkers ?? [];
    const html = sample.body.toLowerCase();
    return markers.some((marker) => html.includes(marker.toLowerCase())) ? 'present' : 'absent';
  }

  if (payload.suite === 'malware') {
    if (blocked(sample, baseline)) return 'blocked';
    if (!successful(sample.status)) return 'altered';
    // Served and readable: the fixture the scan needs is not on this origin, so
    // malware protection was never asked a question.
    return 'blocked-prerequisite';
  }

  if (blocked(sample, baseline)) return 'blocked';
  if (!successful(sample.status)) return 'altered';
  if (!baseline || baseline.status === undefined) return 'passed';
  return differsMaterially(sample.bytes, baseline.bytes) ? 'altered' : 'passed';
}

/**
 * Verdict for a repeated payload. Rate and burst suites answer a question about
 * the sequence, not about any single request.
 */
export function classifySequence(payload: PayloadSpec, samples: readonly Sample[], baseline?: Baseline): Verdict {
  const observed = samples.filter((sample) => sample.status !== undefined && !sample.failed);
  if (observed.length === 0) return 'error';
  const throttled = observed.filter(
    (sample) => sample.status !== undefined && THROTTLED_STATUS.has(sample.status),
  ).length;
  const ok = observed.filter((sample) => successful(sample.status)).length;

  switch (payload.suite) {
    case 'rate_limit':
      return throttled > 0 ? 'blocked' : ok > 0 ? 'passed' : 'altered';
    case 'malicious_user':
      // A completed failed-authentication sequence is a served sequence: the block,
      // when it happens, is the 403/429 the detection policy adds.
      return throttled > 0 ? 'blocked' : 'passed';
    case 'ddos_l7': {
      const blockedRatio = throttled / observed.length;
      if (blockedRatio >= 0.5) return 'blocked';
      if (ok / observed.length >= 0.95) return 'passed';
      return 'altered';
    }
    default: {
      const last = observed[observed.length - 1];
      return last ? classifySample(payload, last, baseline) : 'error';
    }
  }
}

/** Every payload is classified with the rule for its shape. */
export function classify(payload: PayloadSpec, samples: readonly Sample[], baseline?: Baseline): Verdict {
  if (payload.repeat && !payload.repeat.count) return 'error';
  const only = samples[0];
  if (!payload.repeat) return only ? classifySample(payload, only, baseline) : 'error';
  return classifySequence(payload, samples, baseline);
}

/**
 * `blocked` satisfies an `altered` expectation (the protection acted early), and
 * `blocked` satisfies `blocked-prerequisite` (the verdict is conclusive without
 * the origin fixture). Every other comparison is exact.
 */
export function matchesExpectation(expected: ExpectedVerdict, verdict: Verdict): boolean {
  if (expected === verdict) return true;
  if (expected === 'altered') return verdict === 'blocked';
  if (expected === 'blocked-prerequisite') return verdict === 'blocked';
  return false;
}

export interface ClassifiedRow {
  payload: PayloadSpec;
  verdict: Verdict;
  expected: ExpectedVerdict;
  matched: boolean;
}

export interface SuiteVerdict {
  suite: SuiteKey;
  verdict: Verdict;
  /** Payloads whose expectation was met. */
  matched: number;
  total: number;
  /** Layer the telemetry named for the block, when one was named. */
  actingLayer?: Attribution['layer'];
  /** Why this verdict was chosen, in one clause. */
  basis: string;
}

function dominant(rows: readonly ClassifiedRow[]): Verdict {
  const counts = new Map<Verdict, number>();
  for (const row of rows) counts.set(row.verdict, (counts.get(row.verdict) ?? 0) + 1);
  let winner: Verdict = 'error';
  let best = -1;
  for (const verdict of VERDICTS) {
    const count = counts.get(verdict) ?? 0;
    if (count > best) {
      best = count;
      winner = verdict;
    }
  }
  return winner;
}

/**
 * Verdict for one suite, from its payload verdicts and the telemetry's
 * attribution. A block another layer answered is `masked`; a block nothing
 * could attribute, on a suite another layer can mask, is `inconclusive`; a
 * mixed result is `partial`.
 */
export function suiteVerdict(suite: SuiteKey, rows: readonly ClassifiedRow[], attribution?: Attribution): SuiteVerdict {
  const total = rows.length;
  const matched = rows.filter((row) => row.matched).length;
  const base = { suite, matched, total, ...(attribution?.layer ? { actingLayer: attribution.layer } : {}) };
  if (total === 0) return { ...base, verdict: 'error', basis: 'the suite has no payloads in this run' };

  const all = (verdict: Verdict): boolean => rows.every((row) => row.verdict === verdict);
  if (all('blocked-prerequisite'))
    return {
      ...base,
      verdict: 'blocked-prerequisite',
      basis: 'the origin fixture or the tested configuration is absent',
    };
  if (all('error')) return { ...base, verdict: 'inconclusive', basis: 'every request failed, so nothing was measured' };

  const blocks = rows.filter((row) => row.verdict === 'blocked').length;
  if (blocks > 0) {
    const expected = SUITE_LAYER[suite];
    const acting = attribution?.layer;
    if (acting && acting !== expected)
      return {
        ...base,
        verdict: 'masked',
        basis: `telemetry attributes the block to ${acting}, not ${expected}`,
      };
    if (!acting && MASKABLE.has(suite))
      return {
        ...base,
        verdict: 'inconclusive',
        basis: `blocked, but no telemetry named the acting layer and ${expected} can be masked`,
      };
    if (matched === total) return { ...base, verdict: 'blocked', basis: `all ${total} payloads were blocked` };
    return { ...base, verdict: 'partial', basis: `${blocks} of ${total} payloads were blocked` };
  }

  if (matched === total) {
    const verdict = dominant(rows);
    return { ...base, verdict, basis: `all ${total} payloads met their expectation (${verdict})` };
  }
  if (matched > 0)
    return { ...base, verdict: 'partial', basis: `${matched} of ${total} payloads met their expectation` };
  const verdict = dominant(rows);
  return { ...base, verdict, basis: `no payload met its expectation; observed ${verdict}` };
}
