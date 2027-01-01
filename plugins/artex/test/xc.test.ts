import { expect, test } from 'bun:test';
import type { FetchLike } from '../src/client';
import {
  type LoadBalancerCandidate,
  matchLoadBalancers,
  resolveLoadBalancer,
  XcClient,
  XcError,
  xcContext,
} from '../src/xc';

function settings(values: Record<string, string>) {
  return { get: (key: string) => (key === 'bash.environment' ? values : undefined) };
}

function objectFetch(objects: Record<string, unknown>): FetchLike {
  return async (input) => {
    const url = new URL(input);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 5)
      return new Response(JSON.stringify({ items: Object.keys(objects).map((name) => ({ name })) }));
    const name = parts[parts.length - 1] ?? '';
    const found = objects[name];
    return found
      ? new Response(JSON.stringify(found))
      : new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
  };
}

test('the applied context wins over the process environment', () => {
  const context = xcContext({
    settings: settings({
      XCSH_API_URL: 'https://context.example.com',
      XCSH_API_TOKEN: 'context-token',
      XCSH_NAMESPACE: 'context-ns',
      XCSH_LOGIN_PROFILE: 'applied-profile',
    }),
    environment: {
      XCSH_API_URL: 'https://environment.example.com',
      XCSH_API_TOKEN: 'environment-token',
      XCSH_LOGIN_PROFILE: 'environment-profile',
    },
  });
  expect(context.apiUrl).toBe('https://context.example.com');
  expect(context.token).toBe('context-token');
  expect(context.namespace).toBe('context-ns');
  expect(context.loginProfile).toBe('applied-profile');
  expect(context.source).toBe('context');
});

test('a value the context does not set falls back to the environment', () => {
  const context = xcContext({
    settings: settings({ XCSH_API_TOKEN: 'context-token' }),
    environment: {
      XCSH_API_URL: 'https://environment.example.com',
      XCSH_NAMESPACE: 'from-env',
      XCSH_API_TOKEN: 'environment-token',
    },
  });
  expect(context.apiUrl).toBe('https://environment.example.com');
  expect(context.token).toBe('context-token');
  expect(context.namespace).toBe('from-env');
  expect(context.source).toBe('context+environment');
});

test('an unset API base is refused instead of guessed', () => {
  expect(() =>
    xcContext({ settings: settings({}), environment: { XCSH_API_URL: '', XCSH_API_TOKEN: '', XCSH_NAMESPACE: '' } }),
  ).toThrow(/XCSH_API_URL is not configured/);
});

test('a domain matches one load balancer exactly, ignoring port and case', () => {
  const candidates: LoadBalancerCandidate[] = [
    { name: 'lb-a', namespace: 'ns', domains: ['Artex.Example.com'] },
    { name: 'lb-b', namespace: 'ns', domains: ['other.example.com'] },
    { name: 'lb-c', namespace: 'ns', domains: ['artex.example.com.evil.test'] },
  ];
  expect(matchLoadBalancers(candidates, 'artex.example.com:443').map((entry) => entry.name)).toEqual(['lb-a']);
});

test('zero matches is a refusal that names the candidates', async () => {
  const client = new XcClient(
    { apiUrl: 'https://tenant.example.com', token: 'token', namespace: 'ns', source: 'context' },
    {
      fetchImpl: objectFetch({
        'lb-a': { metadata: { name: 'lb-a' }, spec: { domains: ['a.example.com'] } },
      }),
    },
  );
  const error = await resolveLoadBalancer({ client, namespace: 'ns', host: 'z.example.com' }).catch(
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(XcError);
  expect((error as Error).message).toContain('no HTTP load balancer in namespace ns serves z.example.com');
  expect((error as Error).message).toContain('lb-a (a.example.com)');
});

test('more than one match is a refusal, not a choice', async () => {
  const client = new XcClient(
    { apiUrl: 'https://tenant.example.com', token: 'token', namespace: 'ns', source: 'context' },
    {
      fetchImpl: objectFetch({
        'lb-a': { metadata: { name: 'lb-a' }, spec: { domains: ['artex.example.com'] } },
        'lb-b': { metadata: { name: 'lb-b' }, spec: { domains: ['artex.example.com', 'b.example.com'] } },
      }),
    },
  );
  const error = await resolveLoadBalancer({ client, namespace: 'ns', host: 'artex.example.com' }).catch(
    (failure: unknown) => failure,
  );
  expect((error as Error).message).toContain('2 HTTP load balancers in namespace ns serve artex.example.com');
  expect((error as Error).message).toContain('refusing to guess');
});

test('one match resolves with its uid and served spec', async () => {
  const client = new XcClient(
    { apiUrl: 'https://tenant.example.com', token: 'token', namespace: 'ns', source: 'context' },
    {
      fetchImpl: objectFetch({
        'lb-a': {
          metadata: { name: 'lb-a' },
          spec: { domains: ['artex.example.com'] },
          system_metadata: { uid: 'uid-1' },
        },
      }),
    },
  );
  const resolved = await resolveLoadBalancer({ client, namespace: 'ns', host: 'https://artex.example.com/' });
  expect(resolved.name).toBe('lb-a');
  expect(resolved.uid).toBe('uid-1');
  expect(resolved.object.spec).toEqual({ domains: ['artex.example.com'] });
});
