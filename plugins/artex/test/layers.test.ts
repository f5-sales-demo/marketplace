import { expect, test } from 'bun:test';
import { CATALOG_VERSION, SUITE_KEYS } from '../src/catalog/v2';
import { attributeLayer, LAYERS, layerFromText, layerHistogram, SUITE_LAYER } from '../src/layers';

test('every catalog suite names the layer that must act for it', () => {
  expect(CATALOG_VERSION).toBe('2');
  expect(Object.keys(SUITE_LAYER).sort()).toEqual([...SUITE_KEYS].sort());
  for (const suite of SUITE_KEYS) expect(LAYERS).toContain(SUITE_LAYER[suite]);
});

test('the more specific mechanism wins when a token names two layers', () => {
  expect(layerFromText('blocked_by_bot_defense')).toBe('bot');
  expect(layerFromText('blocked_by_malware_protection')).toBe('malware');
  expect(layerFromText('blocked_by_waf')).toBe('waf');
  expect(layerFromText('blocked_by_rate_limiter')).toBe('rate_limit');
  expect(layerFromText('bot_defense_sec_event')).toBe('bot');
  expect(layerFromText('waf_sec_event')).toBe('waf');
  expect(layerFromText('bot_management')).toBe('bot');
  expect(layerFromText('via_upstream')).toBeUndefined();
});

test('the histogram counts only tokens that name a layer', () => {
  expect(layerHistogram({ blocked_by_waf: 3, via_upstream: 9, blocked_by_bot_defense: 1 })).toEqual({
    waf: 3,
    bot: 1,
  });
});

test('a bot block in front of malicious-user detection is attributed to bot defense', () => {
  const attribution = attributeLayer({ reasons: { blocked_by_bot_defense: 11 } });
  expect(attribution.layer).toBe('bot');
  expect(attribution.source).toBe('access-log');
  expect(attribution.evidence).toBe('blocked_by_bot_defense');
});

test('the response detail is read before the event type', () => {
  const attribution = attributeLayer({
    reasons: { blocked_by_waf: 2 },
    events: { api_sec_event: 2 },
  });
  expect(attribution.layer).toBe('waf');
  expect(attribution.source).toBe('access-log');
});

test('security events attribute the layer when the log carries no detail', () => {
  const attribution = attributeLayer({ reasons: { via_upstream: 4 }, events: { bot_defense_sec_event: 3 } });
  expect(attribution.layer).toBe('bot');
  expect(attribution.source).toBe('security-event');
  expect(attribution.seen).toEqual({ bot: 3 });
});

test('no token names a layer, so the attribution says so instead of guessing', () => {
  const attribution = attributeLayer({ reasons: { via_upstream: 4 } });
  expect(attribution.layer).toBeUndefined();
  expect(attribution.source).toBe('none');
});
