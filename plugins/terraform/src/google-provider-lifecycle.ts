import { createHash } from 'node:crypto';
import { basename, isAbsolute, resolve } from 'node:path';
import { decodeEvidenceObject } from './evidence-json';
import { isEvidenceRfc3339 } from './evidence-rfc3339';
import {
  CURRENT_INSTALLED_GCP_VERSION_PROFILE,
  type InstalledGcpVersionBinding,
  resolveInstalledGcpVersionProfile,
} from './installed-version-profile';
import {
  type OriginalExecutionOutput,
  type OriginalExecutionPrefix,
  type OriginalOutputChunk,
  type OriginalOutputCompletion,
  readOriginalExecutionChunk,
  readOriginalExecutionCompletion,
} from './original-output-stream';

type Json = Record<string, unknown>;
export interface GoogleProviderLifecycleScope {
  readonly providerPath: string;
  readonly planSha256: string;
}
export interface GoogleProviderRpcCandidate {
  readonly receivedEpochMs: number;
  readonly servedEpochMs: number;
  readonly providerPid: number;
  readonly providerPathSha256: string;
  readonly rpc: string;
  readonly rpcRequestId: string;
  readonly resourceType: string | null;
  readonly startingRecordSha256: string;
  readonly startedRecordSha256: string;
  readonly receivedRecordSha256: string;
  readonly servedRecordSha256: string;
  readonly planSha256: string;
  readonly providerProcessQualified: false;
  readonly applyRpcQualified: false;
  readonly originalInsertQualified: false;
}
export interface OriginalGoogleProviderRpcSource {
  readonly directory: string;
  readonly schemaVersion: 2;
  readonly providerStartingEpochMs: number;
  readonly providerStartedEpochMs: number;
  readonly providerExitedEpochMs: number;
  readonly receivedEpochMs: number;
  readonly servedEpochMs: number;
  readonly executor: Readonly<{ pid: number; group: number; start: string; boot: string }>;
  readonly stderrBytes: number;
  readonly stderrSha256: string;
  readonly planSha256: string;
}
export interface OriginalGoogleApplyProvider {
  readonly providerPid: number;
  readonly providerPathSha256: string;
  readonly planSha256: string;
  readonly applyGraphRecordSha256: string;
  readonly applyWalkRecordSha256: string;
  readonly startingRecordSha256: string;
  readonly startedRecordSha256: string;
}
const applyProviderOrigins = new WeakMap<
  OriginalGoogleApplyProvider,
  (output: OriginalExecutionOutput) => Readonly<{ directory: string; executor: OriginalExecutionPrefix['identity'] }>
>();
/** A live source hint for independent sampling, with no process or RPC qualification. */
export function readOriginalGoogleApplyProvider(source: OriginalGoogleApplyProvider, output: OriginalExecutionOutput) {
  const read = applyProviderOrigins.get(source);
  if (!read) throw new Error('An original descriptor-sourced Google apply provider is required');
  return read(output);
}
const rpcOrigins = new WeakMap<GoogleProviderRpcCandidate, () => OriginalGoogleProviderRpcSource>();
export function readOriginalGoogleProviderRpcSource(
  candidate: GoogleProviderRpcCandidate,
): OriginalGoogleProviderRpcSource {
  const read = rpcOrigins.get(candidate);
  if (!read) throw new Error('An original descriptor-sourced Google RPC candidate is required');
  return read();
}
interface Provider {
  startingEpochMs: number;
  startedEpochMs: number;
  exitedEpochMs?: number;
  lastRpcServedEpochMs?: number;
  pid: number;
  starting: string;
  started: string;
}
interface Rpc {
  receivedEpochMs: number;
  hasProducerTimestamp: boolean;
  id: string;
  name: string;
  fingerprint: string;
  received: string;
  resource: string | null;
}
const maximumLine = 1024 * 1024,
  maximumStream = 64 * 1024 * 1024;
