import { expect, test } from 'bun:test';
import {
  fetchCapturedContract,
  loadMappedContracts,
  mapContract,
  validateContractSources,
} from '../src/campaign-contracts';
import { ArtexClient } from '../src/client';

const host = 'artex-uat-r20261211a.bankexample.com';

test('httpbin Swagger 2 maps operations and path parameters under its XC prefix', () => {
  const mapped = mapContract(
    {
      swagger: '2.0',
      info: { title: 'httpbin', version: '1', contact: { email: 'lab@example.com', responsibleDeveloper: 'discard' } },
      host: 'httpbin.org',
      basePath: '/',
      paths: {
        '/anything/{id}': {
          post: {
            parameters: [
              { name: 'id', in: 'path', required: true, type: 'string' },
              { name: 'value', in: 'formData', type: 'string' },
            ],
            responses: { 200: { description: 'OK' } },
          },
        },
      },
    },
    host,
    '/httpbin',
  );
  expect(mapped.servers).toEqual([{ url: `https://${host}` }]);
  expect(mapped.paths['/httpbin/anything/{id}']?.post?.parameters).toEqual([
    { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
  ]);
  expect(mapped.paths['/httpbin/anything/{id}']?.post?.requestBody).toBeDefined();
  expect(JSON.stringify(mapped)).not.toContain('httpbin.org');
  expect(mapped.info.contact).toEqual({ email: 'lab@example.com' });
});

test('OpenAPI 3 paths map without dropping schemas', () => {
  const mapped = mapContract(
    {
      openapi: '3.0.1',
      info: { title: 'VAmPI', version: '1' },
      servers: [{ url: '' }],
      paths: {
        '/books/v1': {
          post: {
            requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
            responses: { 201: { description: 'created' } },
          },
        },
      },
    },
    host,
    '/vampi',
  );
  expect(mapped.paths['/vampi/books/v1']?.post?.requestBody?.content?.['application/json']?.schema).toEqual({
    type: 'object',
  });
});

test('Swagger 2 normalization keeps declared defaults and fills only missing path parameters', () => {
  const mapped = mapContract(
    {
      swagger: '2.0',
      info: { title: 'lab', version: '1' },
      paths: {
        '/absolute-redirect/{n}': {
          get: {
            parameters: [{ in: 'path', name: 'n', type: 'int', default: 1 }],
            responses: { 200: { description: 'OK' } },
          },
        },
        '/anything/{slug}': { get: { responses: { 200: { description: 'OK' } } } },
      },
    },
    host,
    '/httpbin',
  );
  expect(mapped.paths['/httpbin/absolute-redirect/{n}']?.get?.parameters?.[0]).toEqual({
    in: 'path',
    name: 'n',
    required: true,
    schema: { type: 'integer', default: 1 },
  });
  expect(mapped.paths['/httpbin/anything/{slug}']?.get?.parameters).toEqual([
    { in: 'path', name: 'slug', required: true, schema: { type: 'string' } },
  ]);
});

test('contract sources must be on the exact campaign host with distinct prefixes', () => {
  expect(() => validateContractSources(host, [{ url: 'https://other.example/spec.json', prefix: '/httpbin' }])).toThrow(
    'campaign host',
  );
  expect(() =>
    validateContractSources(host, [
      { url: `https://${host}/one`, prefix: '/vampi' },
      { url: `https://${host}/two`, prefix: '/vampi' },
    ]),
  ).toThrow('duplicate');
  expect(() => mapContract({ openapi: '3.0.1', info: {}, paths: {} }, host, '/vampi')).toThrow('no operations');
});

test('a 41 KB contract is recovered from the recorded exchange after the ARTEX tool display clips it', async () => {
  const url = `https://${host}/httpbin/spec.json`;
  const original = JSON.stringify({
    swagger: '2.0',
    info: { title: 'httpbin', version: '1' },
    paths: { '/anything': { get: { description: 'a'.repeat(41_000), responses: { 200: { description: 'OK' } } } } },
  });
  let recorded = false;
  const client = new ArtexClient(
    { url: 'http://artex.example', token: 'private' },
    {
      fetchImpl: async (input) => {
        const path = new URL(input).pathname;
        if (path === '/api/traffic')
          return new Response(
            JSON.stringify({
              enabled: true,
              exchanges: recorded
                ? [
                    {
                      id: 'new-record',
                      ts: new Date().toISOString(),
                      host,
                      method: 'GET',
                      url,
                      status: 200,
                      content_type: 'application/json',
                      resp_len: original.length,
                    },
                  ]
                : [],
              total: recorded ? 1 : 0,
              count: recorded ? 1 : 0,
            }),
          );
        if (path === '/api/tools/custom/test') {
          recorded = true;
          return new Response(JSON.stringify({ output: `{"status":200,"body":"${original.slice(0, 30_000)}` }));
        }
        if (path === '/api/traffic/exchange')
          return new Response(
            JSON.stringify({ req: '', resp: `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${original}` }),
          );
        throw new Error(`unexpected route ${path}`);
      },
    },
  );
  const mapped = await loadMappedContracts(host, [{ url, prefix: '/httpbin' }], (input) =>
    fetchCapturedContract(client, input),
  );
  expect(original.length).toBeGreaterThan(40_000);
  expect(mapped[0]?.paths['/httpbin/anything']?.get?.description).toHaveLength(41_000);
  expect(recorded).toBe(true);
});

test('contract proposal refuses absent ARTEX capture', async () => {
  const client = new ArtexClient(
    { url: 'http://artex.example', token: 'private' },
    {
      fetchImpl: async () => new Response(JSON.stringify({ enabled: false, exchanges: [], total: 0, count: 0 })),
    },
  );
  await expect(fetchCapturedContract(client, `https://${host}/httpbin/spec.json`)).rejects.toThrow('capture is off');
});
