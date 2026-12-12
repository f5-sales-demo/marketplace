import { expect, test } from 'bun:test';
import { ArtexClient, ArtexError, DEFAULT_ARTEX_URL, resolveCredentials } from '../src/client';
import { at } from './helpers';

interface Call {
  url: string;
  init: RequestInit;
}

function recorder(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const call = { url, init: init ?? {} };
    calls.push(call);
    return handler(call);
  };
  return { calls, fetchImpl };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('the documented local URL is the default', () => {
  expect(resolveCredentials({}).url).toBe(DEFAULT_ARTEX_URL);
  expect(resolveCredentials({ ARTEX_URL: 'http://artex.lab:9000/' }).url).toBe('http://artex.lab:9000');
});

test('a login is cached and reused across requests', async () => {
  const { calls, fetchImpl } = recorder((call) =>
    call.url.endsWith('/api/auth/login') ? json({ token: 't1' }) : json({ enabled: true, exchanges: [] }),
  );
  const client = new ArtexClient({ url: 'http://artex', password: 'secret' }, { fetchImpl });
  await client.traffic('example.com');
  await client.traffic('example.com');
  expect(calls.filter((call) => call.url.endsWith('/api/auth/login'))).toHaveLength(1);
  const login = at(calls, 0);
  expect(JSON.parse(String(login.init.body))).toEqual({ username: 'ARTEX', password: 'secret' });
  for (const call of calls.slice(1)) {
    expect((call.init.headers as Record<string, string>).authorization).toBe('Bearer t1');
  }
});

test('ARTEX_TOKEN skips the login call', async () => {
  const { calls, fetchImpl } = recorder(() => json({ enabled: true, exchanges: [] }));
  const client = new ArtexClient({ url: 'http://artex', token: 'preset' }, { fetchImpl });
  await client.traffic('example.com');
  expect(calls).toHaveLength(1);
  expect((at(calls, 0).init.headers as Record<string, string>).authorization).toBe('Bearer preset');
});

test('one 401 re-authenticates and retries once', async () => {
  let logins = 0;
  let trafficCalls = 0;
  const { fetchImpl } = recorder((call) => {
    if (call.url.endsWith('/api/auth/login')) {
      logins += 1;
      return json({ token: `t${logins}` });
    }
    trafficCalls += 1;
    if (trafficCalls === 1) return json({ message: 'token is invalid or expired' }, 401);
    return json({ enabled: true, exchanges: [] });
  });
  const client = new ArtexClient({ url: 'http://artex', password: 'secret' }, { fetchImpl });
  await client.traffic('example.com');
  expect(logins).toBe(2);
  expect(trafficCalls).toBe(2);
});

test('a second 401 surfaces as an error instead of looping', async () => {
  const { fetchImpl } = recorder((call) =>
    call.url.endsWith('/api/auth/login') ? json({ token: 't' }) : json({ message: 'nope' }, 401),
  );
  const client = new ArtexClient({ url: 'http://artex', password: 'secret' }, { fetchImpl });
  await expect(client.traffic('example.com')).rejects.toThrow(/401/);
});

test('errors carry the service message', async () => {
  const { fetchImpl } = recorder(() => json({ message: 'task not found' }, 404));
  const client = new ArtexClient({ url: 'http://artex', token: 't' }, { fetchImpl });
  const failure = client.task('7');
  await expect(failure).rejects.toBeInstanceOf(ArtexError);
  await expect(failure).rejects.toThrow('task not found');
});

test('a missing password explains both accepted credentials', async () => {
  const client = new ArtexClient({ url: 'http://artex' }, { fetchImpl: async () => json({}) });
  await expect(client.traffic('example.com')).rejects.toThrow(/ARTEX_PASSWORD.*ARTEX_TOKEN/);
});

test('an HTTP custom tool call always uses the recording proxy', async () => {
  const { calls, fetchImpl } = recorder(() =>
    json({ is_error: false, output: JSON.stringify({ body: 'Request Rejected', status: 403 }) }),
  );
  const client = new ArtexClient({ url: 'http://artex', token: 't' }, { fetchImpl });
  const observation = await client.testHttp({ method: 'GET', url: 'https://example.com/?q=1' });
  expect(observation.status).toBe(403);
  expect(observation.body).toBe('Request Rejected');
  expect(observation.failed).toBe(false);
  const body = JSON.parse(String(at(calls, 0).init.body)) as { kind: string; exec: Record<string, unknown> };
  expect(body.kind).toBe('http');
  expect(body.exec.use_recording_proxy).toBe(true);
  expect(body.exec.url).toBe('https://example.com/?q=1');
});

test('a truncated envelope still yields its status', async () => {
  const truncated = `{"body":"{\\"args\\": {}, \\"data\\": \\"${'A'.repeat(400)}`;
  const { fetchImpl } = recorder(() =>
    json({ is_error: false, output: truncated.replace('"body"', '"status":200,"body"') }),
  );
  const client = new ArtexClient({ url: 'http://artex', token: 't' }, { fetchImpl });
  const observation = await client.testHttp({ method: 'POST', url: 'https://example.com/httpbin/anything' });
  expect(observation.status).toBe(200);
  expect(observation.failed).toBe(false);
});

test('a failed custom tool call is marked failed and keeps its message', async () => {
  const { fetchImpl } = recorder(() => json({ is_error: true, output: 'request failed: dial tcp timeout' }));
  const client = new ArtexClient({ url: 'http://artex', token: 't' }, { fetchImpl });
  const observation = await client.testHttp({ method: 'GET', url: 'https://example.com/' });
  expect(observation.failed).toBe(true);
  expect(observation.status).toBeUndefined();
  expect(observation.error).toContain('dial tcp timeout');
});

test('an authenticated health probe asks the service for its version', async () => {
  const { calls, fetchImpl } = recorder((call) =>
    call.url.endsWith('/api/auth/login') ? json({ token: 't1' }) : json({ ok: true, version: 'dev' }),
  );
  const client = new ArtexClient({ url: 'http://artex', password: 'secret' }, { fetchImpl });
  await client.health();
  expect((at(calls, 0).init.headers as Record<string, string> | undefined)?.authorization).toBeUndefined();
  await client.login();
  const health = await client.health();
  expect(health.version).toBe('dev');
  expect((at(calls, 2).init.headers as Record<string, string>).authorization).toBe('Bearer t1');
});
