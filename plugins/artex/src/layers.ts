// Which XC layer acted on a request. A verdict only proves that *something*
// rejected the traffic; attribution says which mechanism did it. Without that,
// a layer hidden behind another (the WAF in front of malware scanning, bot
// defense in front of malicious-user detection) is scored as passing.

import type { SuiteKey } from './catalog/v2';

export const LAYERS = ['waf', 'api', 'bot', 'rate_limit', 'ddos_l7', 'csd', 'malicious_user', 'malware'] as const;

export type Layer = (typeof LAYERS)[number];

/** The layer that must act for a suite's expectation to be met. */
export const SUITE_LAYER: Record<SuiteKey, Layer> = {
  waf: 'waf',
  api: 'api',
  bot: 'bot',
  rate_limit: 'rate_limit',
  ddos_l7: 'ddos_l7',
  csd: 'csd',
  malicious_user: 'malicious_user',
  malware: 'malware',
};

/**
 * Suites whose traffic another layer can answer first. For these, a block with
 * no attribution is not evidence of the suite's own mechanism.
 */
export const MASKABLE: ReadonlySet<SuiteKey> = new Set<SuiteKey>(['malware', 'malicious_user', 'api']);

/** Layer each suite is expected to answer for itself, spelled for a report. */
export function suiteLayer(suite: SuiteKey): Layer {
  return SUITE_LAYER[suite];
}

/**
 * Response-detail tokens and security-event types that name a layer. Order
 * matters: the more specific token is read first, so `blocked_by_bot_defense`
 * is bot defense rather than a WAF block, and `blocked_by_malware_protection`
 * is malware scanning rather than the WAF block page it produces.
 */
const LAYER_PATTERNS: readonly (readonly [RegExp, Layer])[] = [
  [/malicious[_-]?user|\bmud\b/, 'malicious_user'],
  [/malware/, 'malware'],
  [/bot/, 'bot'],
  [/rate[_-]?limit/, 'rate_limit'],
  [/\bddos\b/, 'ddos_l7'],
  [/client[_-]?side|\bcsd\b/, 'csd'],
  [/waf|app[_-]?firewall/, 'waf'],
  [/\bapi\b/, 'api'],
];

/** The layer a telemetry token names, when it names one. */
export function layerFromText(text: string): Layer | undefined {
  const value = text.toLowerCase();
  for (const [pattern, layer] of LAYER_PATTERNS) if (pattern.test(value)) return layer;
  return undefined;
}

export interface LayerHistogram {
  [layer: string]: number;
}

/** Layer counts for a response-detail or event-type histogram. */
export function layerHistogram(counts: Record<string, number>): LayerHistogram {
  const histogram: LayerHistogram = {};
  for (const [token, count] of Object.entries(counts)) {
    const layer = layerFromText(token);
    if (!layer) continue;
    histogram[layer] = (histogram[layer] ?? 0) + count;
  }
  return histogram;
}

export type AttributionSource = 'access-log' | 'security-event' | 'none';

export interface Attribution {
  /** Layer that acted, when the telemetry names one. */
  layer?: Layer;
  source: AttributionSource;
  /** The token the layer was read from, for the report. */
  evidence?: string;
  /** Every layer the telemetry named, so a report can show the overlap. */
  seen: LayerHistogram;
}

/**
 * Attribute a block to a layer from the telemetry the run already collected.
 * Access-log response details are read first because they cover every request;
 * security-event types are the fallback when the log has no detail token.
 */
export function attributeLayer(input: {
  reasons?: Record<string, number>;
  events?: Record<string, number>;
}): Attribution {
  const seen = layerHistogram({ ...(input.reasons ?? {}), ...(input.events ?? {}) });
  const best = (counts: Record<string, number>): { token: string; layer: Layer; count: number } | undefined => {
    let winner: { token: string; layer: Layer; count: number } | undefined;
    for (const [token, count] of Object.entries(counts)) {
      const layer = layerFromText(token);
      if (!layer) continue;
      if (!winner || count > winner.count) winner = { token, layer, count };
    }
    return winner;
  };
  const fromReasons = best(input.reasons ?? {});
  if (fromReasons) return { layer: fromReasons.layer, source: 'access-log', evidence: fromReasons.token, seen };
  const fromEvents = best(input.events ?? {});
  if (fromEvents) return { layer: fromEvents.layer, source: 'security-event', evidence: fromEvents.token, seen };
  return { source: 'none', seen };
}
