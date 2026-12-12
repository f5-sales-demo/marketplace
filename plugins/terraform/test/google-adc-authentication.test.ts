import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { authenticateGoogleAdc, openGoogleAdcComputeReader } from '../src/google-adc-authentication';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const credential = {
  type: 'authorized_user',
  client_id: 'synthetic-client',
  client_secret: 'synthetic-secret',
  refresh_token: 'synthetic-refresh',
  quota_project_id: 'example-project',
};
const info = {
  email: 'principal@example.com',
  verified_email: true,
  audience: credential.client_id,
  issued_to: credential.client_id,
  expires_in: 3599,
  scope: 'https://www.googleapis.com/auth/cloud-platform',
};
const request = () => ({
  credentialBytes: Buffer.from(JSON.stringify(credential)),
  project: 'example-project',
  accountSha256: hash(info.email),
  audienceSha256: hash(credential.client_id),
  assertOriginal: async () => {},
});
test('HTTP authentication status is retained without copying a token-bearing response or URL', async () => {
  const failure = (async (_url: string | URL | Request, _options?: RequestInit) =>
    Response.json({ error: 'synthetic-access must remain private' }, { status: 429 })) as typeof fetch;
  const error = await authenticateGoogleAdc(request(), undefined, failure).catch((value) => value);
  expect(error.status).toBe(429);
  expect(error.message).toBe('Google ADC authentication HTTP request failed');
  expect(error.message).not.toContain('synthetic-access');
});
test('HTTP status identifies the failing fixed authentication stage without a token or URL', async () => {
  for (const [index, stage] of ['refresh', 'inspection', 'project'].entries()) {
    let calls = 0;
    const fetcher = (async (_url: string | URL | Request, _options?: RequestInit) => {
      const current = calls++;
      if (current === index) return Response.json({}, { status: 429 });
      return Response.json(
        current === 0 ? { access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 3599 } : info,
      );
    }) as typeof fetch;
    const error = await authenticateGoogleAdc(request(), undefined, fetcher).catch((value) => value);
    expect(error.status).toBe(429);
    expect(error.code).toBe(`google_adc_${stage}_http_failed`);
    expect(error.message).toBe('Google ADC authentication HTTP request failed');
    expect(JSON.stringify(error)).not.toContain('synthetic-access');
    expect(JSON.stringify(error)).not.toContain('https://');
    expect(calls).toBe(index + 1);
  }
});

