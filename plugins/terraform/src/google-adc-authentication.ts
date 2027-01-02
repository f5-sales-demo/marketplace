import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { UserRefreshClient } from 'google-auth-library';
import { decodeEvidenceObject } from './evidence-json';
import {
  compileGcpInsertAuditQuery,
  type GcpInsertAuditWindow,
  hasAuditControlCharacters,
} from './gcp-insert-audit-query';
import { compileGcpInventoryResourceTarget, type GcpInventoryResourceTarget } from './gcp-inventory-target';
import { GCP_OBSERVER_IMAGE_PIN } from './gcp-observer-image-pin';

export interface GoogleAdcAuthenticationRequest {
  readonly credentialBytes: Uint8Array;
  readonly project: string;
  readonly accountSha256: string;
  readonly audienceSha256: string;
  /** The actual owning factory retains its original monitor and budget. */
  readonly assertOriginal: () => Promise<void>;
}
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const inspectionEndpoint = 'https://www.googleapis.com/oauth2/v2/tokeninfo';
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const validHash = (value: string) => /^[a-f0-9]{64}$/.test(value);
const maximum = 65536;
type Json = Record<string, unknown>;
export class GoogleAdcAuthenticationHttpError extends Error {
  readonly code: string;
  constructor(
    readonly status: number,
    readonly requestStage: 'refresh' | 'inspection' | 'project' = 'refresh',
  ) {
    super('Google ADC authentication HTTP request failed');
    this.code = `google_adc_${requestStage}_http_failed`;
  }
}
function decode(raw: Uint8Array): Json {
  return decodeEvidenceObject(raw);
}
async function boundedClosure(closing: Promise<void>, signal: AbortSignal) {
  let abort: () => void = () => {};
  const stopped = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new Error('Google ADC authentication closure deadline exceeded'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  try {
    await Promise.race([closing, stopped]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/** Authenticate an original authorized-user snapshot. This produces evidence, never an execution grant. */
async function authenticateGoogleAdcSession(
  input: GoogleAdcAuthenticationRequest,
  signal?: AbortSignal,
  fetcher?: typeof fetch,
) {
  const credentialBytes = Buffer.from(input.credentialBytes);
  const { project, accountSha256, audienceSha256, assertOriginal } = input;
  if (
    !credentialBytes.length ||
    credentialBytes.length > maximum ||
    !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project) ||
    !validHash(accountSha256) ||
    !validHash(audienceSha256) ||
    typeof assertOriginal !== 'function'
  )
    throw new Error('Qualified Google ADC credential mapping required');
  let credential: Json;
  try {
    credential = decode(credentialBytes);
  } catch {
    throw new Error('Qualified Google ADC credential mapping required');
  }
  if (
    credential.type !== 'authorized_user' ||
    ['client_id', 'client_secret', 'refresh_token'].some(
      (key) =>
        typeof credential[key] !== 'string' ||
        !credential[key] ||
        [...(credential[key] as string)].some(
          (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
        ),
    ) ||
    hash(credential.client_id as string) !== audienceSha256 ||
    (credential.quota_project_id !== undefined && credential.quota_project_id !== project) ||
    (credential.token_uri !== undefined && credential.token_uri !== tokenEndpoint) ||
    (credential.universe_domain !== undefined && credential.universe_domain !== 'googleapis.com') ||
    (credential.account !== undefined &&
      credential.account !== '' &&
      (typeof credential.account !== 'string' || hash(credential.account) !== accountSha256))
  )
    throw new Error('Qualified Google ADC credential mapping required');
  const guard = async () => {
    signal?.throwIfAborted();
    try {
      await assertOriginal();
    } catch {
      throw new Error('Original Google ADC authentication inputs changed');
    }
  };
  const client = new UserRefreshClient({
    clientId: credential.client_id as string,
    clientSecret: credential.client_secret as string,
    refreshToken: credential.refresh_token as string,
    transporterOptions: { ...(fetcher ? { fetchImplementation: fetcher } : {}) },
  });
  const read = async (url: string, options: RequestInit) => {
    await guard();
    let value: Json | undefined;
    let failure: unknown;
    try {
      const bounded = signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000);
      const response = await client.transporter.request<
        AsyncIterable<Uint8Array> & {
          destroy?: () => void;
          cancel?: () => Promise<void>;
        }
      >({
        url,
        method: options.method as 'GET' | 'POST',
        headers: new Headers(options.headers),
        ...(options.body === undefined ? {} : { data: options.body }),
        responseType: 'stream',
        redirect: 'error',
        maxRedirects: 0,
        retry: false,
        timeout: 60000,
        signal: bounded,
        validateStatus: () => true,
      });
      const body = response.data;
      try {
        if (response.status < 200 || response.status >= 300)
          throw new GoogleAdcAuthenticationHttpError(
            response.status,
            url === tokenEndpoint ? 'refresh' : url.startsWith(inspectionEndpoint) ? 'inspection' : 'project',
          );
        if (!body || typeof body[Symbol.asyncIterator] !== 'function')
          throw new Error('Google ADC authentication response is malformed');
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of body) {
          bounded.throwIfAborted();
          size += chunk.length;
          if (size > maximum) throw new Error('Google ADC authentication response exceeds bound');
          chunks.push(chunk);
        }
        value = decode(Buffer.concat(chunks));
      } catch (error) {
        failure =
          error instanceof GoogleAdcAuthenticationHttpError
            ? error
            : new Error('Google ADC authentication transport failed');
      } finally {
        try {
          if (body instanceof Readable) {
            const closed = finished(body, { cleanup: true }).catch((error) => {
              if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
            });
            body.destroy();
            await boundedClosure(closed, bounded);
          } else if (typeof body?.cancel === 'function') await boundedClosure(body.cancel(), bounded);
        } catch {
          const closure = new Error('Google ADC authentication stream closure failed');
          failure = failure
            ? new AggregateError([failure, closure], 'Google ADC authentication request and closure failed')
            : closure;
          value = undefined;
        }
      }
    } catch (error) {
      // Transport errors may include the token-inspection URL. Never expose them.
      failure =
        error instanceof GoogleAdcAuthenticationHttpError
          ? error
          : new Error('Google ADC authentication transport failed');
    }
    try {
      await guard();
    } catch (originalFailure) {
      if (failure)
        throw new AggregateError(
          [failure, originalFailure],
          'Original Google ADC request and input verification failed',
        );
      throw originalFailure;
    }
    if (failure) throw failure;
    if (!value) throw new Error('Google ADC authentication response is malformed');
    return value;
  };
  const began = Date.now();
  const refresh = await read(tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: credential.client_id as string,
      client_secret: credential.client_secret as string,
      refresh_token: credential.refresh_token as string,
    }).toString(),
  });
  if (
    typeof refresh.access_token !== 'string' ||
    !refresh.access_token ||
    /\s/.test(refresh.access_token) ||
    refresh.token_type !== 'Bearer' ||
    !Number.isSafeInteger(refresh.expires_in) ||
    (refresh.expires_in as number) <= 360 ||
    (refresh.expires_in as number) > 3600
  )
    throw new Error('Qualified Google ADC refresh response required');
  const inspectionBegan = Date.now();
  const info = await read(
    `${inspectionEndpoint}?${new URLSearchParams({ access_token: refresh.access_token }).toString()}`,
    {
      method: 'POST',
      headers: { Accept: 'application/json' },
    },
  );
  if (
    typeof info.email !== 'string' ||
    hash(info.email) !== accountSha256 ||
    info.verified_email !== true ||
    typeof info.audience !== 'string' ||
    hash(info.audience) !== audienceSha256 ||
    info.issued_to !== info.audience ||
    typeof info.scope !== 'string' ||
    !info.scope.split(' ').includes('https://www.googleapis.com/auth/cloud-platform') ||
    !Number.isSafeInteger(info.expires_in) ||
    (info.expires_in as number) <= 360 ||
    (info.expires_in as number) > 3600
  )
    throw new Error('Google ADC principal, scope, audience or lifetime differs');
  const quotaProject = credential.quota_project_id === project ? project : undefined;
  const projectData = await read(
    `https://cloudresourcemanager.googleapis.com/v1/projects/${encodeURIComponent(project)}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${refresh.access_token}`,
        ...(quotaProject ? { 'x-goog-user-project': quotaProject } : {}),
      },
    },
  );
  if (projectData.projectId !== project || projectData.lifecycleState !== 'ACTIVE')
    throw new Error('Google ADC selected project identity or access differs');
  const verifiedAt = Date.now();
  const expiresNoEarlierThan = Math.min(
    began + (refresh.expires_in as number) * 1000,
    inspectionBegan + (info.expires_in as number) * 1000,
  );
  if (expiresNoEarlierThan - verifiedAt <= 360000 || verifiedAt - began >= 300000)
    throw new Error('Google ADC principal, scope, audience or lifetime differs');
  const receipt = {
    schemaVersion: 1,
    kind: 'authenticated-google-adc-snapshot',
    project,
    snapshotSha256: hash(credentialBytes),
    accountSha256,
    audienceSha256,
    verifiedAt,
    expiresNoEarlierThan,
    executionAuthorized: false,
  };
  return {
    receipt: Object.freeze({ ...receipt, authenticationReceiptSha256: hash(JSON.stringify(receipt)) }),
    accessToken: refresh.access_token,
    quotaProject,
  };
}

