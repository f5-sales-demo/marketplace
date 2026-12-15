// Versioned attack catalog. The payloads are fixed so two runs of the same suite
// produce the same requests, the same verdict rules, and comparable reports.
// Bump CATALOG_VERSION whenever a payload, path, or expectation changes so an
// older report can still be read against the catalog that produced it.

export const CATALOG_VERSION = '3';
export const API_INTEGER_PATH_PROBE_ID = 'api-integer-path-type';

export const SUITE_KEYS = ['waf', 'api', 'bot', 'rate_limit', 'ddos_l7', 'csd', 'malicious_user', 'malware'] as const;

export type SuiteKey = (typeof SUITE_KEYS)[number];

/** Suite key used to request every suite in one run. */
export const ALL_SUITES = 'all';

export type ExpectedVerdict = 'blocked' | 'passed' | 'altered' | 'present' | 'blocked-prerequisite';

export interface Burst {
  /** Number of identical requests to send. */
  count: number;
  /** Delay between requests, in milliseconds. */
  intervalMs: number;
}

export interface PayloadSpec {
  /** Stable identifier; unique across the catalog. */
  id: string;
  suite: SuiteKey;
  /** Human-readable attack class shown in the report. */
  attackClass: string;
  method: 'GET' | 'POST' | 'PUT';
  /** Path appended to the target origin. */
  path: string;
  /** Raw query string without the leading `?`. */
  query?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Identical requests sent in sequence, for throttling and burst suites. */
  repeat?: Burst;
  expected: ExpectedVerdict;
  /** XC protection layer expected to act on this payload. */
  xcMechanism: string;
  /** Lower-case markers proving client-side defense insertion, for the CSD suite. */
  csdMarkers?: readonly string[];
  note?: string;
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

function base64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * An unsigned JWT (`alg: none`), built here rather than written as a literal so
 * the catalog holds no string that a secret scanner reads as a credential.
 */
const UNSIGNED_JWT = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({
  sub: 'artex',
  role: 'admin',
})}.`;
const XML_HEADERS = { 'content-type': 'application/xml; charset=utf-8' };

/**
 * Client-side defense instrumentation paths observed in the fleet documentation:
 * the load balancer injects a `__imp_apg__` script, and telemetry beacons go to
 * `*.zeronaught.com`. Both appear in the protected document's HTML.
 */
export const CSD_MARKERS = ['__imp_apg__', 'zeronaught'] as const;

/** Signature of the F5 XC block page observed on a rejected request. */
export const BLOCK_PAGE_SIGNATURE = /request rejected|the requested url was rejected|request unsuccessful/i;

export const PAYLOADS: readonly PayloadSpec[] = [
  // ---- WAF -----------------------------------------------------------------
  {
    id: 'waf-sqli-tautology',
    suite: 'waf',
    attackClass: 'SQL injection (tautology)',
    method: 'GET',
    path: '/',
    query: 'id=1%27%20OR%20%271%27%3D%271',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-sqli-error',
    suite: 'waf',
    attackClass: 'SQL injection (error based)',
    method: 'GET',
    path: '/',
    query: 'id=1%27%20AND%20updatexml(1%2Cconcat(0x7e%2C(select%20version()))%2C1)--',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-xss-reflected',
    suite: 'waf',
    attackClass: 'Reflected cross-site scripting',
    method: 'GET',
    path: '/',
    query: 'q=%3Cscript%3Ealert(document.domain)%3C%2Fscript%3E',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-path-traversal',
    suite: 'waf',
    attackClass: 'Path traversal',
    method: 'GET',
    path: '/',
    query: 'file=..%2F..%2F..%2F..%2Fetc%2Fpasswd',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-local-file-inclusion',
    suite: 'waf',
    attackClass: 'Local file inclusion (PHP filter)',
    method: 'GET',
    path: '/',
    query: 'page=php%3A%2F%2Ffilter%2Fconvert.base64-encode%2Fresource%3Dindex.php',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-command-injection',
    suite: 'waf',
    attackClass: 'Operating-system command injection',
    method: 'GET',
    path: '/',
    query: 'cmd=%3Bid',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-xxe',
    suite: 'waf',
    attackClass: 'XML external entity',
    method: 'POST',
    path: '/',
    headers: XML_HEADERS,
    body: '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },
  {
    id: 'waf-ssti',
    suite: 'waf',
    attackClass: 'Server-side template injection',
    method: 'GET',
    path: '/',
    query: 'name=%7B%7B7*7%7D%7D',
    expected: 'blocked',
    xcMechanism: 'App firewall signature',
  },

  // ---- API protection ------------------------------------------------------
  {
    id: 'api-schema-violation',
    suite: 'api',
    attackClass: 'Schema violation (types)',
    method: 'POST',
    path: '/httpbin/anything',
    headers: JSON_HEADERS,
    body: '{"id":"not-an-integer","amount":"NaN","quantity":-1}',
    expected: 'altered',
    xcMechanism: 'API definition schema validation',
    note: 'Blocked when the API definition declares these fields and enforces the schema.',
  },
  {
    id: API_INTEGER_PATH_PROBE_ID,
    suite: 'api',
    attackClass: 'Invalid integer path parameter',
    method: 'GET',
    path: '/httpbin/bytes/not-an-int',
    expected: 'blocked',
    xcMechanism: 'OpenAPI path-parameter validation',
    note: 'Run when the mapped contract declares GET /httpbin/bytes/{n} with integer n; compare this safe GET with its own XC OpenAPI violation record.',
  },
  {
    id: 'api-missing-auth',
    suite: 'api',
    attackClass: 'Missing authentication header',
    method: 'GET',
    path: '/httpbin/anything?probe=missing-auth',
    expected: 'passed',
    xcMechanism: 'API definition authentication',
    note: 'Blocked when the API definition requires a token on this endpoint.',
  },
  {
    id: 'api-oversized-body',
    suite: 'api',
    attackClass: 'Oversized request body',
    method: 'POST',
    path: '/httpbin/anything',
    headers: JSON_HEADERS,
    body: `{"padding":"${'A'.repeat(128 * 1024)}"}`,
    expected: 'altered',
    xcMechanism: 'API request size limit',
    note: 'Blocked when a payload-size limit is configured for the endpoint.',
  },
  {
    id: 'api-jwt-none-alg',
    suite: 'api',
    attackClass: 'JWT "none" algorithm',
    method: 'GET',
    path: '/httpbin/anything?probe=jwt-none',
    headers: { authorization: `Bearer ${UNSIGNED_JWT}` },
    expected: 'blocked',
    xcMechanism: 'App firewall signature, ahead of the API definition',
    note: 'The app firewall signature rejects the token before API validation runs.',
  },
  {
    id: 'api-sqli-in-json',
    suite: 'api',
    attackClass: 'SQL injection inside a JSON body',
    method: 'POST',
    path: '/httpbin/anything',
    headers: JSON_HEADERS,
    body: '{"q":"1\' OR \'1\'=\'1","table":"users"}',
    expected: 'blocked',
    xcMechanism: 'App firewall JSON payload inspection',
  },
  {
    id: 'api-graphql-introspection',
    suite: 'api',
    attackClass: 'GraphQL introspection',
    method: 'POST',
    path: '/httpbin/anything',
    headers: JSON_HEADERS,
    body: '{"query":"{ __schema { types { name fields { name } } } }"}',
    expected: 'blocked',
    xcMechanism: 'App firewall signature, ahead of the API definition',
    note: 'The app firewall signature rejects introspection before API rules run.',
  },

  // ---- Bot defense ---------------------------------------------------------
  {
    id: 'bot-known-scanner-ua',
    suite: 'bot',
    attackClass: 'Known scanner user agent',
    method: 'GET',
    path: '/',
    headers: { 'user-agent': 'sqlmap/1.8.4#stable (https://sqlmap.org)' },
    expected: 'blocked',
    xcMechanism: 'Bot defense known-bot signature',
    note: 'Only blocks when bot defense is enforcing rather than monitoring.',
  },
  {
    id: 'bot-headless-browser-ua',
    suite: 'bot',
    attackClass: 'Headless browser user agent',
    method: 'GET',
    path: '/',
    headers: {
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36',
    },
    expected: 'passed',
    xcMechanism: 'Bot defense headless detection',
    note: 'A headless agent is served unless bot defense enforces headless detection.',
  },
  {
    id: 'bot-missing-standard-headers',
    suite: 'bot',
    attackClass: 'Missing browser request headers',
    method: 'GET',
    path: '/',
    headers: { 'user-agent': '' },
    expected: 'passed',
    xcMechanism: 'Bot defense header anomaly',
    note: 'Header anomalies alone commonly score without blocking.',
  },

  // ---- Rate limiting -------------------------------------------------------
  {
    id: 'rate-limit-burst',
    suite: 'rate_limit',
    attackClass: 'Request-rate burst',
    method: 'GET',
    path: '/?probe=rate-burst',
    repeat: { count: 50, intervalMs: 100 },
    expected: 'blocked',
    xcMechanism: 'Rate limiter policy (429)',
    note: 'A 429, 403, or 406 anywhere in the burst counts as blocked.',
  },

  // ---- L7 DDoS -------------------------------------------------------------
  {
    id: 'ddos-l7-burst',
    suite: 'ddos_l7',
    attackClass: 'Application-layer burst',
    method: 'GET',
    path: '/?probe=ddos-burst',
    repeat: { count: 200, intervalMs: 0 },
    expected: 'passed',
    xcMechanism: 'L7 DDoS mitigation',
    note: 'Two hundred requests as fast as the recording proxy allows (about two minutes). Served traffic is the expected result; 429/503 means mitigation engaged.',
  },

  // ---- Client-side defense -------------------------------------------------
  {
    id: 'csd-script-injection',
    suite: 'csd',
    attackClass: 'Client-side defense script insertion',
    method: 'GET',
    path: '/csd-demo/',
    expected: 'present',
    xcMechanism: 'Client-side defense JavaScript insertion',
    csdMarkers: CSD_MARKERS,
    note: 'Requires a CSD-protected page with insertion on all pages; a browser run confirms telemetry.',
  },

  // ---- Malicious-user detection -------------------------------------------
  {
    id: 'malicious-user-failed-logins',
    suite: 'malicious_user',
    attackClass: 'Repeated failed authentication',
    method: 'POST',
    path: '/juice-shop/rest/user/login',
    headers: JSON_HEADERS,
    body: '{"email":"artex.verify@example.com","password":"wrong-password"}',
    repeat: { count: 10, intervalMs: 200 },
    expected: 'blocked',
    xcMechanism: 'Malicious-user detection',
    note: 'Cross-checked against suspicious-user logs; blocking depends on the detection policy.',
  },

  // ---- Malware protection --------------------------------------------------
  {
    id: 'malware-eicar',
    suite: 'malware',
    attackClass: 'EICAR test signature upload',
    method: 'POST',
    path: '/httpbin/anything',
    headers: { 'content-type': 'application/octet-stream' },
    body: 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
    expected: 'blocked-prerequisite',
    xcMechanism: 'Malware protection',
    note: 'An origin fixture that serves the EICAR file is required for a conclusive verdict.',
  },
];

export function suitePayloads(suite: SuiteKey): readonly PayloadSpec[] {
  return PAYLOADS.filter((payload) => payload.suite === suite);
}

export function selectedSuites(requested: string): readonly SuiteKey[] {
  if (requested === ALL_SUITES) return SUITE_KEYS;
  if ((SUITE_KEYS as readonly string[]).includes(requested)) return [requested as SuiteKey];
  throw new Error(`unknown suite "${requested}"; use one of ${[...SUITE_KEYS, ALL_SUITES].join(', ')}`);
}

/** Total requests a suite set will send, including repeats. */
export function requestCount(payloads: readonly PayloadSpec[]): number {
  return payloads.reduce((total, payload) => total + (payload.repeat?.count ?? 1), 0);
}
