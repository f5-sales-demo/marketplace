/** Map authoritative application contracts to the paths actually served by an XC load balancer. */
import type { FetchLike } from './client';

export interface ContractSource {
  url: string;
  prefix: string;
}
export interface MappedContract {
  openapi: string;
  info: Record<string, unknown>;
  servers: { url: string }[];
  paths: Record<string, Record<string, OpenApiOperation>>;
  components?: Record<string, unknown>;
}

export interface OpenApiOperation {
  parameters?: Record<string, unknown>[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: unknown }> };
  responses?: Record<string, unknown>;
  [key: string]: unknown;
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function validateContractSources(host: string, sources: readonly ContractSource[]): void {
  if (sources.length === 0) throw new Error('API enforcement needs an authoritative contract');
  const seen = new Set<string>();
  for (const source of sources) {
    const url = new URL(source.url);
    if (
      url.protocol !== 'https:' ||
      url.hostname.toLowerCase() !== host.toLowerCase() ||
      url.port ||
      url.username ||
      url.password
    )
      throw new Error(`contract ${source.url} must use HTTPS on the exact campaign host`);
    if (!/^\/[a-z0-9][a-z0-9/-]*$/i.test(source.prefix) || source.prefix.endsWith('/'))
      throw new Error(`invalid contract prefix ${source.prefix}`);
    if (seen.has(source.prefix)) throw new Error(`duplicate contract prefix ${source.prefix}`);
    seen.add(source.prefix);
  }
}

function convertParameter(value: unknown): Record<string, unknown> {
  const parameter = object(value);
  const { type, format, items, collectionFormat, ...rest } = parameter;
  return {
    ...rest,
    schema: {
      ...(typeof type === 'string' ? { type } : {}),
      ...(format ? { format } : {}),
      ...(items ? { items } : {}),
    },
    ...(collectionFormat ? { style: collectionFormat === 'multi' ? 'form' : 'simple' } : {}),
  };
}

function convertSwaggerOperation(raw: unknown): OpenApiOperation {
  const operation = structuredClone(object(raw)) as OpenApiOperation;
  const parameters = Array.isArray(operation.parameters) ? operation.parameters : [];
  const ordinary = parameters
    .filter((value: unknown) => !['body', 'formData'].includes(String(object(value).in ?? '')))
    .map(convertParameter);
  const body = parameters.find((value: unknown) => object(value).in === 'body');
  const form = parameters.filter((value: unknown) => object(value).in === 'formData');
  if (ordinary.length) operation.parameters = ordinary;
  else delete operation.parameters;
  if (body) {
    const parameter = object(body);
    operation.requestBody = {
      required: parameter.required === true,
      content: { 'application/json': { schema: parameter.schema ?? {} } },
    };
  } else if (form.length) {
    operation.requestBody = {
      content: {
        'application/x-www-form-urlencoded': {
          schema: {
            type: 'object',
            properties: Object.fromEntries(
              form.map((value: unknown) => {
                const param = object(value);
                return [String(param.name), { type: param.type ?? 'string' }];
              }),
            ),
            required: form
              .filter((value: unknown) => object(value).required === true)
              .map((value: unknown) => object(value).name),
          },
        },
      },
    };
  }
  for (const response of Object.values(object(operation.responses))) {
    const entry = object(response);
    if (entry.schema) {
      entry.content = { 'application/json': { schema: entry.schema } };
      delete entry.schema;
    }
  }
  delete operation.consumes;
  delete operation.produces;
  delete operation.schemes;
  return operation;
}

export function mapContract(raw: unknown, host: string, prefix: string): MappedContract {
  const source = object(raw);
  const swagger2 = source.swagger === '2.0';
  if (!swagger2 && !(typeof source.openapi === 'string' && /^3\./.test(source.openapi)))
    throw new Error('contract must be Swagger 2.0 or OpenAPI 3.x');
  const rawPaths = object(source.paths);
  const paths: MappedContract['paths'] = {};
  let operations = 0;
  for (const [path, value] of Object.entries(rawPaths)) {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error(`invalid contract path ${path}`);
    const mappedPath = `${prefix}${path === '/' ? '' : path}`;
    const mapped: Record<string, OpenApiOperation> = {};
    for (const [key, operation] of Object.entries(object(value))) {
      if (!METHODS.has(key)) continue;
      mapped[key] = swagger2
        ? convertSwaggerOperation(operation)
        : (structuredClone(object(operation)) as OpenApiOperation);
      if (!mapped[key].responses || Object.keys(object(mapped[key].responses)).length === 0)
        throw new Error(`${key.toUpperCase()} ${mappedPath} has no responses`);
      operations += 1;
    }
    if (Object.keys(mapped).length) paths[mappedPath] = mapped;
  }
  if (!operations) throw new Error('contract has no operations');
  const info = object(source.info);
  if (typeof info.title !== 'string' || typeof info.version !== 'string')
    throw new Error('contract info needs title and version');
  const result: MappedContract = {
    openapi: swagger2 ? '3.0.3' : String(source.openapi),
    info: structuredClone(info),
    servers: [{ url: `https://${host}` }],
    paths,
  };
  if (!swagger2 && source.components) result.components = structuredClone(object(source.components));
  return result;
}

export async function loadMappedContracts(
  host: string,
  sources: readonly ContractSource[],
  fetchImpl: FetchLike = fetch,
): Promise<MappedContract[]> {
  validateContractSources(host, sources);
  const documents: MappedContract[] = [];
  for (const source of sources) {
    const response = await fetchImpl(source.url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`contract ${source.url} returned HTTP ${response.status}`);
    const raw = await response.json();
    documents.push(mapContract(raw, host, source.prefix));
  }
  return documents;
}
