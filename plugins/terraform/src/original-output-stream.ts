import { createHash, type Hash } from 'node:crypto';
import { type BigIntStats, constants } from 'node:fs';
import { type FileHandle, lstat, open, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { linuxMonotonicMs } from './linux-clock';

type Channel = 'stdout' | 'stderr';
type Identity = Readonly<{ pid: number; group: number; start: string; boot: string }>;
type Metadata = BigIntStats;
const stableKeys = ['dev', 'ino', 'uid', 'nlink', 'mode'] as const;
const parentKeys = ['dev', 'ino', 'uid', 'mode'] as const;
const maximumChunk = 65536;
const maximumVerificationRead = 1024 * 1024;
const maximumRetention = 64 * 1024 * 1024;
const digest = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
/** Linux include/linux/sched.h PF_EXITING (0x00000004) is set before the
 * original task finishes exit. This is a leader-state fact, never EOF proof. */
export function originalLinuxLeaderIsExiting(state: string, flags: string): boolean {
  if (!/^[0-9]{1,20}$/.test(flags) || BigInt(flags) > 0xffffffffffffffffn)
    throw new Error('Original Linux producer flags are malformed');
  if (['Z', 'X', 'x'].includes(state)) return true;
  if (!['R', 'S', 'D', 'I', 'W', 'P'].includes(state)) return false;
  return (BigInt(flags) & 4n) !== 0n;
}

export interface OriginalOutputChunk {
  readonly offset: number;
  readonly endOffset: number;
  readonly bytes: Buffer;
  readonly sha256: string;
}
export interface OriginalOutputCompletion {
  readonly stdout: Readonly<{ bytes: number; sha256: string }>;
  readonly stderr: Readonly<{ bytes: number; sha256: string }>;
  readonly originalGroupClosed: true;
  readonly applyRpcQualified: false;
  readonly originalInsertQualified: false;
}
export interface OriginalExecutionOutput {
  read(channel: Channel): Promise<OriginalOutputChunk | null>;
  finish(): Promise<OriginalOutputCompletion>;
}
interface OriginalClosedExecutionOutput {
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly completion: OriginalOutputCompletion;
}
const closedReaders = /* @__PURE__ */ new WeakMap<
  OriginalExecutionOutput,
  () => Promise<OriginalClosedExecutionOutput>
>();
/** Capture both bounded channels from their original descriptors after independent group closure. */
export async function readOriginalClosedExecutionOutput(output: OriginalExecutionOutput) {
  const read = closedReaders.get(output);
  if (!read) throw new Error('Original executor-issued closed output required');
  return read();
}
export interface OriginalExecutionPrefix {
  readonly schemaVersion: 1;
  readonly kind: 'original-execution-output-prefix';
  readonly identity: Identity;
  readonly directory: string;
  readonly stdout: Readonly<{ bytes: number; sha256: string }>;
  readonly stderr: Readonly<{ bytes: number; sha256: string }>;
  readonly applyRpcQualified: false;
  readonly originalInsertQualified: false;
}
const prefixOrigins = new WeakMap<OriginalExecutionPrefix, OriginalExecutionOutput>();
const prefixReaders = new WeakMap<
  OriginalExecutionOutput,
  (expected?: OriginalExecutionPrefix) => Promise<OriginalExecutionPrefix>
>();
/** Verify an issued consumed prefix; never request EOF, advance offsets or adopt a copied interface. */
export async function readOriginalExecutionPrefix(output: OriginalExecutionOutput, expected?: OriginalExecutionPrefix) {
  const read = prefixReaders.get(output);
  if (!read || (expected && prefixOrigins.get(expected) !== output))
    throw new Error('Original executor-issued output prefix required');
  return read(expected);
}
interface OriginalRecordOrigin {
  directory: string;
  output: OriginalExecutionOutput;
  identity: Identity;
  assertValid(): void;
}
const closedOutputInputs = new WeakMap<
  OriginalOutputCompletion,
  () => Promise<Readonly<Record<string, import('./original-input-monitor').OriginalInputBinding>>>
>();
/** Bind original complete files while capture authorization still applies.
 * These original identities support later independent closure-only leases. */
export async function readOriginalCompletedOutputInputs(
  output: OriginalExecutionOutput,
  completion: OriginalOutputCompletion,
) {
  readOriginalExecutionCompletion(output, completion);
  const read = closedOutputInputs.get(completion);
  if (!read) throw new Error('Original completed output inputs required');
  return read();
}
const chunkOrigins = new WeakMap<OriginalOutputChunk, OriginalRecordOrigin & { channel: Channel; bytes: Buffer }>();
const completionOrigins = new WeakMap<OriginalOutputCompletion, OriginalRecordOrigin>();
/** Private source bytes, not a receipt deserializer or path-only assertion. */
export function readOriginalExecutionChunk(
  output: OriginalExecutionOutput,
  chunk: OriginalOutputChunk,
  channel: Channel,
) {
  const origin = chunkOrigins.get(chunk);
  if (!origin || origin.output !== output || origin.channel !== channel)
    throw new Error('An original executor-issued channel record is required');
  origin.assertValid();
  return Object.freeze({
    identity: origin.identity,
    directory: origin.directory,
    offset: chunk.offset,
    endOffset: chunk.endOffset,
    sha256: chunk.sha256,
    bytes: Buffer.from(origin.bytes),
  });
}
export function readOriginalExecutionCompletion(output: OriginalExecutionOutput, completion: OriginalOutputCompletion) {
  const origin = completionOrigins.get(completion);
  if (!origin || origin.output !== output) throw new Error('An original executor-issued completion is required');
  origin.assertValid();
  return Object.freeze({ identity: origin.identity, directory: origin.directory, completion });
}
class OutputNotReady extends Error {}
class OutputRefusal extends Error {}
class OutputClosed extends OutputRefusal {}
interface Stream {
  path: string;
  reader: FileHandle;
  writer: FileHandle;
  original: Metadata;
  parent: Metadata;
  descriptor: 1 | 2;
  offset: number;
  hash: Hash;
}

/** Called by the gated executor with its actual retained writer handles.
 * No receipt deserializer, tool argument or file-path-only reader can mint this
 * live capability. Descriptor admission remains separate from provider/RPC and
 * cloud incarnation qualification.
 */
export async function bindOriginalExecutionOutput(input: {
  directory: string;
  identity: Identity;
  stdout: { path: string; writer: FileHandle };
  stderr: { path: string; writer: FileHandle };
  maximum: number;
  assertInputs(): Promise<void>;
  originalGroupClosed(): Promise<boolean>;
}) {
  const directory = input.directory;
  if (!isAbsolute(directory) || resolve(directory) !== directory || (await realpath(directory)) !== directory)
    throw new Error('Original executor workspace directory required');
  const workspace = await lstat(directory, { bigint: true });
  if (!workspace.isDirectory() || workspace.isSymbolicLink() || workspace.uid !== BigInt(process.getuid?.() ?? -1))
    throw new Error('Original owned executor workspace required');
  const identity = Object.freeze({ ...input.identity });
  const maximum = Math.min(input.maximum, maximumRetention);
  const streams = {} as Record<Channel, Stream>;
  let refused = false;
  let closed = false;
  let consumptionPending = false;
  let operationTail = Promise.resolve();
  let phase = 'admission';
  let failureRecord: Promise<void> | undefined;
  let closingLeader: Readonly<{ state: string; flags: string; exiting: boolean }> | undefined;
  const descriptorReads = new Set<Promise<unknown>>();
  let closure: Promise<void> | undefined;
  const close = () => {
    closed = true;
    closure ??= (async () => {
      // Wait only for submitted file I/O. A stalled collector or input
      // verification cannot keep the original descriptors open.
      await Promise.allSettled(descriptorReads);
      await Promise.all(Object.values(streams).map((s) => s.reader.close()));
    })();
    return closure;
  };
  const retainFailure = (error: unknown) => {
    if (!failureRecord)
      failureRecord = (async () => {
        const stream = streams.stdout;
        if (!stream) throw new Error('Original private failure directory unavailable');
        const parent = await lstat(dirname(stream.path), { bigint: true });
        if (
          !parent.isDirectory() ||
          parent.isSymbolicLink() ||
          parentKeys.some((key) => parent[key] !== stream.parent[key])
        )
          throw new Error('Original private failure directory changed');
        const message = error instanceof Error ? error.message : 'Unknown original capture failure';
        const cause = error instanceof Error ? error.cause : undefined;
        const payload = JSON.stringify({
          schemaVersion: 2,
          kind: 'original-output-capture-failure',
          identity,
          phase,
          errorName: error instanceof Error ? error.name.slice(0, 64) : 'unknown',
          code:
            error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string'
              ? (error as NodeJS.ErrnoException).code?.slice(0, 64)
              : null,
          message: message.slice(0, 4096),
          messageTruncated: message.length > 4096,
          messageSha256: digest(Buffer.from(message)),
          cause:
            cause instanceof Error
              ? {
                  errorName: cause.name.slice(0, 64),
                  code:
                    typeof (cause as NodeJS.ErrnoException).code === 'string'
                      ? (cause as NodeJS.ErrnoException).code?.slice(0, 64)
                      : null,
                  message: cause.message.slice(0, 4096),
                  messageTruncated: cause.message.length > 4096,
                  messageSha256: digest(Buffer.from(cause.message)),
                }
              : null,
          offsets: { stdout: streams.stdout?.offset ?? 0, stderr: streams.stderr?.offset ?? 0 },
          ...(closingLeader ? { closingLeader } : {}),
          applyRpcQualified: false,
          originalInsertQualified: false,
        });
        const file = await open(
          join(dirname(stream.path), 'output-capture-failure.private.json'),
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o400,
        );
        try {
          await file.writeFile(payload);
          await file.sync();
        } finally {
          await file.close();
        }
      })();
    return failureRecord;
  };
  const assertOpen = () => {
    if (closed) throw new OutputClosed('Original output capture closed');
    if (refused) throw new OutputRefusal('Original output capture refused');
  };
  const readDescriptor = async <T>(read: () => Promise<T>): Promise<T> => {
    assertOpen();
    const operation = read();
    descriptorReads.add(operation);
    try {
      const result = await operation;
      assertOpen();
      return result;
    } finally {
      descriptorReads.delete(operation);
    }
  };
  const groupClosed = async () => {
    try {
      return await input.originalGroupClosed();
    } catch (error) {
      refused = true;
      throw new OutputRefusal('Original output group closure unavailable', { cause: error });
    }
  };
  const waitForOriginalClosingGroup = async () => {
    if (await groupClosed()) return true;
    phase = 'original-closing';
    if ((await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim() !== identity.boot)
      throw new OutputRefusal('Original output producer boot changed');
    try {
      const raw = await readFile(`/proc/${identity.pid}/stat`, 'utf8');
      const fields = raw
        .slice(raw.lastIndexOf(') ') + 2)
        .trim()
        .split(/\s+/);
      if (
        fields[19] !== identity.start ||
        Number(fields[1]) !== process.pid ||
        Number(fields[2]) !== identity.group ||
        Number(fields[3]) !== identity.group
      )
        throw new OutputRefusal('Original output closing producer identity changed');
      const exiting = originalLinuxLeaderIsExiting(fields[0], fields[6]);
      closingLeader = Object.freeze({ state: fields[0], flags: fields[6], exiting });
      if (!exiting) return false;
    } catch (error) {
      if (!(error instanceof Error) || !['ENOENT', 'ESRCH'].includes((error as NodeJS.ErrnoException).code ?? ''))
        throw error;
    }
    // A dying or already missing original leader can outlive its /proc/fd view.
    // Wait for that exact group's independent closure, never for a replacement.
    // The original input/deadline guard remains active and this bound cannot reset.
    const deadline = linuxMonotonicMs() + 1000;
    while (linuxMonotonicMs() < deadline) {
      await input.assertInputs();
      if (await groupClosed()) return true;
      await Bun.sleep(25);
    }
    return false;
  };
  const checkInputLifetime = async () => {
    assertOpen();
    phase = 'input-lifetime';
    await input.assertInputs();
  };
  const checkStream = async (stream: Stream, afterOriginalExit: boolean): Promise<BigIntStats> => {
    const currentWorkspace = await lstat(directory, { bigint: true });
    if (
      !currentWorkspace.isDirectory() ||
      currentWorkspace.isSymbolicLink() ||
      parentKeys.some((key) => currentWorkspace[key] !== workspace[key]) ||
      (await realpath(directory)) !== directory
    )
      throw new OutputRefusal('Original executor workspace directory changed');
    phase = 'file-metadata';
    const [current, writer, opened, parent] = await Promise.all([
      lstat(stream.path, { bigint: true }),
      readDescriptor(() => stream.writer.stat({ bigint: true })),
      readDescriptor(() => stream.reader.stat({ bigint: true })),
      lstat(dirname(stream.path), { bigint: true }),
    ]);
    if (
      !current.isFile() ||
      !parent.isDirectory() ||
      parent.isSymbolicLink() ||
      stableKeys.some((key) => [current, writer, opened].some((value) => value[key] !== stream.original[key])) ||
      parentKeys.some((key) => parent[key] !== stream.parent[key]) ||
      (await realpath(stream.path)) !== stream.path
    )
      throw new OutputRefusal('Original output file or parent identity changed');
    if (current.size < BigInt(stream.offset)) throw new OutputRefusal('Original output retained prefix truncated');
    if (current.size > BigInt(maximum)) throw new OutputRefusal('Original output capture limit exceeded');
    phase = 'original-group';
    if (!(await groupClosed())) {
      if (afterOriginalExit) throw new OutputRefusal('Original output producer closure changed');
      try {
        phase = 'producer-metadata';
        const raw = await readFile(`/proc/${identity.pid}/stat`, 'utf8');
        const fields = raw
          .slice(raw.lastIndexOf(') ') + 2)
          .trim()
          .split(/\s+/);
        const [boot, producer] = await Promise.all([
          readFile('/proc/sys/kernel/random/boot_id', 'utf8'),
          stat(`/proc/${identity.pid}/fd/${stream.descriptor}`, { bigint: true }),
        ]);
        if (
          boot.trim() !== identity.boot ||
          fields[19] !== identity.start ||
          Number(fields[1]) !== process.pid ||
          Number(fields[2]) !== identity.group ||
          Number(fields[3]) !== identity.group ||
          stableKeys.some((key) => producer[key] !== stream.original[key])
        )
          throw new OutputRefusal('Original output producer or descriptor identity changed');
      } catch (error) {
        const missing =
          error instanceof Error && ['ENOENT', 'ESRCH', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '');
        if (!missing || !(await waitForOriginalClosingGroup())) throw error;
        // Losing /proc during natural exit is not EOF proof. Only a fresh
        // independent query of that same original group allows a final read;
        // repeat every input/file/parent/descriptor check without adopting a PID.
        return guard(stream, true);
      }
    }
    return current;
  };
  const guard = async (stream: Stream, afterOriginalExit = false): Promise<BigIntStats> => {
    await checkInputLifetime();
    return checkStream(stream, afterOriginalExit);
  };
  const readAt = async (stream: Stream, offset: number, length: number, bytes = Buffer.allocUnsafe(length)) => {
    phase = 'retained-read';
    let read = 0;
    while (read < length) {
      const result = await readDescriptor(() => stream.reader.read(bytes, read, length - read, offset + read));
      if (!result.bytesRead) throw new OutputRefusal('Original output retained bytes truncated');
      read += result.bytesRead;
    }
    return bytes.subarray(0, length);
  };
  const verifyPrefix = async (stream: Stream, bound?: OriginalExecutionPrefix[Channel]) => {
    phase = 'retained-prefix';
    if (bound && bound.bytes > stream.offset)
      throw new OutputRefusal('Original prefix is ahead of its consumed output');
    const prefix = createHash('sha256');
    const buffer = Buffer.allocUnsafe(Math.min(maximumVerificationRead, stream.offset));
    let offset = 0;
    const hashTo = async (end: number) => {
      while (offset < end) {
        const length = Math.min(buffer.length, end - offset);
        prefix.update(await readAt(stream, offset, length, buffer));
        offset += length;
      }
    };
    if (bound) {
      await hashTo(bound.bytes);
      if (prefix.copy().digest('hex') !== bound.sha256)
        throw new OutputRefusal('Original issued output prefix changed');
    }
    await hashTo(stream.offset);
    if (prefix.digest('hex') !== stream.hash.copy().digest('hex')) {
      phase = 'retained-prefix';
      throw new OutputRefusal('Original output retained prefix changed');
    }
  };
  /** All descriptor work remains ordered. Two consuming requests still refuse;
   * source-issued read-only checks queue and revalidate their own lifetime,
   * identities and retained bytes instead of poisoning a valid shared source. */
  const exclusive = async <T>(action: () => Promise<T>, inspection = false): Promise<T> => {
    assertOpen();
    if (!inspection && consumptionPending) {
      refused = true;
      throw new OutputRefusal('Concurrent original output capture refused');
    }
    if (!inspection) consumptionPending = true;
    const predecessor = operationTail;
    let release = () => {};
    operationTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await predecessor;
    try {
      assertOpen();
      try {
        const result = await action();
        assertOpen();
        return result;
      } catch (error) {
        if (error instanceof OutputNotReady || error instanceof OutputClosed) throw error;
        refused = true;
        try {
          await retainFailure(error);
        } catch (persistence) {
          throw new AggregateError([error, persistence], 'Original private capture failure unresolved');
        }
        if (error instanceof OutputRefusal) throw error;
        throw new OutputRefusal('Original output capture identity or lifetime unavailable');
      }
    } finally {
      if (!inspection) consumptionPending = false;
      release();
    }
  };
  try {
    if (!Number.isSafeInteger(maximum) || maximum < 1) throw new OutputRefusal('Original output bound required');
    for (const channel of ['stdout', 'stderr'] as const) {
      const selected = input[channel];
      const original = await selected.writer.stat({ bigint: true });
      const parent = await lstat(dirname(selected.path), { bigint: true });
      if (
        !original.isFile() ||
        original.uid !== BigInt(process.getuid?.() ?? -1) ||
        original.nlink !== 1n ||
        (original.mode & 0o077n) !== 0n ||
        original.size !== 0n ||
        !parent.isDirectory() ||
        parent.uid !== BigInt(process.getuid?.() ?? -1) ||
        (parent.mode & 0o077n) !== 0n
      )
        throw new OutputRefusal('Original private empty output descriptor required');
      const reader = await open(selected.path, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stream: Stream = {
        path: selected.path,
        writer: selected.writer,
        reader,
        original,
        parent,
        descriptor: channel === 'stdout' ? 1 : 2,
        offset: 0,
        hash: createHash('sha256'),
      };
      streams[channel] = stream;
      await guard(stream);
    }
    const issueCompletion = (result: Pick<OriginalOutputCompletion, Channel>) => {
      const completion = Object.freeze({
        ...result,
        originalGroupClosed: true as const,
        applyRpcQualified: false as const,
        originalInsertQualified: false as const,
      });
      completionOrigins.set(completion, {
        output,
        identity,
        directory,
        assertValid: () => {
          if (refused) throw new Error('Original completion source is refused');
        },
      });
      closedOutputInputs.set(completion, () =>
        exclusive(async () => {
          const inputs: Record<string, import('./original-input-monitor').OriginalInputBinding> = {};
          for (const channel of ['stdout', 'stderr'] as const) {
            const stream = streams[channel];
            await guard(stream);
            await verifyPrefix(stream);
            const metadata = await readDescriptor(() => stream.reader.stat({ bigint: true }));
            if (
              metadata.size !== BigInt(completion[channel].bytes) ||
              stream.hash.copy().digest('hex') !== completion[channel].sha256
            )
              throw new OutputRefusal('Original closed output extent changed');
            inputs[channel] = Object.freeze({
              path: stream.path,
              sha256: completion[channel].sha256,
              expectedIdentity: Object.freeze(
                Object.fromEntries(
                  ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].map((key) => [
                    key,
                    String(metadata[key as keyof typeof metadata]),
                  ]),
                ),
              ) as import('./original-input-monitor').OriginalInputBinding['expectedIdentity'],
              expectedParentIdentity: Object.freeze(
                Object.fromEntries(
                  ['dev', 'ino', 'uid', 'mode'].map((key) => [
                    key,
                    String(stream.parent[key as keyof typeof stream.parent]),
                  ]),
                ),
              ) as import('./original-input-monitor').OriginalInputBinding['expectedParentIdentity'],
            });
            await guard(stream);
          }
          readOriginalExecutionCompletion(output, completion);
          return Object.freeze(inputs);
        }, true),
      );
      return completion;
    };
    const output: OriginalExecutionOutput = Object.freeze({
      read: (channel: Channel) =>
        exclusive(async () => {
          if (channel !== 'stdout' && channel !== 'stderr') throw new OutputRefusal('Original output channel required');
          const stream = streams[channel];
          const before = await guard(stream);
          await verifyPrefix(stream);
          const length = Math.min(maximumChunk, Number(before.size) - stream.offset);
          const bytes = await readAt(stream, stream.offset, length);
          await guard(stream);
          // Include these exact bytes in the checked prefix before publishing them.
          const check = await readAt(stream, stream.offset, length);
          if (!bytes.equals(check)) throw new OutputRefusal('Original output bytes changed during read');
          await verifyPrefix(stream);
          assertOpen();
          if (!length) return null;
          const offset = stream.offset;
          stream.offset += length;
          stream.hash.update(bytes);
          const chunk = Object.freeze({ offset, endOffset: stream.offset, bytes, sha256: digest(bytes) });
          chunkOrigins.set(chunk, {
            output,
            identity,
            directory,
            channel,
            bytes: Buffer.from(bytes),
            assertValid: () => {
              if (refused) throw new Error('Original output record source is refused');
            },
          });
          return chunk;
        }),
      finish: async () => {
        assertOpen();
        // Readiness can be polled; it neither renews the budget nor admits EOF.
        if (!(await groupClosed())) throw new OutputRefusal('Original output producer group remains live');
        return exclusive(async () => {
          const result = {} as Record<Channel, Readonly<{ bytes: number; sha256: string }>>;
          for (const channel of ['stdout', 'stderr'] as const) {
            const stream = streams[channel];
            const before = await guard(stream);
            if (before.size !== BigInt(stream.offset)) throw new OutputNotReady('Original output unconsumed');
            await verifyPrefix(stream);
            const after = await guard(stream);
            if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
              throw new OutputRefusal('Original output changed after producer closure');
            result[channel] = Object.freeze({ bytes: stream.offset, sha256: stream.hash.copy().digest('hex') });
          }
          return issueCompletion(result);
        });
      },
    });
    closedReaders.set(output, () =>
      exclusive(async () => {
        // Two full lifetime checks bracket the complete descriptor transaction.
        // Each channel still has independent identity, extent, byte and closure checks.
        await checkInputLifetime();
        const captureChannel = async (stream: Stream) => {
          if (stream.offset !== 0) throw new OutputRefusal('Original closed output already consumed');
          const before = await checkStream(stream, true);
          if (before.size > BigInt(maximumChunk)) throw new OutputRefusal('Original closed output exceeds chunk bound');
          return { before, bytes: await readAt(stream, 0, Number(before.size)) };
        };
        const stdoutCapture = await captureChannel(streams.stdout);
        const stderrCapture = await captureChannel(streams.stderr);
        await checkInputLifetime();
        const verifyChannel = async (stream: Stream, { before, bytes }: Awaited<ReturnType<typeof captureChannel>>) => {
          const after = await checkStream(stream, true);
          if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
            throw new OutputRefusal('Original output changed after producer closure');
          if (!bytes.equals(await readAt(stream, 0, bytes.length)))
            throw new OutputRefusal('Original output bytes changed during read');
        };
        await verifyChannel(streams.stdout, stdoutCapture);
        await verifyChannel(streams.stderr, stderrCapture);
        assertOpen();
        const { bytes: stdout } = stdoutCapture;
        const { bytes: stderr } = stderrCapture;
        streams.stdout.offset = stdout.length;
        streams.stdout.hash.update(stdout);
        streams.stderr.offset = stderr.length;
        streams.stderr.hash.update(stderr);
        return Object.freeze({
          stdout,
          stderr,
          completion: issueCompletion({
            stdout: Object.freeze({ bytes: stdout.length, sha256: digest(stdout) }),
            stderr: Object.freeze({ bytes: stderr.length, sha256: digest(stderr) }),
          }),
        });
      }),
    );
    prefixReaders.set(output, (expected) =>
      exclusive(async () => {
        const result = {} as Record<Channel, Readonly<{ bytes: number; sha256: string }>>;
        for (const channel of ['stdout', 'stderr'] as const) {
          const stream = streams[channel];
          await guard(stream);
          await verifyPrefix(stream, expected?.[channel]);
          await guard(stream);
          await verifyPrefix(stream);
          result[channel] = Object.freeze({ bytes: stream.offset, sha256: stream.hash.copy().digest('hex') });
        }
        if (expected) return expected;
        const prefix: OriginalExecutionPrefix = Object.freeze({
          schemaVersion: 1,
          kind: 'original-execution-output-prefix',
          identity,
          directory,
          stdout: result.stdout,
          stderr: result.stderr,
          applyRpcQualified: false,
          originalInsertQualified: false,
        });
        prefixOrigins.set(prefix, output);
        return prefix;
      }, true),
    );
    return { output, close };
  } catch (error) {
    await close();
    if (error instanceof OutputRefusal) throw error;
    throw new OutputRefusal('Original output descriptor admission unavailable');
  }
}
