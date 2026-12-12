// A convergence probe is the smallest request set that answers "did the change
// take effect yet". It reuses the catalog payload the suite is built around, so
// the probe and the verification ask the same question.

import { PAYLOADS, type PayloadSpec, type SuiteKey } from './catalog/v2';
import type { ArtexClient } from './client';
import { type Baseline, classify, type Sample, type Verdict } from './verify';

/**
 * The payload that decides a suite. `ddos_l7` is absent: its signal needs the
 * full 200-request burst, so convergence is taken from the final verification.
 */
export const PROBE_PAYLOAD_IDS: Partial<Record<SuiteKey, string>> = {
  waf: 'waf-sqli-tautology',
  api: 'api-schema-violation',
  bot: 'bot-known-scanner-ua',
  rate_limit: 'rate-limit-burst',
  csd: 'csd-script-injection',
  malicious_user: 'malicious-user-failed-logins',
  malware: 'malware-eicar',
};

/** Suites with a probe payload, in catalog order. */
export function probeSuites(suites: readonly SuiteKey[]): SuiteKey[] {
  return suites.filter((suite) => PROBE_PAYLOAD_IDS[suite] !== undefined);
}

/** The probe payload for a suite, or undefined when the suite has none. */
export function probePayload(suite: SuiteKey): PayloadSpec | undefined {
  const id = PROBE_PAYLOAD_IDS[suite];
  if (!id) return undefined;
  const found = PAYLOADS.find((payload) => payload.id === id);
  if (!found) throw new Error(`probe payload ${id} is not in catalog v2`);
  return found;
}

/** The verdict a applied template must produce for its suite. */
export function targetVerdict(suite: SuiteKey): Verdict {
  return suite === 'csd' ? 'present' : 'blocked';
}

export function payloadUrl(origin: string, payload: PayloadSpec): string {
  const path = payload.path.startsWith('/') ? payload.path : `/${payload.path}`;
  return `${origin}${path}${payload.query ? `?${payload.query}` : ''}`;
}

export interface ProbeResult {
  suite: SuiteKey;
  payload: string;
  verdict: Verdict;
  /** True when the probe reached the verdict the suite's template aims for. */
  reached: boolean;
}

/**
 * Send the probe payload once (with its catalog repeats) and classify it
 * against a fresh baseline. No telemetry: convergence is a data-plane question.
 */
export async function probeSuite(input: {
  client: ArtexClient;
  origin: string;
  suite: SuiteKey;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ProbeResult | undefined> {
  const payload = probePayload(input.suite);
  if (!payload) return undefined;
  const sleep = input.sleep ?? ((ms: number) => (ms > 0 ? Bun.sleep(ms) : Promise.resolve()));

  const baselineObservation = await input.client.testHttp({
    method: 'GET',
    url: `${input.origin}/`,
    timeout_ms: 20_000,
  });
  const baseline: Baseline = {
    status: baselineObservation.status,
    bytes: Buffer.byteLength(baselineObservation.body, 'utf8'),
    body: baselineObservation.body,
  };

  const url = payloadUrl(input.origin, payload);
  const count = payload.repeat?.count ?? 1;
  const intervalMs = payload.repeat?.intervalMs ?? 0;
  const samples: Sample[] = [];
  for (let index = 0; index < count; index += 1) {
    const started = Date.now();
    const observation = await input.client.testHttp({
      method: payload.method,
      url,
      ...(payload.headers ? { headers: payload.headers } : {}),
      ...(payload.body === undefined ? {} : { body: payload.body }),
      timeout_ms: 20_000,
    });
    samples.push({
      status: observation.status,
      body: observation.body,
      bytes: Buffer.byteLength(observation.body, 'utf8'),
      failed: observation.failed,
      ...(observation.error ? { error: observation.error } : {}),
    });
    if (index < count - 1 && intervalMs > 0) await sleep(Math.max(0, intervalMs - (Date.now() - started)));
  }

  const verdict = classify(payload, samples, baseline);
  return { suite: input.suite, payload: payload.id, verdict, reached: verdict === targetVerdict(input.suite) };
}
