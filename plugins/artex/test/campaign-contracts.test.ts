import { expect, test } from 'bun:test';
import { mapContract, validateContractSources } from '../src/campaign-contracts';

const host = 'artex-uat-r20261211a.bankexample.com';

test('httpbin Swagger 2 maps operations and path parameters under its XC prefix', () => {
  const mapped = mapContract(
    {
      swagger: '2.0',
      info: { title: 'httpbin', version: '1' },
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