test('HTTP failure and independent original-input failure both remain attributed', async () => {
  const failure = (async (_url: string | URL | Request, _options?: RequestInit) =>
    Response.json({}, { status: 401 })) as typeof fetch;
  let checks = 0;
  const error = await authenticateGoogleAdc(
    {
      ...request(),
      assertOriginal: async () => {
        if (++checks > 1) throw new Error('private original input changed');
      },
    },
    undefined,
    failure,
  ).catch((value) => value);
  expect(error).toBeInstanceOf(AggregateError);
  expect(error.errors[0].status).toBe(401);
  expect(error.errors[1].message).toBe('Original Google ADC authentication inputs changed');
});
function network(
  tokenInfo = info,
  refresh: Record<string, unknown> = { access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 3599 },
) {
  const calls: Array<{ url: string; options?: RequestInit }> = [];
  const fetcher = (async (url: string | URL | Request, options?: RequestInit) => {
    calls.push({ url: String(url), options });
    return Response.json(
      calls.length === 1
        ? refresh
        : calls.length === 2
          ? tokenInfo
          : { projectId: 'example-project', lifecycleState: 'ACTIVE' },
    );
  }) as typeof fetch;
  return { calls, fetcher };
}
test('real authentication mapping binds refresh, documented token inspection and project access without returning tokens', async () => {
  const n = network();
  let guards = 0;
  const receipt = await authenticateGoogleAdc(
    {
      ...request(),
      assertOriginal: async () => {
        guards++;
      },
    },
    undefined,
    n.fetcher,
  );
  expect(n.calls.map((c) => new URL(c.url).pathname)).toEqual([
    '/token',
    '/oauth2/v2/tokeninfo',
    '/v1/projects/example-project',
  ]);
  expect(n.calls[1].options?.method).toBe('POST');
  expect(n.calls.map((call) => new Headers(call.options?.headers).get('x-goog-user-project'))).toEqual([
    null,
    null,
    credential.quota_project_id,
  ]);
  expect(new URL(n.calls[1].url).searchParams.get('access_token')).toBe('synthetic-access');
  expect(n.calls.every((c) => c.options?.redirect === 'error')).toBe(true);
  expect(receipt.accountSha256).toBe(hash(info.email));
  expect(receipt.audienceSha256).toBe(hash(credential.client_id));
  expect(receipt.expiresNoEarlierThan - Date.now()).toBeGreaterThan(360_000);
  expect(guards).toBeGreaterThanOrEqual(6);
  expect(JSON.stringify(receipt)).not.toContain('synthetic-access');
  expect(JSON.stringify(receipt)).not.toContain('synthetic-refresh');
});
test('fixed Compute reads carry only an explicitly admitted ADC quota project', async () => {
  for (const quotaProject of [credential.quota_project_id, undefined]) {
    const n = network();
    const reader = await openGoogleAdcComputeReader(
      { ...request(), credentialBytes: Buffer.from(JSON.stringify({ ...credential, quota_project_id: quotaProject })) },
      undefined,
      n.fetcher,
    );
    await reader.instance('us-central1-a', 'example-node');
    expect(n.calls.map((call) => new Headers(call.options?.headers).get('x-goog-user-project'))).toEqual([
      null,
      null,
      quotaProject ?? null,
      quotaProject ?? null,
    ]);
  }
});
test('Compute input refusal preserves the original cause and stops before the read', async () => {
  const n = network();
  const refusal = new Error('Original before callback retired');
  let retired = false;
  const reader = await openGoogleAdcComputeReader(
    {
      ...request(),
      assertOriginal: async () => {
        if (retired) throw refusal;
      },
    },
    undefined,
    n.fetcher,
  );
  retired = true;
  const error = await reader.instance('us-central1-a', 'example-node').catch((value) => value);
  expect(error.message).toBe('Original Google Compute reader inputs changed');
  expect(error.cause).toBe(refusal);
  expect(n.calls).toHaveLength(3);
});
test('wrong principal, unverified email, missing scope and foreign audience refuse before project reads', async () => {
  for (const change of [
    { email: 'foreign@example.com' },
    { verified_email: false },
    { scope: '' },
    { audience: 'foreign-client' },
    { issued_to: 'foreign-client' },
    { expires_in: 360 },
  ]) {
    const n = network({ ...info, ...change });
    await expect(authenticateGoogleAdc(request(), undefined, n.fetcher)).rejects.toThrow(
      'principal, scope, audience or lifetime',
    );
    expect(n.calls).toHaveLength(2);
  }
});
test('invalid refresh responses cannot obtain token inspection or a credential fallback', async () => {
  for (const change of [{ access_token: '' }, { token_type: 'foreign' }, { expires_in: 0 }, { expires_in: 7200 }]) {
    const n = network(info, { access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 3599, ...change });
    await expect(authenticateGoogleAdc(request(), undefined, n.fetcher)).rejects.toThrow('refresh response');
    expect(n.calls).toHaveLength(1);
  }
});
test('foreign credential mappings and endpoint injection are refused before network activity', async () => {
  for (const change of [
    { type: 'service_account' },
    { token_uri: 'https://foreign.invalid/token' },
    { universe_domain: 'foreign.invalid' },
    { quota_project_id: 'foreign-project' },
    { client_secret: 'line\nsecret' },
  ]) {
    const n = network();
    await expect(
      authenticateGoogleAdc(
        { ...request(), credentialBytes: Buffer.from(JSON.stringify({ ...credential, ...change })) },
        undefined,
        n.fetcher,
      ),
    ).rejects.toThrow('credential mapping');
    expect(n.calls).toHaveLength(0);
  }
});
test('original input failure stops subsequent requests and retains sanitized HTTP failures', async () => {
  const n = network();
  let checks = 0;
  await expect(
    authenticateGoogleAdc(
      {
        ...request(),
        assertOriginal: async () => {
          if (++checks > 1) throw new Error('private input changed');
        },
      },
      undefined,
      n.fetcher,
    ),
  ).rejects.toThrow('Original Google ADC authentication inputs changed');
  expect(n.calls).toHaveLength(1);
  const failure: typeof fetch = Object.assign(
    async (_url: string | URL | Request, _options?: RequestInit): Promise<Response> => {
      throw new Error('unsafe URL containing synthetic-access');
    },
    { preconnect: fetch.preconnect },
  );
  const error = await authenticateGoogleAdc(request(), undefined, failure).catch((value) => value);
  expect(error.message).toBe('Google ADC authentication transport failed');
  expect(error.message).not.toContain('synthetic-access');
});