const hash = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const hasControls = (value: string) => {
  for (const char of value) if (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) return true;
  return false;
};
const text = (value: unknown) => {
  if (typeof value !== 'string' || !value || hasControls(value))
    throw new Error('Original provider lifecycle text field required');
  return value;
};
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

/** Authenticated Terraform / go-plugin start/exit and Google5.11 RPC profiles.
 * Original process/pipe admission must corroborate these serialized candidates.
 * No log record or PID alone grants process, RPC or cloud insert authority.
 */
export class GoogleProviderLifecycleParser {
  readonly #scope: Readonly<GoogleProviderLifecycleScope>;
  readonly #line = Buffer.allocUnsafe(maximumLine);
  readonly #pids = new Set<number>();
  readonly #requests = new Set<string>();
  #length = 0;
  #bytes = 0;
  #failed = false;
  #closed = false;
  #pending: string | undefined;
  #provider: Provider | undefined;
  #rpc: Rpc | undefined;
  #originOutput: OriginalExecutionOutput | undefined;
  #originCompletion: ReturnType<typeof readOriginalExecutionCompletion> | undefined;
  #sourceEnd = 0;
  readonly #sourceHash = createHash('sha256');
  #providers = 0;
  #lastEpochMs = -1;
  #pendingEpochMs = 0;
  #applyGraph: string | undefined;
  #applyWalk: string | undefined;
  #applyProvider: OriginalGoogleApplyProvider | undefined;
  readonly #lifetimes = new Map<number, Provider>();
  #rpcs = 0;
  constructor(input: GoogleProviderLifecycleScope, binding?: InstalledGcpVersionBinding) {
    const googleVersion = (binding ? resolveInstalledGcpVersionProfile(binding) : CURRENT_INSTALLED_GCP_VERSION_PROFILE)
      .googleVersion;
    if (
      !isAbsolute(input.providerPath) ||
      resolve(input.providerPath) !== input.providerPath ||
      basename(input.providerPath) !== `terraform-provider-google_v${googleVersion}_x5` ||
      hasControls(input.providerPath) ||
      !/^[a-f0-9]{64}$/.test(input.planSha256)
    )
      throw new Error('Original pinned provider path and reviewed plan required');
    this.#scope = Object.freeze({ ...input });
  }
  #open() {
    if (this.#failed) throw new Error('Original provider lifecycle failed');
    if (this.#closed) throw new Error('Original provider lifecycle closed');
  }
  push(chunk: Uint8Array): readonly GoogleProviderRpcCandidate[] {
    this.#open();
    if (this.#originOutput) {
      this.#failed = true;
      throw new Error('Original descriptor source cannot accept unowned bytes');
    }
    return this.#consume(chunk);
  }
  pushOriginal(output: OriginalExecutionOutput, chunk: OriginalOutputChunk): readonly GoogleProviderRpcCandidate[] {
    this.#open();
    try {
      const source = readOriginalExecutionChunk(output, chunk, 'stderr');
      if (
        (this.#originOutput && this.#originOutput !== output) ||
        (!this.#originOutput && this.#bytes !== 0) ||
        source.offset !== this.#sourceEnd
      )
        throw new Error('Original descriptor stream changed or has a gap');
      this.#originOutput = output;
      this.#sourceEnd = source.endOffset;
      this.#sourceHash.update(source.bytes);
      const candidates = this.#consume(source.bytes);
      const provider = this.#provider;
      if (!provider) this.#applyProvider = undefined;
      else if (this.#applyGraph && this.#applyWalk && this.#applyProvider?.providerPid !== provider.pid) {
        const issued = Object.freeze({
          providerPid: provider.pid,
          providerPathSha256: hash(this.#scope.providerPath),
          planSha256: this.#scope.planSha256,
          applyGraphRecordSha256: this.#applyGraph,
          applyWalkRecordSha256: this.#applyWalk,
          startingRecordSha256: provider.starting,
          startedRecordSha256: provider.started,
        });
        applyProviderOrigins.set(issued, (expected) => {
          if (this.#failed || this.#closed || expected !== output || this.#applyProvider !== issued)
            throw new Error('Original active Google apply provider required');
          const original = readOriginalExecutionChunk(output, chunk, 'stderr');
          return Object.freeze({ directory: original.directory, executor: original.identity });
        });
        this.#applyProvider = issued;
      }
      for (const candidate of candidates)
        rpcOrigins.set(candidate, () => {
          if (this.#failed) throw new Error('Original RPC source was refused');
          const origin = this.#originCompletion;
          if (!origin) throw new Error('Original descriptor completion is required');
          readOriginalExecutionCompletion(output, origin.completion);
          const lifetime = this.#lifetimes.get(candidate.providerPid);
          if (!lifetime || lifetime.exitedEpochMs === undefined)
            throw new Error('Original provider temporal lifetime incomplete');
          return Object.freeze({
            schemaVersion: 2 as const,
            providerStartingEpochMs: lifetime.startingEpochMs,
            providerStartedEpochMs: lifetime.startedEpochMs,
            providerExitedEpochMs: lifetime.exitedEpochMs,
            receivedEpochMs: candidate.receivedEpochMs,
            servedEpochMs: candidate.servedEpochMs,
            executor: origin.identity,
            directory: origin.directory,
            stderrBytes: origin.completion.stderr.bytes,
            stderrSha256: origin.completion.stderr.sha256,
            planSha256: this.#scope.planSha256,
          });
        });
      return candidates;
    } catch (error) {
      this.#failed = true;
      throw error;
    }
  }
  activeApplyProvider(): OriginalGoogleApplyProvider | undefined {
    this.#open();
    return this.#applyProvider;
  }
  #consume(chunk: Uint8Array): readonly GoogleProviderRpcCandidate[] {
    this.#open();
    try {
      this.#bytes += chunk.byteLength;
      if (this.#bytes > maximumStream) throw new Error('Original provider stream limit exceeded');
      const results: GoogleProviderRpcCandidate[] = [];
      let offset = 0;
      while (offset < chunk.length) {
        const newline = chunk.indexOf(10, offset),
          end = newline < 0 ? chunk.length : newline;
        if (this.#length + end - offset > maximumLine) throw new Error('Original provider line limit exceeded');
        this.#line.set(chunk.subarray(offset, end), this.#length);
        this.#length += end - offset;
        if (newline < 0) break;
        const result = this.#record(this.#line.subarray(0, this.#length));
        if (result) results.push(result);
        this.#length = 0;
        offset = newline + 1;
      }
      return results;
    } catch (error) {
      this.#failed = true;
      throw error;
    }
  }
  #record(raw: Uint8Array): GoogleProviderRpcCandidate | undefined {
    const value = decodeEvidenceObject(raw),
      message = value['@message'];
    if (typeof message !== 'string') throw new Error('Original lifecycle message required');
    if (
      value['@module'] === undefined &&
      (message === 'Building and walking apply graph for NormalMode plan' ||
        message === 'Starting graph walk: walkApply')
    ) {
      if (
        Object.keys(value).length !== 3 ||
        value['@level'] !== 'debug' ||
        this.#provider ||
        this.#pending ||
        this.#rpc
      )
        throw new Error('Ambiguous original Terraform apply phase');
      this.#envelope(value);
      const fingerprint = hash(Buffer.concat([Buffer.from(raw), Buffer.from('\n')]));
      if (message === 'Building and walking apply graph for NormalMode plan') {
        if (this.#applyGraph) throw new Error('Repeated original Terraform apply graph');
        this.#applyGraph = fingerprint;
      } else {
        if (!this.#applyGraph || this.#applyWalk) throw new Error('Unpaired original Terraform apply graph walk');
        this.#applyWalk = fingerprint;
      }
      return;
    }
    if (value['@module'] === 'provider') {
      if (/reattach/i.test(message)) throw new Error('Reattached provider lifecycle is not original');
      const path = value.path ?? value.plugin;
      if (value.path !== this.#scope.providerPath && value.plugin !== this.#scope.providerPath) return;
      if (
        ['starting plugin', 'plugin started'].includes(message) &&
        (value.plugin !== undefined ||
          value.id !== undefined ||
          (message === 'starting plugin' ? value.pid !== undefined : value.args !== undefined))
      )
        throw new Error('Conflicting original provider lifecycle identity');
      if (
        message === 'plugin process exited' &&
        (value.path !== undefined || value.pid !== undefined || value.args !== undefined)
      )
        throw new Error('Conflicting original provider exit identity');
      const epoch = this.#envelope(value);
      if (value['@level'] === 'error' || value.error !== undefined) throw new Error('Original provider failed');
      if (message === 'starting plugin') {
        if (
          this.#provider ||
          this.#pending ||
          !Array.isArray(value.args) ||
          value.args.length !== 1 ||
          value.args[0] !== path
        )
          throw new Error('Concurrent or changed original provider start');
        this.#pendingEpochMs = epoch;
        this.#pending = hash(Buffer.concat([Buffer.from(raw), Buffer.from('\n')]));
      } else if (message === 'plugin started') {
        if (
          !this.#pending ||
          this.#provider ||
          typeof value.pid !== 'number' ||
          !Number.isSafeInteger(value.pid) ||
          value.pid <= 0 ||
          this.#pids.has(value.pid)
        )
          throw new Error('Unpaired or replayed original provider PID');
        this.#pids.add(value.pid);
        this.#provider = {
          startingEpochMs: this.#pendingEpochMs,
          startedEpochMs: epoch,
          pid: value.pid,
          starting: this.#pending,
          started: hash(Buffer.concat([Buffer.from(raw), Buffer.from('\n')])),
        };
        this.#lifetimes.set(value.pid, this.#provider);
        this.#pending = undefined;
      } else if (message === 'plugin process exited') {
        const pid = text(value.id);
        if (!/^[1-9][0-9]*$/.test(pid) || !this.#provider || this.#rpc || pid !== String(this.#provider.pid))
          throw new Error('Unpaired or changed original provider exit');
        this.#provider.exitedEpochMs = epoch;
        this.#provider = undefined;
        this.#providers++;
      }
      return;
    }
    if (value['@module'] !== 'sdk.proto') return;
    if (value.tf_provider_addr !== 'registry.terraform.io/hashicorp/google') {
      if (this.#rpc && value.tf_req_id === this.#rpc.id) throw new Error('Original RPC provider changed');
      return;
    }
    const epoch = this.#envelope(value);
    if (value.tf_proto_version !== '5.11' || value['@level'] === 'error')
      throw new Error('Pinned original Google RPC protocol required');
    if (!['Received request', 'Served request'].includes(message)) return;
    if (!this.#provider || this.#pending) throw new Error('Original Google RPC has no started provider');
    const id = text(value.tf_req_id),
      name = text(value.tf_rpc);
    if (!uuid.test(id)) throw new Error('Original Google RPC identity required');
    const resource = value.tf_resource_type ?? value.tf_data_source_type ?? null;
    if (resource !== null && !/^google_[a-z0-9_]+$/.test(text(resource)))
      throw new Error('Original RPC resource type required');
    const fingerprint = JSON.stringify([name, value.tf_resource_type ?? null, value.tf_data_source_type ?? null]);
    // go-plugin retains the provider's log time as "timestamp" when forwarding stderr.
    // The outer "@timestamp" can follow the Terraform UI event on a different stream.
    const timestamp = value.timestamp;
    let producerEpoch = epoch;
    if (timestamp !== undefined) {
      const match =
        typeof timestamp === 'string' && timestamp.length === 28 && /^(.+\.\d{3}[+-]\d{2})(\d{2})$/.exec(timestamp);
      const normalized = match && `${match[1]}:${match[2]}`;
      if (!isEvidenceRfc3339(normalized)) throw new Error('Original provider RPC timestamp is malformed');
      producerEpoch = Date.parse(normalized);
    }
    if (producerEpoch > epoch || producerEpoch < (this.#provider.lastRpcServedEpochMs ?? this.#provider.startedEpochMs))
      throw new Error('Original provider RPC timestamp chronology differs');
    const hasProducerTimestamp = timestamp !== undefined;
    if (message === 'Received request') {
      if (this.#rpc || this.#requests.has(id)) throw new Error('Concurrent or replayed original Google RPC');
      this.#requests.add(id);
      this.#rpc = {
        receivedEpochMs: producerEpoch,
        hasProducerTimestamp,
        id,
        name,
        resource: resource as string | null,
        fingerprint,
        received: hash(Buffer.concat([Buffer.from(raw), Buffer.from('\n')])),
      };
      return;
    }
    const rpc = this.#rpc,
      provider = this.#provider;
    if (!rpc || rpc.id !== id || rpc.fingerprint !== fingerprint) throw new Error('Unpaired or changed original RPC');
    if (rpc.hasProducerTimestamp !== hasProducerTimestamp || producerEpoch < rpc.receivedEpochMs)
      throw new Error('Original provider RPC timestamp pair differs');
    this.#rpc = undefined;
    provider.lastRpcServedEpochMs = producerEpoch;
    this.#rpcs++;
    return Object.freeze({
      receivedEpochMs: rpc.receivedEpochMs,
      servedEpochMs: producerEpoch,
      providerPid: provider.pid,
      providerPathSha256: hash(this.#scope.providerPath),
      rpc: rpc.name,
      rpcRequestId: id,
      resourceType: rpc.resource,
      startingRecordSha256: provider.starting,
      startedRecordSha256: provider.started,
      receivedRecordSha256: rpc.received,
      servedRecordSha256: hash(Buffer.concat([Buffer.from(raw), Buffer.from('\n')])),
      planSha256: this.#scope.planSha256,
      providerProcessQualified: false,
      applyRpcQualified: false,
      originalInsertQualified: false,
    });
  }
  #envelope(value: Json) {
    const stamp = text(value['@timestamp']);
    if (
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,9})?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(
        stamp,
      ) ||
      !isEvidenceRfc3339(stamp) ||
      !['trace', 'debug', 'info', 'warn', 'error'].includes(text(value['@level']))
    )
      throw new Error('Original provider lifecycle envelope required');
    const epoch = Date.parse(stamp);
    if (!Number.isSafeInteger(epoch) || epoch < this.#lastEpochMs)
      throw new Error('Original lifecycle chronology differs');
    this.#lastEpochMs = epoch;
    return epoch;
  }
  finish() {
    this.#open();
    if (this.#originOutput) {
      this.#failed = true;
      throw new Error('Original descriptor completion is required');
    }
    return this.#finish();
  }
  finishOriginal(output: OriginalExecutionOutput, completion: OriginalOutputCompletion) {
    this.#open();
    try {
      const origin = readOriginalExecutionCompletion(output, completion);
      if (
        output !== this.#originOutput ||
        this.#sourceEnd !== completion.stderr.bytes ||
        this.#bytes !== completion.stderr.bytes ||
        this.#sourceHash.copy().digest('hex') !== completion.stderr.sha256
      )
        throw new Error('Original descriptor source completion differs');
      const result = this.#finish();
      this.#originCompletion = origin;
      return result;
    } catch (error) {
      this.#failed = true;
      throw error;
    }
  }
  #finish() {
    this.#open();
    if (this.#length || this.#pending || this.#provider || this.#rpc || !this.#providers || !this.#rpcs) {
      this.#failed = true;
      throw new Error('Original provider lifecycle truncated or incomplete');
    }
    this.#closed = true;
    return Object.freeze({
      complete: true as const,
      providers: this.#providers,
      rpcs: this.#rpcs,
      providerProcessQualified: false as const,
      applyRpcQualified: false as const,
      originalInsertQualified: false as const,
    });
  }
}