/** Authenticate without returning a bearer token to the caller or a receipt. */
export async function authenticateGoogleAdc(
  input: GoogleAdcAuthenticationRequest,
  signal?: AbortSignal,
  fetcher?: typeof fetch,
) {
  return (await authenticateGoogleAdcSession(input, signal, fetcher)).receipt;
}

export interface GoogleComputeRead {
  readonly raw: Uint8Array;
  readonly status: number;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly complete: boolean;
  readonly truncated: boolean;
}
export class GoogleComputeReadError extends AggregateError {
  constructor(
    readonly capture: GoogleComputeRead,
    failures: unknown[],
  ) {
    super(failures, 'Original Google Compute read incomplete');
  }
}
const computeMaximum = 4 * 1024 * 1024;
const resourceName = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const operationName = /^(?:[a-z](?:[-a-z0-9]{0,61}[a-z0-9])?|[1-9][0-9]{0,19})$/;
const offset = /^(?:0|[1-9][0-9]{0,19})$/;
const serialOffset = (value: string) =>
  typeof value === 'string' && offset.test(value) && BigInt(value) <= 9223372036854775807n;

/** Fixed read-only Compute capability backed by the same original ADC bytes.
 * Reader refresh is independent of Terraform-provider refresh qualification.
 * Raw cloud responses are private evidence; no token is returned or serialized.
 */
