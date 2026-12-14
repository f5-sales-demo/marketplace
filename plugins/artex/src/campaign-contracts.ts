/** Map authoritative application contracts to the paths actually served by an XC load balancer. */
import type { ArtexClient, FetchLike } from './client';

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
  const schema = structuredClone(object(parameter.schema));
  if ('default' in rest) {
    schema.default = rest.default;
    delete rest.default;
  }
  const mappedType = type === 'int' ? 'integer' : type;
  if (typeof mappedType === 'string') schema.type = mappedType;
  if (format) schema.format = format;
  if (items) schema.items = items;
  if (!schema.type) schema.type = 'string';
  return {
    ...rest,
    ...(parameter.in === 'path' ? { required: true } : {}),
    schema,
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
                return [String(param.name), { type: param.type === 'int' ? 'integer' : (param.type ?? 'string') }];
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
      if (swagger2) {
        const parameters = mapped[key].parameters ?? [];
        for (const match of path.matchAll(/\{([^{}]+)\}/g)) {
          const name = match[1];
          if (name && !parameters.some((parameter) => parameter.in === 'path' && parameter.name === name))
            parameters.push({ name, in: 'path', required: true, schema: { type: 'string' } });
        }
        if (parameters.length) mapped[key].parameters = parameters;
      }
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
  const mappedInfo: Record<string, unknown> = { title: info.title, version: info.version };
  if (typeof info.description === 'string') mappedInfo.description = info.description;
  if (typeof info.termsOfService === 'string') mappedInfo.termsOfService = info.termsOfService;
  const contact = object(info.contact);
  const mappedContact = Object.fromEntries(
    ['name', 'url', 'email'].filter((key) => typeof contact[key] === 'string').map((key) => [key, contact[key]]),
  );
  if (Object.keys(mappedContact).length) mappedInfo.contact = mappedContact;
  const license = object(info.license);
  if (typeof license.name === 'string')
    mappedInfo.license = {
      name: license.name,
      ...(typeof license.url === 'string' ? { url: license.url } : {}),
    };
  const result: MappedContract = {
    openapi: swagger2 ? '3.0.3' : String(source.openapi),
    info: mappedInfo,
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

/**
 * ARTEX's test tool clips its displayed output at about 30,000 characters. It
 * still records the full response through its proxy. Read that exact recorded
 * exchange instead of parsing the clipped tool display or making an uncaptured
 * direct request to the target.
 */
export async function fetchCapturedContract(client: ArtexClient, url: string): Promise<Response> {
  const host = new URL(url).hostname;
  const before = await client.traffic(host, 500);
  if (!before.enabled) throw new Error('ARTEX traffic capture is off; contract cannot be verified');
  const priorIds = new Set(before.exchanges.map((exchange) => exchange.id));
  const attempt = await client.testHttp({
    method: 'GET',
    url,
    headers: { 'accept-encoding': 'identity' },
    timeout_ms: 20_000,
  });
  if (attempt.failed) throw new Error(`ARTEX contract request failed: ${url}`);
  const after = await client.traffic(host, 500);
  if (!after.enabled) throw new Error('ARTEX traffic capture turned off during contract fetch');
  const exchange = after.exchanges.find(
    (candidate) => candidate.method === 'GET' && candidate.url === url && !priorIds.has(candidate.id),
  );
  if (!exchange) throw new Error(`ARTEX did not capture the contract response for ${url}`);
  if (exchange.status !== 200) throw new Error(`contract ${url} returned HTTP ${exchange.status}`);
  const captured = await client.trafficExchange(exchange.id);
  if (typeof captured.resp !== 'string') throw new Error('ARTEX returned no captured contract response');
  const crlf = captured.resp.indexOf('\r\n\r\n');
  const lf = crlf < 0 ? captured.resp.indexOf('\n\n') : -1;
  const offset = crlf >= 0 ? crlf + 4 : lf >= 0 ? lf + 2 : -1;
  if (offset < 0) throw new Error('ARTEX captured contract has no HTTP body delimiter');
  const body = captured.resp.slice(offset);
  if (!body || body.includes('…[truncated] @blob sha256:'))
    throw new Error('ARTEX captured contract body is absent or blob-backed; refusing an incomplete document');
  return new Response(body, { status: exchange.status });
}