test('duplicate credential identities refuse before authentication requests', async () => {
  const n = network();
  const raw = JSON.stringify(credential).replace('"client_id":', '"client_id":"synthetic-client","client_id":');
  await expect(
    authenticateGoogleAdc({ ...request(), credentialBytes: Buffer.from(raw) }, undefined, n.fetcher),
  ).rejects.toThrow();
  expect(n.calls).toHaveLength(0);
});

test('duplicate authenticated principal fields cannot reach project inspection', async () => {
  const n = network();
  const fetcher = (async (url: string | URL | Request, options?: RequestInit) => {
    const response = await n.fetcher(url, options);
    if (n.calls.length !== 2) return response;
    return new Response(JSON.stringify(info).replace('"email":', '"email":"principal@example.com","email":'));
  }) as typeof fetch;
  await expect(authenticateGoogleAdc(request(), undefined, fetcher)).rejects.toThrow();
  expect(n.calls).toHaveLength(2);
});

test('authentication requests use the actual Google SDK transport metadata while retaining original scopes', async () => {
  const n = network();
  await authenticateGoogleAdc(request(), undefined, n.fetcher);
  for (const call of n.calls) {
    const headers = new Headers(call.options?.headers);
    expect(headers.get('x-goog-api-client')).toContain('gl-node/');
    expect(headers.get('user-agent')).toContain('google-api-nodejs-client');
  }
});

test('original HTTP status and stream closure failure are retained without tokens or implicit retry', async () => {
  let calls = 0;
  const failedClose = (async (_url: string | URL | Request, _options?: RequestInit) => {
    calls++;
    return new Response(
      new ReadableStream({
        cancel() {
          throw new Error('private-source-close');
        },
      }),
      { status: 429 },
    );
  }) as typeof fetch;
  const error = await authenticateGoogleAdc(request(), undefined, failedClose).catch((value) => value);
  expect(error).toBeInstanceOf(AggregateError);
  expect(error.errors[0].status).toBe(429);
  expect(error.errors[1].message).toBe('Google ADC authentication stream closure failed');
  expect(String(error)).not.toContain('private-source-close');
  expect(calls).toBe(1);
});
test('authentication bounds streaming bytes before inspection and closes the original response', async () => {
  let calls = 0;
  let closed = false;
  const oversized = (async (_url: string | URL | Request, _options?: RequestInit) => {
    calls++;
    return new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(new Uint8Array(16384));
        },
        cancel() {
          closed = true;
        },
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  await expect(authenticateGoogleAdc(request(), undefined, oversized)).rejects.toThrow();
  expect(calls).toBe(1);
  expect(closed).toBe(true);
});

test('an unresolved authentication response closure cannot extend the owning deadline', async () => {
  const pending = (async (_url: string | URL | Request, _options?: RequestInit) =>
    new Response(
      new ReadableStream({
        cancel() {
          return new Promise<void>(() => {});
        },
      }),
      { status: 429 },
    )) as typeof fetch;
  const error = await authenticateGoogleAdc(request(), AbortSignal.timeout(10), pending).catch((value) => value);
  expect(error).toBeInstanceOf(AggregateError);
  const retained = error.errors.flatMap((value: Error) => (value instanceof AggregateError ? value.errors : [value]));
  expect(retained.some((value: { status?: number }) => value.status === 429)).toBe(true);
  expect(retained.some((value: Error) => value.message === 'Google ADC authentication stream closure failed')).toBe(
    true,
  );
});