export async function openGoogleAdcComputeReader(
  input: GoogleAdcAuthenticationRequest,
  signal?: AbortSignal,
  fetcher?: typeof fetch,
  onFirstRequest?: () => void,
) {
  const original = Object.freeze({ ...input, credentialBytes: Buffer.from(input.credentialBytes) });
  const computeFetcher = fetcher ?? fetch;
  let recordFirstRequest = onFirstRequest;
  let session = await authenticateGoogleAdcSession(original, signal, fetcher);
  let refreshing: Promise<typeof session> | undefined;
  const guard = async () => {
    signal?.throwIfAborted();
    try {
      await original.assertOriginal();
    } catch (error) {
      throw new Error('Original Google Compute reader inputs changed', { cause: error });
    }
  };
  const readRaw = async (
    url: string,
    body?: string,
    requestSignal?: AbortSignal,
    maximumBytes = computeMaximum,
  ): Promise<GoogleComputeRead> => {
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0 || maximumBytes > computeMaximum)
      throw new Error('Original Google response byte bound required');
    const combined = requestSignal ? (signal ? AbortSignal.any([signal, requestSignal]) : requestSignal) : signal;
    combined?.throwIfAborted();
    await guard();
    if (Date.now() >= session.receipt.expiresNoEarlierThan - 60_000) {
      refreshing ??= authenticateGoogleAdcSession(original, combined, fetcher);
      try {
        session = await refreshing;
      } finally {
        refreshing = undefined;
      }
    }
    await guard();
    combined?.throwIfAborted();
    const began = Date.now();
    const chunks: Uint8Array[] = [];
    const failures: unknown[] = [];
    let size = 0;
    let status = 0;
    let complete = false;
    let truncated = false;
    try {
      const bounded = combined ? AbortSignal.any([combined, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000);
      recordFirstRequest?.();
      recordFirstRequest = undefined;
      const response = await computeFetcher(url, {
        method: body === undefined ? 'GET' : 'POST',
        redirect: 'error',
        signal: bounded,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
          ...(session.quotaProject ? { 'x-goog-user-project': session.quotaProject } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body }),
      });
      status = response.status;
      if (!response.body) throw new Error('Missing cloud body');
      const stream = response.body.getReader();
      let abortCancellation: Promise<void> | undefined;
      const cancelOnAbort = () => {
        abortCancellation = stream.cancel();
        abortCancellation.catch(() => {});
      };
      bounded.addEventListener('abort', cancelOnAbort, { once: true });
      try {
        for (;;) {
          bounded.throwIfAborted();
          const { value, done } = await stream.read();
          bounded.throwIfAborted();
          if (done) break;
          const available = Math.max(0, maximumBytes - size);
          chunks.push(Buffer.from(value.subarray(0, available)));
          size += value.length;
          if (size > maximumBytes) {
            truncated = true;
            throw new Error('Cloud read exceeds bound');
          }
        }
        complete = true;
      } finally {
        bounded.removeEventListener('abort', cancelOnAbort);
        if (abortCancellation) {
          try {
            await abortCancellation;
          } catch (error) {
            complete = false;
            failures.push(new Error('Google Compute abort closure failed', { cause: error }));
          }
        }
        try {
          await stream.cancel();
        } catch (error) {
          complete = false;
          failures.push(new Error('Google Compute stream closure failed', { cause: error }));
        }
        stream.releaseLock();
      }
    } catch (error) {
      failures.push(new Error('Google Compute read transport failed', { cause: error }));
    }
    try {
      await guard();
    } catch (error) {
      complete = false;
      failures.push(error);
    }
    const finishedAt = Date.now();
    if (finishedAt < began || finishedAt - began > 60_000) {
      complete = false;
      failures.push(new Error('Bounded original Compute response required'));
    }
    const result: GoogleComputeRead = {
      raw: Buffer.concat(chunks),
      status,
      startedAt: began,
      finishedAt,
      complete,
      truncated,
    };
    if (failures.length) throw new GoogleComputeReadError(result, failures);
    return result;
  };
  const read = async (zone: string, name: string, start?: string, operation = false): Promise<GoogleComputeRead> => {
    if (
      !resourceName.test(zone) ||
      !(operation ? operationName : resourceName).test(name) ||
      (operation && /^[0-9]+$/.test(name) && BigInt(name) > 18446744073709551615n) ||
      (start !== undefined && (!serialOffset(start) || operation))
    )
      throw new Error('Fixed named Google Compute read required');
    const base = `https://compute.googleapis.com/compute/v1/projects/${original.project}/zones/${zone}/${operation ? 'operations' : 'instances'}/${name}`;
    const url = start === undefined ? base : `${base}/serialPort?port=1&start=${start}`;
    return readRaw(url);
  };
  return Object.freeze({
    authentication: session.receipt,
    /** The observer's official image namespace is fixed and separate from the owning lab project. */
    observerImage: (...args: unknown[]) => {
      if (args.length) throw new Error('Original fixed observer image read takes no arguments');
      return readRaw(
        `https://compute.googleapis.com/compute/v1/projects/${GCP_OBSERVER_IMAGE_PIN.project}/global/images/${GCP_OBSERVER_IMAGE_PIN.name}`,
      );
    },
    resource: (target: GcpInventoryResourceTarget, requestSignal?: AbortSignal) => {
      const compiled = compileGcpInventoryResourceTarget(original.project, target);
      return readRaw(`https://compute.googleapis.com/compute/v1/${compiled.path}`, undefined, requestSignal);
    },
    instance: (zone: string, name: string) => read(zone, name),
    serial: (zone: string, name: string, start: string) => read(zone, name, start),
    operation: (zone: string, name: string) => read(zone, name, undefined, true),
    auditInstanceInsert: (
      zone: string,
      node: string,
      window: GcpInsertAuditWindow,
      pageToken?: string,
      requestSignal?: AbortSignal,
      maximumBytes = computeMaximum,
    ) => {
      const query = compileGcpInsertAuditQuery(original.project, zone, node, window);
      if (
        pageToken !== undefined &&
        (typeof pageToken !== 'string' || !pageToken || pageToken.length > 8192 || hasAuditControlCharacters(pageToken))
      )
        throw new Error('Original audit continuation required');
      return readRaw(
        'https://logging.googleapis.com/v2/entries:list',
        JSON.stringify({ ...query, ...(pageToken === undefined ? {} : { pageToken }) }),
        requestSignal,
        maximumBytes,
      );
    },
  });
}
