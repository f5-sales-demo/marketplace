import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { acquireProcessLock, assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import { cleanupVerificationPlan, cleanupVerificationReceipt } from './cleanup-verification-files';
import { TerraformCommandError, type TerraformFailureCategory, terraformFailureCategories } from './failure';
import { freezeAdmittedCaptureInputs } from './installed-capture-context';
import { monitorOriginalInputs, type OriginalInputBinding } from './original-input-monitor';
import { hasReviewedDataSources, projectReviewedDataSources } from './reviewed-data-sources';
import { type AbsentGcpCreateSource, assertAbsentGcpCreateSource } from './unreleased-gcp-create';

export interface OriginalTerraformPlanSource {
  readonly schemaVersion: 1;
  readonly kind: 'original-terraform-plan-source';
  readonly directory: string;
  readonly planSha256: string;
}
export interface OriginalTerraformPlanExpectation {
  directory: string;
  engine: 'terraform';
  deploymentId: string;
  scope: Deployment['scope'];
  terraformVersion: string;
  backendIdentity: string;
}
export interface OriginalTerraformPlanProjection {
  readonly schemaVersion: 1;
  readonly kind: 'original-terraform-resource-plan';
  readonly directory: string;
  readonly scope: Readonly<Deployment['scope']>;
  readonly terraformVersion: string;
  readonly receipt: Readonly<PlanReceipt>;
  readonly resources: readonly Readonly<{
    address: string;
    type: string;
    mode: 'managed' | 'data';
    actions: readonly string[];
    fields: Readonly<
      Record<
        string,
        { status: 'unknown' | 'unavailable' } | { status: 'known'; value: string | number | boolean | null }
      >
    >;
  }>[];
  readonly executionAuthorized: false;
}
type OriginalSourceLease = {
  projection: OriginalTerraformPlanProjection;
  assertOriginal(): Promise<void>;
  active: boolean;
};
const originalPlanSources = new WeakMap<object, OriginalSourceLease>();
const originalPlanProjections = new WeakMap<object, OriginalSourceLease>();
/** Exact same active source lease; synchronous compilation still requires prior async input checks. */
export function assertOriginalTerraformPlanSourceProjection(source: unknown, projection: unknown): void {
  const left = source && typeof source === 'object' ? originalPlanSources.get(source) : undefined;
  const right = projection && typeof projection === 'object' ? originalPlanProjections.get(projection) : undefined;
  if (!left?.active || left !== right)
    throw new Error('Original owning Terraform source and projection differ or retired');
}
/** Attest the original live view returned by this issuer; serialized and copied projections refuse. */
export async function assertOriginalTerraformPlanProjection(projection: unknown): Promise<void> {
  const lease = projection && typeof projection === 'object' ? originalPlanProjections.get(projection) : undefined;
  if (!lease?.active) throw new Error('Original owning Terraform projection is unavailable or retired');
  await lease.assertOriginal();
  if (!lease.active) throw new Error('Original owning Terraform projection retired during inspection');
  await lease.assertOriginal();
  if (!lease.active) throw new Error('Original owning Terraform projection retired during inspection');
}

function freezeOriginalPlan<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeOriginalPlan(child);
    Object.freeze(value);
  }
  return value;
}
/** Only this module's owning runner can issue a source. Copies and retired invocations cannot attest it. */
export async function readOriginalTerraformPlanSource(
  source: unknown,
  expected: OriginalTerraformPlanExpectation,
): Promise<OriginalTerraformPlanProjection> {
  const lease = source && typeof source === 'object' ? originalPlanSources.get(source) : undefined;
  if (!lease?.active) throw new Error('Original owning Terraform plan source is unavailable or retired');
  expected = structuredClone(expected);
  const value = lease.projection;
  if (
    expected.engine !== 'terraform' ||
    expected.scope?.cloud !== 'gcp' ||
    value.directory !== expected.directory ||
    value.receipt.deploymentId !== expected.deploymentId ||
    canonical(value.scope) !== canonical(expected.scope) ||
    value.terraformVersion !== expected.terraformVersion ||
    value.receipt.backendIdentity !== expected.backendIdentity
  )
    throw new Error('Original owning Terraform plan scope differs');
  await lease.assertOriginal();
  if (!lease.active) throw new Error('Original owning Terraform plan source retired during inspection');
  await lease.assertOriginal();
  if (!lease.active) throw new Error('Original owning Terraform plan source retired during inspection');
  return value;
}

export interface Invocation {
  cwd: string;
  args: string[];
  env: Record<string, string | undefined>;
  signal?: AbortSignal;
  /** Read-only original plan source; issued only by the opted-in owning GCP runner for this apply. */
  originalPlanSource?: OriginalTerraformPlanSource;
}
export type Executor = (
  request: Invocation,
) => Promise<{ code: number; stdout: string; failureCategory?: TerraformFailureCategory }>;
export interface Deployment {
  schemaVersion: 1;
  deploymentId: string;
  stage?: string;
  engine: 'terraform';
  scope: { cloud: 'aws' | 'azure' | 'gcp'; account: string; region: string };
  terraformVersion: string;
  configuration: string;
  providerLock: string;
  backendIdentity: string;
}
interface Manifest extends Omit<Deployment, 'configuration' | 'providerLock'> {
  configurationSha256: string;
  providerLockSha256: string;
}
export interface TerraformActionIntent {
  address: string;
  type: string;
  providerName: string;
  configValuesSha256: string;
}
export interface AppliedResourceProjection {
  schemaVersion: 1;
  planSha256: string;
  stateSha256: string;
  lineage: string;
  serial: number;
  resources: Record<string, Record<string, unknown> | null>;
}
export interface ApplyAttemptResourceProjection extends AppliedResourceProjection {
  applyState: 'applying' | 'applied';
}
export interface NoChangeResourceProjection extends AppliedResourceProjection {
  applyState: 'planned';
  observation: 'no-change';
}
export interface PlannedStateResourceProjection extends AppliedResourceProjection {
  applyState: 'planned';
  observation: 'planned-state';
}
export interface CurrentResourcePlanSnapshot {
  schemaVersion: 1;
  receipt: PlanReceipt;
  checkpoint: ApplyCheckpoint;
}
export interface ApplyCheckpoint {
  schemaVersion: 1;
  planSha256: string;
  state: 'planned' | 'applying' | 'applied';
}
export interface PlanReceipt {
  schemaVersion: 1;
  deploymentId: string;
  engine: 'terraform';
  backendIdentity: string;
  configurationSha256: string;
  providerLockSha256: string;
  planSha256: string;
  changes: Array<{ address: string; type: string; actions: string[] }>;
  noChanges: boolean;
  actionInvocations?: TerraformActionIntent[];
  operation?: 'destroy';
}
const cliConfig = 'provider_installation {\n  direct {}\n}\ndisable_checkpoint = true\n';
const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
type Json = Record<string, unknown>;
function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Terraform JSON object is malformed');
  return value as Json;
}
function decode(value: string): Json {
  try {
    return object(
      JSON.parse(value, (_key, parsed, context?: { source?: string }) => {
        // Provider identities can be uint64 JSON numbers. Preserve their original
        // decimal bytes before Number rounding can change an owning identity.
        if (typeof parsed === 'number' && Number.isInteger(parsed) && !Number.isSafeInteger(parsed)) {
          if (!context?.source || !/^-?\d+$/.test(context.source))
            throw new Error('Exact Terraform integer representation unavailable');
          return context.source;
        }
        return parsed;
      }),
    );
  } catch {
    throw new Error('Terraform returned malformed JSON');
  }
}
const safeId = /^[a-z][a-z0-9-]{0,62}$/;
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function changeActions(value: unknown, output = false): string[] {
  const allowed = output
    ? ['no-op', 'create', 'update', 'delete']
    : ['no-op', 'read', 'create', 'update', 'delete', 'delete,create', 'create,delete'];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'string' || item.includes(',')) ||
    !allowed.includes(value.join(','))
  )
    throw new Error('Terraform change actions are malformed or unsupported');
  return value as string[];
}

function validateActionIntent(intent: TerraformActionIntent): void {
  if (
    !intent ||
    Object.keys(intent).sort().join(',') !== 'address,configValuesSha256,providerName,type' ||
    Object.values(intent).some((value) => typeof value !== 'string') ||
    !/^[a-z][a-z0-9_]*$/.test(intent.type) ||
    !new RegExp(`^action\\.${intent.type}\\.[a-z][a-z0-9_]*(?:\\["[a-z][a-z0-9_-]*"\\])?$`).test(intent.address) ||
    !/^[a-z0-9.-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(intent.providerName) ||
    !/^[a-f0-9]{64}$/.test(intent.configValuesSha256)
  )
    throw new Error('Explicit action address, provider and configuration digest required');
}
function allFalse(value: unknown): boolean {
  return value === false || (value !== null && typeof value === 'object' && Object.values(value).every(allFalse));
}
/** Terraform 1.16 JSON action invocations; never export config_values or sensitivity maps. */
function inspectActionInvocations(plan: Json, expected?: TerraformActionIntent): TerraformActionIntent[] {
  const invocations = plan.action_invocations === undefined ? [] : plan.action_invocations;
  const deferred = plan.deferred_action_invocations === undefined ? [] : plan.deferred_action_invocations;
  if (
    !Array.isArray(invocations) ||
    !Array.isArray(deferred) ||
    deferred.length ||
    invocations.length !== (expected ? 1 : 0)
  )
    throw new Error('Terraform actions are unrequested, missing, duplicated or deferred');
  if (!expected) return [];
  const action = object(invocations[0]);
  if (
    action.address !== expected.address ||
    action.type !== expected.type ||
    action.provider_name !== expected.providerName ||
    action.lifecycle_action_trigger !== undefined ||
    Object.keys(object(action.invoke_action_trigger)).length ||
    !allFalse(action.config_unknown) ||
    !allFalse(action.config_sensitive) ||
    digest(canonical(object(action.config_values))) !== expected.configValuesSha256
  )
    throw new Error('Terraform action identity, trigger or configuration differs');
  return [{ ...expected }];
}

async function privateDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (await realpath(path)) !== path
  )
    throw new Error('Terraform storage ownership is invalid');
  await chmod(path, 0o700);
}
async function privateRead(path: string): Promise<Buffer> {
  const stat = await lstat(path);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error('Terraform artifact ownership is invalid');
  return readFile(path);
}
export function terraformPlanAttemptArchive(directory: string, files: ReadonlyMap<string, Buffer>) {
  const inventory = Buffer.from(
    JSON.stringify(Object.fromEntries([...files].map(([name, bytes]) => [name, digest(bytes)]))),
  );
  return { path: join(directory, 'plan-history', digest(inventory)), inventory };
}

async function persist(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.new`;
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  await rename(temporary, path);
}

/** Gate failures never release an executor claim until the exact child has exited. */
export async function startTerraformGate(
  child: Bun.Subprocess<'pipe', 'pipe', 'pipe'>,
  acquire: () => Promise<() => Promise<void>>,
  timeoutMs = 15_000,
  killAfterMs = 5_000,
  transition: (phase: string) => Promise<void> = async () => {},
): Promise<() => Promise<void>> {
  let stopped = false;
  let failed = false;
  let release: (() => Promise<void>) | undefined;
  let releasing: Promise<void> | undefined;
  const releaseOnce = () => (releasing ??= release?.());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startup = (async () => {
    await transition('identity-pending');
    release = await acquire();
    if (failed) {
      if (stopped) await releaseOnce();
      throw new Error('Terraform executor gate startup deadline exceeded');
    }
    await transition('identity-persisted');
    if (failed) throw new Error('Terraform executor gate startup deadline exceeded');
    child.stdin.write('go\n');
    await child.stdin.flush();
    await child.stdin.end();
    await transition('gate-released');
    return release;
  })();
  try {
    return await Promise.race([
      startup,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Terraform executor gate startup deadline exceeded')), timeoutMs);
      }),
    ]);
  } catch (error) {
    failed = true;
    // No SIGCONT or unrelated-process manipulation, including on managed hosts.
    try {
      child.kill('SIGKILL');
    } catch {
      /* Exit evidence below remains mandatory. */
    }
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        child.exited,
        new Promise<never>((_, reject) => {
          exitTimer = setTimeout(
            () => reject(new Error('Terraform executor stop unresolved; recovery remains blocked')),
            killAfterMs,
          );
        }),
      ]);
      stopped = true;
      if (release) await releaseOnce();
      await transition('startup-failed-child-exited');
    } finally {
      if (exitTimer) clearTimeout(exitTimer);
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function terraformExecutor(
  limits = {
    timeoutMs: 900_000,
    applyTimeoutMs: 3_600_000,
    maxOutputBytes: 64 * 1024 * 1024,
    killAfterMs: 5_000,
    startupTimeoutMs: 15_000,
  } as {
    timeoutMs: number;
    applyTimeoutMs: number;
    maxOutputBytes: number;
    killAfterMs: number;
    startupTimeoutMs?: number;
  },
  retainFailure = false,
): Executor {
  return async ({ cwd, args, env, signal }) => {
    signal?.throwIfAborted();
    const child = Bun.spawn(
      [
        '/bin/sh',
        '-c',
        'umask 077; IFS= read -r gate && test "$gate" = go && exec "$@"',
        'ce-terraform',
        'terraform',
        ...args,
      ],
      {
        cwd,
        env,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const invocationId = randomUUID();
    const transition = async (phase: string) => {
      if (!retainFailure) return;
      const directory = join(cwd, 'executor-diagnostics');
      await privateDirectory(directory);
      const claim = await privateRead(join(cwd, '.terraform-executor-lock', 'claim.json')).then(
        (bytes) => JSON.parse(bytes.toString('utf8')),
        () => undefined,
      );
      const executable = Bun.which('terraform', { cwd, PATH: env.PATH });
      await persist(join(directory, `${invocationId}-${phase}.json`), {
        schemaVersion: 1,
        invocationId,
        phase,
        observedAt: new Date().toISOString(),
        pid: child.pid,
        operation: args[0],
        launcher: '/bin/sh',
        executable,
        executableSha256: executable ? digest(await readFile(executable)) : undefined,
        executorIdentity: claim?.pid === child.pid ? claim : undefined,
      });
    };
    const releaseExecutor = await startTerraformGate(
      child,
      () => acquireProcessLock(join(cwd, '.terraform-executor-lock'), child.pid),
      limits.startupTimeoutMs ?? 15_000,
      limits.killAfterMs,
      transition,
    );
    let failure: string | undefined;
    let escalation: ReturnType<typeof setTimeout> | undefined;
    const stop = (reason: string) => {
      if (failure) return;
      failure = reason;
      child.kill('SIGTERM');
      escalation = setTimeout(() => child.kill('SIGKILL'), limits.killAfterMs);
    };
    const abort = () => stop('Terraform operation cancelled');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timeoutMs = args[0] === 'apply' ? limits.applyTimeoutMs : limits.timeoutMs;
    const timer = setTimeout(() => stop('Terraform operation deadline exceeded'), timeoutMs);
    const categories = new Set<TerraformFailureCategory>();
    const collect = async (stream: ReadableStream<Uint8Array>, retain: boolean, classify = false) => {
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      let tail = '';
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limits.maxOutputBytes) stop('Terraform response exceeded size limit');
          if (retain && !failure) chunks.push(value);
          if (classify && !failure) {
            // Keep only enough context to recognize an error code split across stream chunks.
            const text = tail + Buffer.from(value).toString('utf8');
            for (const category of terraformFailureCategories(text)) categories.add(category);
            tail = text.slice(-512);
          }
        }
      } finally {
        reader.releaseLock();
      }
      return retain && !failure ? Buffer.concat(chunks).toString('utf8') : '';
    };
    try {
      const [stdout, stderr, code] = await Promise.all([
        collect(child.stdout, true),
        collect(child.stderr, retainFailure, true),
        child.exited,
      ]);
      if (failure) throw new Error(failure);
      if (code !== 0 && args[0] === 'validate') {
        try {
          const diagnostics = JSON.parse(stdout).diagnostics;
          if (Array.isArray(diagnostics))
            for (const item of diagnostics)
              if (item?.severity === 'error' && typeof item.summary === 'string')
                for (const category of terraformFailureCategories(`Error: ${item.summary}`)) categories.add(category);
        } catch {
          // Malformed validation output remains unknown; never fall back to exporting it.
        }
      }
      const failureCategory = categories.size === 1 ? [...categories][0] : 'unknown';
      if (code !== 0 && retainFailure) {
        // Both streams can contain bootstrap or provider credentials. Never return this record.
        await privateDirectory(cwd);
        const directory = join(cwd, 'failure-diagnostics');
        await privateDirectory(directory);
        await persist(join(directory, `${randomUUID()}.json`), {
          schemaVersion: 1,
          observedAt: new Date().toISOString(),
          operation: args[0],
          exitCode: code,
          category: failureCategory,
          stdout,
          stderr,
        });
      }
      return code === 0 ? { code, stdout } : { code, stdout: '', failureCategory };
    } catch {
      stop('Terraform process failed');
      await child.exited;
      throw new Error(failure ?? 'Terraform process failed');
    } finally {
      clearTimeout(timer);
      if (escalation) clearTimeout(escalation);
      signal?.removeEventListener('abort', abort);
      await releaseExecutor?.();
    }
  };
}

function validateResourceSelections(selections: Record<string, string[]>): void {
  if (
    !selections ||
    typeof selections !== 'object' ||
    Array.isArray(selections) ||
    !Object.keys(selections).length ||
    Object.entries(selections).some(
      ([address, fields]) =>
        !/^(?:data\.)?[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address) ||
        !Array.isArray(fields) ||
        !fields.length ||
        new Set(fields).size !== fields.length ||
        fields.some(
          (field) =>
            typeof field !== 'string' ||
            !/^[a-z][a-z0-9_]*(?:\.(?:[a-z][a-z0-9_]*|0|[1-9][0-9]*))*$/.test(field) ||
            field.split('.').some((part) => ['__proto__', 'constructor', 'prototype'].includes(part)),
        ),
    )
  )
    throw new Error('Explicit root resource addresses and unique fields with explicit paths are required');
}
function projectResourceFields(values: Json, sensitivity: unknown, fields: string[]): Record<string, unknown> {
  const nonsensitive = (value: unknown): boolean =>
    value === undefined ||
    value === false ||
    (value !== null && typeof value === 'object' && Object.values(value).every(nonsensitive));
  const selected: Record<string, unknown> = {};
  for (const field of fields) {
    let value: unknown = values;
    let marker: unknown = sensitivity;
    const parts = field.split('.');
    for (const [index, part] of parts.entries()) {
      if (
        marker === true ||
        !value ||
        typeof value !== 'object' ||
        !Object.hasOwn(value, part) ||
        (Array.isArray(value) && !(part === 'length' && index === parts.length - 1) && !/^(0|[1-9][0-9]*)$/.test(part))
      )
        throw new Error('Terraform resource field is unavailable or sensitive');
      // An explicit array count exports structure only, never sensitive child values.
      marker =
        Array.isArray(value) && part === 'length'
          ? false
          : marker !== null && typeof marker === 'object'
            ? (marker as Record<string, unknown>)[part]
            : marker;
      value = (value as Record<string, unknown>)[part];
    }
    if (!nonsensitive(marker)) throw new Error('Terraform resource field is unavailable or sensitive');
    selected[field] = value;
  }
  return selected;
}

function projectAppliedStateSnapshot(
  state: Json,
  identity: Json,
  terraformVersion: string,
  receipt: PlanReceipt,
  selections: Record<string, string[]>,
): AppliedResourceProjection['resources'] {
  // Terraform emits only format_version for an empty state. The private raw
  // snapshot must independently prove its version and absence of resources
  // and outputs; an incomplete populated summary cannot use this exception.
  const minimalEmptyState =
    Object.keys(state).length === 1 &&
    state.format_version === '1.0' &&
    identity.version === 4 &&
    identity.terraform_version === terraformVersion &&
    Array.isArray(identity.resources) &&
    identity.resources.length === 0 &&
    identity.outputs !== null &&
    typeof identity.outputs === 'object' &&
    !Array.isArray(identity.outputs) &&
    Object.keys(identity.outputs).length === 0;
  if (state.format_version !== '1.0' || (state.terraform_version !== terraformVersion && !minimalEmptyState))
    throw new Error('Terraform state format or version changed');
  const module = object(object(state.values ?? {}).root_module ?? {});
  const resources = module.resources ?? [];
  if (!Array.isArray(resources)) throw new Error('Terraform state resource identities unavailable');
  if (
    (Array.isArray(module.child_modules) && module.child_modules.length) ||
    resources
      .map(object)
      .some((resource) => typeof resource.address !== 'string' || !Object.hasOwn(selections, resource.address))
  )
    throw new Error('Foreign state resource requires reconciliation');
  const result: AppliedResourceProjection['resources'] = {};
  for (const [address, fields] of Object.entries(selections)) {
    const reviewed = receipt.changes.filter((change) => change.address === address);
    if (reviewed.length !== 1) throw new Error('Terraform state resource is outside the reviewed plan');
    const matches = resources.map(object).filter((resource) => resource.address === address);
    if (matches.length > 1) throw new Error('Terraform state resource identity is ambiguous');
    if (!matches.length) {
      result[address] = null;
      continue;
    }
    const resource = matches[0];
    if (
      resource.mode !== (address.startsWith('data.') ? 'data' : 'managed') ||
      resource.type !== reviewed[0].type ||
      resource.type !== address.split('.')[address.startsWith('data.') ? 1 : 0]
    )
      throw new Error('Terraform state resource differs from reviewed identity');
    if (!Object.hasOwn(resource, 'sensitive_values')) throw new Error('Terraform state sensitivity unavailable');
    result[address] = projectResourceFields(object(resource.values), resource.sensitive_values, fields);
  }

  return result;
}

function owningRunnerEnvironment(
  directory: string,
  ambient: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const environment = Object.fromEntries(Object.entries(ambient).filter(([key]) => !key.startsWith('TF_')));
  return {
    ...environment,
    TF_CLI_CONFIG_FILE: join(directory, 'deployment.tfrc'),
    TF_DATA_DIR: join(directory, '.terraform'),
    TF_IN_AUTOMATION: '1',
    TF_INPUT: '0',
    TF_WORKSPACE: 'default',
  };
}

/** Compiled read-only adapter. Its executor must isolate its own reader lock;
 * the original failed executor lock and capture flags are never reclaimed. */
export interface CaptureCleanupInspection {
  readonly directory: string;
  readonly inputs: Readonly<Record<string, OriginalInputBinding>>;
  readonly receipt: PlanReceipt;
  readonly selections: Record<string, string[]>;
  readonly environment: Record<string, string | undefined>;
  readonly execute: Executor;
  assertIndependentClosure(): Promise<void>;
}

/** Inspect an original interrupted create without runner resume or writer admission.
 * This produces restricted ownership evidence only, never cleanup authorization. */
export async function readCaptureCleanupAttemptResourceFields(
  input: CaptureCleanupInspection,
  signal?: AbortSignal,
): Promise<ApplyAttemptResourceProjection> {
  const directory = input.directory;
  const receipt = structuredClone(input.receipt);
  const selections = structuredClone(input.selections);
  const bindings = structuredClone(input.inputs);
  const environment = owningRunnerEnvironment(directory, input.environment);
  const execute = input.execute;
  const closure = input.assertIndependentClosure.bind(input);
  const files = [
    'deployment.json',
    'main.tf.json',
    '.terraform.lock.hcl',
    'deployment.tfrc',
    'terraform.tfstate',
    'plan-receipt.json',
    'saved.tfplan',
  ];
  const locks = ['claim.json', 'lifetime.json', 'capture-unresolved.json'];
  const required = [...files, ...locks.map((name) => `lock:${name}`)];
  validateResourceSelections(selections);
  if (
    !isAbsolute(directory) ||
    resolve(directory) !== directory ||
    execute === executeTerraform ||
    canonical(Object.keys(bindings).sort()) !== canonical(required.sort()) ||
    required.some((name) => {
      const expected = name.startsWith('lock:')
        ? join(directory, '.terraform-executor-lock', name.slice(5))
        : join(directory, name);
      return (
        bindings[name].path !== expected || !bindings[name].expectedIdentity || !bindings[name].expectedParentIdentity
      );
    }) ||
    receipt.schemaVersion !== 1 ||
    receipt.engine !== 'terraform' ||
    receipt.operation !== undefined ||
    receipt.noChanges !== false ||
    (receipt.actionInvocations !== undefined &&
      (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
    !Array.isArray(receipt.changes) ||
    receipt.changes.length !== Object.keys(selections).length ||
    receipt.changes.some(
      (row) => !row || !Object.hasOwn(selections, row.address) || canonical(row.actions) !== canonical(['create']),
    ) ||
    new Set(receipt.changes.map((row) => row.address)).size !== receipt.changes.length
  )
    throw new Error('Exact original read-only capture inspection required');
  const monitor = await monitorOriginalInputs(bindings);
  const assertClosed = async () => {
    signal?.throwIfAborted();
    await monitor.assertOriginal();
    await assertExecutorProcessGroupAbsent(join(directory, '.terraform-executor-lock'));
    await closure();
    await monitor.assertOriginal();
    signal?.throwIfAborted();
  };
  try {
    await assertClosed();
    const snapshots = new Map<string, Buffer>();
    for (const name of files) snapshots.set(name, await privateRead(join(directory, name)));
    const raw = (name: string) => {
      const value = snapshots.get(name);
      if (!value) throw new Error('Original capture inspection snapshot unavailable');
      return value;
    };
    const manifest = decode(raw('deployment.json').toString());
    const checkpoint = decode(raw('plan-receipt.json').toString());
    const identity = decode(raw('terraform.tfstate').toString());
    if (
      manifest.schemaVersion !== 1 ||
      manifest.engine !== 'terraform' ||
      manifest.deploymentId !== receipt.deploymentId ||
      manifest.backendIdentity !== receipt.backendIdentity ||
      manifest.configurationSha256 !== receipt.configurationSha256 ||
      manifest.providerLockSha256 !== receipt.providerLockSha256 ||
      digest(raw('main.tf.json')) !== receipt.configurationSha256 ||
      digest(raw('.terraform.lock.hcl')) !== receipt.providerLockSha256 ||
      digest(raw('deployment.tfrc')) !== digest(cliConfig) ||
      digest(raw('saved.tfplan')) !== receipt.planSha256 ||
      canonical(checkpoint.receipt) !== canonical(receipt) ||
      !['applying', 'applied'].includes(String(checkpoint.state)) ||
      identity.version !== 4 ||
      typeof identity.lineage !== 'string' ||
      !identity.lineage.trim() ||
      !Number.isSafeInteger(identity.serial) ||
      (identity.serial as number) < 0 ||
      !Array.isArray(identity.resources)
    )
      throw new Error('Original interrupted create or state binding differs');
    const seen = new Set<string>();
    for (const value of identity.resources) {
      const row = object(value);
      if (row.mode === 'data') continue;
      const address = `${row.type}.${row.name}`;
      if (
        row.mode !== 'managed' ||
        row.module !== undefined ||
        !Object.hasOwn(selections, address) ||
        seen.has(address) ||
        !Array.isArray(row.instances) ||
        row.instances.length !== 1 ||
        object(row.instances[0]).deposed !== undefined ||
        object(row.instances[0]).index_key !== undefined
      )
        throw new Error('Original interrupted state resource is ambiguous or foreign');
      seen.add(address);
    }
    await assertClosed();
    const run = async (args: string[]) => {
      await assertClosed();
      const result = await execute({ cwd: directory, args, env: environment, signal });
      await assertClosed();
      if (result.code !== 0) throw new Error('Original read-only capture inspection command failed');
      return decode(result.stdout);
    };
    const version = await run(['version', '-json']);
    if (typeof manifest.terraformVersion !== 'string' || version.terraform_version !== manifest.terraformVersion)
      throw new Error('Original capture inspection Terraform version changed');
    let state = await run(['show', '-json', 'terraform.tfstate']);
    if (hasReviewedDataSources(identity, state, Object.keys(selections))) {
      const plan = await run(['show', '-json', 'saved.tfplan']);
      state = projectReviewedDataSources(
        decode(raw('main.tf.json').toString()),
        plan,
        identity,
        state,
        manifest.terraformVersion,
      );
    }
    const resources = projectAppliedStateSnapshot(state, identity, manifest.terraformVersion, receipt, selections);
    await assertClosed();
    return {
      schemaVersion: 1,
      applyState: checkpoint.state as 'applying' | 'applied',
      planSha256: receipt.planSha256,
      stateSha256: digest(raw('terraform.tfstate')),
      lineage: identity.lineage,
      serial: identity.serial as number,
      resources,
    };
  } finally {
    monitor.close();
  }
}

/** Fixed argv wrapper sets child permissions without changing the host's umask. */
export const executeTerraform = terraformExecutor(undefined, true);

/** Compiled recovery adapter only; never accepted as conversational/tool input.
 * Domain adapters independently verify live ownership and all original reader groups.
 * This admits destroy-only work without resolving or deleting a failed capture claim.
 */
export interface CaptureCleanupVerification {
  readonly schemaVersion: 1;
  readonly kind: 'applied-destroy-state-verification';
  readonly checkpoint: OriginalInputBinding;
  readonly state: Readonly<{ sha256: string; lineage: string; serial: number }>;
}
export interface EmptyOriginalCaptureCleanupVerification {
  readonly schemaVersion: 1;
  readonly kind: 'original-empty-create-state-verification';
  readonly checkpoint: OriginalInputBinding;
  readonly savedPlan: OriginalInputBinding;
  readonly receipt: PlanReceipt;
}
export interface CaptureCleanupRecovery {
  readonly deploymentId: string;
  readonly deploymentManifestSha256: string;
  readonly state: Readonly<{ sha256: string; lineage: string; serial: number }>;
  readonly resources: readonly Readonly<{ address: string; id: string }>[];
  readonly retainedLockInputs: Readonly<Record<string, OriginalInputBinding>>;
  readonly retainedLockSha256: Readonly<Record<'claim.json' | 'lifetime.json' | 'capture-unresolved.json', string>>;
  readonly verification?: CaptureCleanupVerification;
  readonly emptyOriginal?: EmptyOriginalCaptureCleanupVerification;
  assertIndependentClosure(): Promise<void>;
}

/** Original empty creates cannot grant apply. Verify their preserved original
 * binary/checkpoint independently of the current empty destroy journal. */
async function verifyEmptyOriginalCaptureCleanup(scope: CaptureCleanupRecovery, directory: string, manifest: unknown) {
  const proof = scope.emptyOriginal;
  const owner = object(manifest);
  const prefix = `${join(directory, 'capture-cleanup-verification')}/`;
  if (
    !proof ||
    scope.resources.length ||
    scope.verification ||
    proof.schemaVersion !== 1 ||
    proof.kind !== 'original-empty-create-state-verification' ||
    !proof.checkpoint.path.startsWith(prefix) ||
    !proof.savedPlan.path.startsWith(prefix) ||
    dirname(proof.savedPlan.path) !== dirname(proof.checkpoint.path) ||
    [proof.checkpoint, proof.savedPlan].some((binding) => (Number(binding.expectedIdentity?.mode) & 0o777) !== 0o400)
  )
    throw new Error('Original empty capture verification evidence required');
  const monitor = await monitorOriginalInputs({ checkpoint: proof.checkpoint, savedPlan: proof.savedPlan });
  try {
    const row = decode((await privateRead(proof.checkpoint.path)).toString());
    const receipt = proof.receipt;
    const bytes = await privateRead(join(directory, 'terraform.tfstate'));
    const state = decode(bytes.toString());
    if (
      !['applying', 'applied'].includes(String(row.state)) ||
      canonical(row.receipt) !== canonical(receipt) ||
      receipt.schemaVersion !== 1 ||
      receipt.engine !== 'terraform' ||
      receipt.operation !== undefined ||
      receipt.noChanges !== false ||
      (receipt.actionInvocations !== undefined &&
        (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length !== 0)) ||
      receipt.deploymentId !== scope.deploymentId ||
      receipt.deploymentId !== owner.deploymentId ||
      receipt.backendIdentity !== owner.backendIdentity ||
      receipt.configurationSha256 !== owner.configurationSha256 ||
      receipt.providerLockSha256 !== owner.providerLockSha256 ||
      !Array.isArray(receipt.changes) ||
      !receipt.changes.length ||
      receipt.changes.some((change) => canonical(change.actions) !== canonical(['create'])) ||
      digest(await privateRead(proof.savedPlan.path)) !== receipt.planSha256 ||
      digest(bytes) !== scope.state.sha256 ||
      state.version !== 4 ||
      state.terraform_version !== owner.terraformVersion ||
      state.lineage !== scope.state.lineage ||
      state.serial !== scope.state.serial ||
      !Array.isArray(state.resources) ||
      state.resources.length !== 0 ||
      !state.outputs ||
      typeof state.outputs !== 'object' ||
      Array.isArray(state.outputs) ||
      Object.keys(state.outputs).length !== 0
    )
      throw new Error('Original empty state, create checkpoint or binary differs');
    await monitor.assertOriginal();
  } finally {
    monitor.close();
  }
}

/** Internal lifecycle adapter. Cloud translators must validate scope before invoking it. */
export class TerraformRunner {
  #directory?: string;
  #manifest?: Manifest;
  #busy = false;
  #planSource: boolean;
  #cleanup?: CaptureCleanupRecovery;
  #unsubmitted?: AbsentGcpCreateSource;
  #cleanupEmpty = false;
  #cleanupMonitor?: Awaited<ReturnType<typeof monitorOriginalInputs>>;
  #verificationMonitor?: Awaited<ReturnType<typeof monitorOriginalInputs>>;
  constructor(
    readonly root: string,
    readonly execute: Executor = executeTerraform,
    cleanup?: CaptureCleanupRecovery,
    planSource?: 'gcp-resource-plan-v1',
    unsubmitted?: AbsentGcpCreateSource,
  ) {
    if (planSource !== undefined && (planSource !== 'gcp-resource-plan-v1' || execute === executeTerraform))
      throw new Error('Trusted versioned owning plan source requires its original executor');
    this.#planSource = planSource === 'gcp-resource-plan-v1';
    if (unsubmitted) {
      assertAbsentGcpCreateSource(
        unsubmitted,
        unsubmitted.owner,
        unsubmitted.deployment,
        unsubmitted.createReceipt as PlanReceipt,
      );
      if (
        cleanup ||
        execute === executeTerraform ||
        unsubmitted.reference.binding.path !== join(root, unsubmitted.reference.name)
      )
        throw new Error('Original no-submission verification requires its own local runner and qualified executor');
      this.#unsubmitted = unsubmitted;
    }
    if (!isAbsolute(root) || resolve(root) !== root) throw new Error('Terraform storage must be an absolute path');
    if (cleanup) {
      if (
        execute === executeTerraform ||
        !safeId.test(cleanup.deploymentId) ||
        !/^[a-f0-9]{64}$/.test(cleanup.deploymentManifestSha256) ||
        !/^[a-f0-9]{64}$/.test(cleanup.state.sha256) ||
        !cleanup.state.lineage ||
        !Number.isSafeInteger(cleanup.state.serial) ||
        cleanup.state.serial < 0 ||
        (!cleanup.resources.length && !cleanup.emptyOriginal) ||
        new Set(cleanup.resources.map((r) => r.address)).size !== cleanup.resources.length ||
        cleanup.resources.some((r) => !r.address || !r.id) ||
        typeof cleanup.assertIndependentClosure !== 'function' ||
        ['claim.json', 'lifetime.json', 'capture-unresolved.json'].some(
          (name) =>
            !/^[a-f0-9]{64}$/.test(
              cleanup.retainedLockSha256[name as keyof CaptureCleanupRecovery['retainedLockSha256']],
            ),
        )
      )
        throw new Error('Reviewed capture-independent cleanup scope and executor required');
      const empty = cleanup.emptyOriginal;
      if (
        empty &&
        (cleanup.resources.length ||
          cleanup.verification ||
          empty.schemaVersion !== 1 ||
          empty.kind !== 'original-empty-create-state-verification')
      )
        throw new Error('Original empty create verification scope required');
      const emptyInputs = empty
        ? freezeAdmittedCaptureInputs({ checkpoint: empty.checkpoint, savedPlan: empty.savedPlan })
        : undefined;
      const verification = cleanup.verification;
      if (
        verification &&
        (verification.schemaVersion !== 1 ||
          verification.kind !== 'applied-destroy-state-verification' ||
          !/^[a-f0-9]{64}$/.test(verification.state?.sha256 ?? '') ||
          verification.state.lineage !== cleanup.state.lineage ||
          !Number.isSafeInteger(verification.state.serial) ||
          verification.state.serial <= cleanup.state.serial)
      )
        throw new Error('Original applied cleanup verification scope required');
      const verificationInput = verification
        ? freezeAdmittedCaptureInputs({ checkpoint: verification.checkpoint }).checkpoint
        : undefined;
      this.#cleanup = Object.freeze({
        ...cleanup,
        state: Object.freeze({ ...cleanup.state }),
        resources: Object.freeze(cleanup.resources.map((r) => Object.freeze({ ...r }))),
        retainedLockInputs: freezeAdmittedCaptureInputs(cleanup.retainedLockInputs),
        retainedLockSha256: Object.freeze({ ...cleanup.retainedLockSha256 }),
        ...(verification && verificationInput
          ? {
              verification: Object.freeze({
                ...verification,
                checkpoint: verificationInput,
                state: Object.freeze({ ...verification.state }),
              }),
            }
          : {}),
        ...(empty && emptyInputs
          ? {
              emptyOriginal: Object.freeze({
                ...empty,
                checkpoint: emptyInputs.checkpoint,
                savedPlan: emptyInputs.savedPlan,
                receipt: freezeOriginalPlan(structuredClone(empty.receipt)),
              }),
            }
          : {}),
        assertIndependentClosure: cleanup.assertIndependentClosure,
      });
    }
  }
  async prepare(deployment: Deployment): Promise<void> {
    if (this.#unsubmitted) throw new Error('No-submission verification requires original resume only');
    if (this.#cleanup) throw new Error('Capture-independent cleanup cannot prepare a new deployment');
    if (deployment.schemaVersion !== 1 || deployment.engine !== 'terraform' || !safeId.test(deployment.deploymentId))
      throw new Error('Terraform deployment identity or owning engine is unsupported');
    if (deployment.stage !== undefined && !safeId.test(deployment.stage))
      throw new Error('Invalid Terraform stage identity');
    if (!/^\d+\.\d+\.\d+$/.test(deployment.terraformVersion) || !deployment.providerLock.trim())
      throw new Error('Exact Terraform version and provider lock are required');
    // Remote backend admission needs the cloud adapter's lock and identity validation.
    const configuration = decode(deployment.configuration);
    if (
      object(configuration.terraform ?? {}).backend ||
      object(configuration.terraform ?? {}).cloud ||
      deployment.backendIdentity !==
        `local:${deployment.deploymentId}${deployment.stage ? `:stage:${deployment.stage}` : ''}`
    )
      throw new Error('This runner currently admits isolated local backends only');
    if (
      !deployment.scope.account ||
      !deployment.scope.region ||
      !['aws', 'azure', 'gcp'].includes(deployment.scope.cloud)
    )
      throw new Error('Explicit deployment scope is required');
    await privateDirectory(this.root);
    const directory = join(this.root, deployment.deploymentId);
    await mkdir(directory, { mode: 0o700 }); // An existing deployment must be resumed, never overwritten.
    const { configuration: source, providerLock, ...identity } = deployment;
    const manifest = { ...identity, configurationSha256: digest(source), providerLockSha256: digest(providerLock) };
    await writeFile(join(directory, 'main.tf.json'), source, { mode: 0o600, flag: 'wx' });
    await writeFile(join(directory, '.terraform.lock.hcl'), providerLock, { mode: 0o600, flag: 'wx' });
    await writeFile(join(directory, 'deployment.tfrc'), cliConfig, { mode: 0o600, flag: 'wx' });
    await persist(join(directory, 'deployment.json'), manifest);
    this.#directory = directory;
    this.#manifest = manifest;
  }
  /** Internal lifecycle input. May contain bootstrap secrets; never export as a tool summary. */
  async readConfigurationSha256(): Promise<string> {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      return this.#state().manifest.configurationSha256;
    });
  }
  /** Internal lifecycle input. May contain bootstrap secrets; never export as a tool summary. */
  async readConfiguration(expectedSha256: string): Promise<string> {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      if (manifest.configurationSha256 !== expectedSha256) throw new Error('Terraform configuration snapshot is stale');
      const configuration = await privateRead(join(directory, 'main.tf.json'));
      if (digest(configuration) !== expectedSha256) throw new Error('Terraform configuration snapshot changed');
      return configuration.toString();
    });
  }
  /** The cloud adapter has independently proved the exact isolated action outcome. */
  async reconcileApplyFromEvidence(receipt: PlanReceipt, evidenceSha256: string): Promise<void> {
    receipt = structuredClone(receipt);
    const verification = this.#cleanup?.verification;
    if (this.#cleanup && (!verification || receipt.operation !== 'destroy'))
      throw new Error('Original completed destroy verification required for cleanup reconciliation');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
      if (
        !['applying', 'applied'].includes(String(journal.state)) ||
        canonical(receipt) !== canonical(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== manifest.deploymentId ||
        receipt.backendIdentity !== manifest.backendIdentity ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan'))) ||
        !/^[a-f0-9]{64}$/.test(evidenceSha256)
      )
        throw new Error('Terraform interrupted apply evidence differs from the exact saved plan');
      if (verification) {
        await this.#verifyCaptureCleanup();
        const evidence = await privateRead(verification.checkpoint.path);
        if (
          digest(evidence) !== verification.checkpoint.sha256 ||
          canonical(decode(evidence.toString()).receipt) !== canonical(receipt)
        )
          throw new Error('Original completed destroy receipt differs from the exact saved plan');
        if (journal.state === 'applied') {
          if (journal.reconciledEvidenceSha256 !== evidenceSha256)
            throw new Error('Original destroy reconciliation evidence differs');
          return;
        }
      }
      await this.#replacePrivate(
        join(directory, 'plan-receipt.json'),
        JSON.stringify({ state: 'applied', receipt, reconciledEvidenceSha256: evidenceSha256 }),
      );
    });
  }
  /** Advance desired configuration without changing cloud ownership, providers or backend. */
  async reviseConfiguration(expectedSha256: string, configuration: string): Promise<string> {
    if (this.#cleanup) throw new Error('Capture-independent cleanup cannot revise configuration');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      if (manifest.configurationSha256 !== expectedSha256) throw new Error('Terraform configuration revision is stale');
      this.#validateRevision(configuration, (await privateRead(join(directory, 'main.tf.json'))).toString());
      const nextSha256 = digest(configuration);
      if (nextSha256 === expectedSha256) return nextSha256;
      let receipt: Json | undefined;
      try {
        receipt = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (receipt?.state === 'applying')
        throw new Error('Reconcile interrupted Terraform apply before revising configuration');
      const transition = {
        previous: manifest,
        next: { ...manifest, configurationSha256: nextSha256 },
        configuration,
        archiveId: randomUUID(),
      };
      await this.#replacePrivate(join(directory, 'configuration-transition.json'), JSON.stringify(transition));
      await this.#recoverRevision();
      return nextSha256;
    });
  }
  #validateRevision(configuration: string, previousConfiguration?: string): void {
    const next = decode(configuration);
    const terraform = object(next.terraform ?? {});
    if (terraform.backend || terraform.cloud) throw new Error('Terraform configuration revision cannot change backend');
    if (previousConfiguration !== undefined) {
      const previous = decode(previousConfiguration);
      for (const key of ['terraform', 'provider'])
        if (canonical(previous[key] ?? {}) !== canonical(next[key] ?? {}))
          throw new Error('Terraform configuration revision cannot change provider or execution identity');
    }
  }
  async #replacePrivate(path: string, content: string | Uint8Array): Promise<void> {
    const temporary = `${path}.${randomUUID()}.new`;
    await writeFile(temporary, content, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  }
  async #recoverRevision(): Promise<void> {
    const { directory } = this.#state();
    let transition: Json;
    try {
      transition = decode((await privateRead(join(directory, 'configuration-transition.json'))).toString());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const previous = object(transition.previous) as unknown as Manifest;
    const next = object(transition.next) as unknown as Manifest;
    if (
      typeof transition.configuration !== 'string' ||
      typeof transition.archiveId !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(transition.archiveId) ||
      !/^[0-9a-f]{64}$/.test(previous.configurationSha256) ||
      canonical({ ...previous, configurationSha256: next.configurationSha256 }) !== canonical(next) ||
      next.configurationSha256 !== digest(transition.configuration)
    )
      throw new Error('Terraform configuration transition is malformed');
    this.#validateRevision(transition.configuration);
    const owner = decode((await privateRead(join(directory, 'deployment.json'))).toString());
    const current = await privateRead(join(directory, 'main.tf.json'));
    if (
      ![canonical(previous), canonical(next)].includes(canonical(owner)) ||
      ![previous.configurationSha256, next.configurationSha256].includes(digest(current)) ||
      digest(await privateRead(join(directory, '.terraform.lock.hcl'))) !== previous.providerLockSha256 ||
      digest(await privateRead(join(directory, 'deployment.tfrc'))) !== digest(cliConfig)
    )
      throw new Error('Terraform configuration transition ownership or inputs changed');
    const archive = join(directory, 'revisions', transition.archiveId);
    await privateDirectory(archive);
    const archiveFile = async (name: string, content: Uint8Array) => {
      try {
        await writeFile(join(archive, name), content, { mode: 0o600, flag: 'wx' });
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== 'EEXIST' ||
          digest(await privateRead(join(archive, name))) !== digest(content)
        )
          throw error;
      }
    };
    // Archive before replacing inputs; the journal makes every later step repeatable.
    if (digest(current) === previous.configurationSha256) await archiveFile('main.tf.json', current);
    if (digest(await privateRead(join(archive, 'main.tf.json'))) !== previous.configurationSha256)
      throw new Error('Previous Terraform configuration archive is missing');
    this.#validateRevision(transition.configuration, (await privateRead(join(archive, 'main.tf.json'))).toString());
    await archiveFile('deployment.json', Buffer.from(JSON.stringify(previous)));
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        await archiveFile(name, await privateRead(join(directory, name)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    await this.#replacePrivate(join(directory, 'main.tf.json'), transition.configuration);
    await this.#replacePrivate(join(directory, 'deployment.json'), JSON.stringify(next));
    this.#manifest = next;
    await rm(join(directory, 'configuration-transition.json'));
  }
  async resume(
    deploymentId: string,
    expected?: Deployment,
    configurationMode: 'exact' | 'current' = 'exact',
  ): Promise<void> {
    if (
      this.#unsubmitted &&
      (deploymentId !== this.#unsubmitted.deployment.deploymentId ||
        configurationMode !== 'exact' ||
        (expected && canonical(expected) !== canonical(this.#unsubmitted.deployment)))
    )
      throw new Error('Original no-submission deployment and configuration required');
    if (configurationMode === 'current' && !expected) throw new Error('Current configuration resume requires identity');
    if (!safeId.test(deploymentId)) throw new Error('Invalid Terraform deployment identity');
    const directory = join(this.root, deploymentId);
    await privateDirectory(directory);
    const manifest = decode((await privateRead(join(directory, 'deployment.json'))).toString()) as unknown as Manifest;
    if (manifest.schemaVersion !== 1 || manifest.engine !== 'terraform' || manifest.deploymentId !== deploymentId)
      throw new Error('Terraform deployment ownership is invalid');
    this.#directory = directory;
    this.#manifest = manifest;
    await this.#exclusive(() => this.#recoverRevision());
    const recoveredManifest = this.#state().manifest;
    if (expected) {
      const { configuration, providerLock, ...identity } = expected;
      const expectedManifest = {
        ...identity,
        configurationSha256:
          configurationMode === 'current' ? recoveredManifest.configurationSha256 : digest(configuration),
        providerLockSha256: digest(providerLock),
      };
      if (canonical(recoveredManifest) !== canonical(expectedManifest))
        throw new Error('Terraform deployment differs from the requested identity or configuration');
      if (configurationMode === 'current')
        this.#validateRevision((await privateRead(join(directory, 'main.tf.json'))).toString(), configuration);
    }
    this.#directory = directory;
    this.#manifest = recoveredManifest;
    await this.#verifyInputs();
  }
  /** Resume inspection after typed cleanup without recovering a writer or granting
   * any executor capability. This method never prepares mutable runner state.
   * The independent closure gate and all original failed lock bytes still apply.
   */
  async resumeCompletedCleanupReadOnly(deploymentId: string) {
    const scope = this.#cleanup;
    if (!scope || scope.deploymentId !== deploymentId || !safeId.test(deploymentId))
      throw new Error('Original completed cleanup inspection scope required');
    const directory = join(this.root, deploymentId);
    let planFile = 'saved.tfplan',
      receiptFile = 'plan-receipt.json';
    try {
      await lstat(join(directory, cleanupVerificationReceipt));
      planFile = cleanupVerificationPlan;
      receiptFile = cleanupVerificationReceipt;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const files = [
      'deployment.json',
      'main.tf.json',
      '.terraform.lock.hcl',
      'deployment.tfrc',
      'terraform.tfstate',
      receiptFile,
      planFile,
    ];
    const snapshots = new Map<string, Buffer>();
    const inputs: Record<string, OriginalInputBinding> = { ...scope.retainedLockInputs };
    for (const name of files) {
      const path = join(directory, name),
        parent = await lstat(directory, { bigint: true });
      const first = await lstat(path, { bigint: true });
      const raw = await privateRead(path);
      const second = await lstat(path, { bigint: true });
      const identity = (value: typeof first) =>
        Object.fromEntries(
          ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'].map((key) => [
            key,
            String(value[key as keyof typeof value]),
          ]),
        ) as Record<'dev' | 'ino' | 'uid' | 'nlink' | 'mode' | 'size' | 'mtimeNs' | 'ctimeNs', string>;
      if (canonical(identity(first)) !== canonical(identity(second)))
        throw new Error('Original cleanup inspection inputs changed');
      snapshots.set(name, raw);
      inputs[`inspection:${name}`] = {
        path,
        sha256: digest(raw),
        expectedIdentity: identity(second),
        expectedParentIdentity: {
          dev: String(parent.dev),
          ino: String(parent.ino),
          uid: String(parent.uid),
          mode: String(parent.mode),
        },
      };
    }
    if (scope.emptyOriginal) {
      inputs['empty:checkpoint'] = scope.emptyOriginal.checkpoint;
      inputs['empty:savedPlan'] = scope.emptyOriginal.savedPlan;
    }
    const monitor = await monitorOriginalInputs(inputs);
    try {
      await monitor.assertOriginal();
      await assertExecutorProcessGroupAbsent(join(directory, '.terraform-executor-lock'));
      await scope.assertIndependentClosure();
      const raw = (name: string) => {
        const value = snapshots.get(name);
        if (!value) throw new Error('Original inspection snapshot missing');
        return value;
      };
      const owner = decode(raw('deployment.json').toString()),
        state = decode(raw('terraform.tfstate').toString());
      const checkpoint = decode(raw(receiptFile).toString()),
        receipt = object(checkpoint.receipt);
      if (scope.emptyOriginal) await verifyEmptyOriginalCaptureCleanup(scope, directory, owner);
      if (
        digest(raw('deployment.json')) !== scope.deploymentManifestSha256 ||
        owner.engine !== 'terraform' ||
        owner.deploymentId !== deploymentId ||
        digest(raw('main.tf.json')) !== owner.configurationSha256 ||
        digest(raw('.terraform.lock.hcl')) !== owner.providerLockSha256 ||
        digest(raw('deployment.tfrc')) !== digest(cliConfig) ||
        state.lineage !== scope.state.lineage ||
        !Number.isSafeInteger(state.serial) ||
        ((state.serial as number) <= scope.state.serial &&
          (!scope.emptyOriginal || state.serial !== scope.state.serial)) ||
        !Array.isArray(state.resources) ||
        state.resources.length ||
        checkpoint.state !== 'planned' ||
        receipt.schemaVersion !== 1 ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== deploymentId ||
        receipt.backendIdentity !== owner.backendIdentity ||
        receipt.configurationSha256 !== owner.configurationSha256 ||
        receipt.providerLockSha256 !== owner.providerLockSha256 ||
        receipt.operation !== 'destroy' ||
        receipt.noChanges !== true ||
        !Array.isArray(receipt.changes) ||
        receipt.changes.length ||
        (receipt.actionInvocations !== undefined &&
          (!Array.isArray(receipt.actionInvocations) || receipt.actionInvocations.length)) ||
        receipt.planSha256 !== digest(raw(planFile))
      )
        throw new Error('Original stable empty state and recorded empty destroy plan required');
      await scope.assertIndependentClosure();
      await assertExecutorProcessGroupAbsent(join(directory, '.terraform-executor-lock'));
      await monitor.assertOriginal();
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: 'completed-cleanup-read-only-resume' as const,
        readOnly: true as const,
        deploymentId,
        engine: 'terraform' as const,
        stateSha256: digest(raw('terraform.tfstate')),
        stateSerial: state.serial,
        lineage: state.lineage,
        emptyPlanSha256: receipt.planSha256,
        executorSubmissions: 0 as const,
        originalFailedLocksRetained: true as const,
      });
    } finally {
      monitor.close();
    }
  }

  #state(): { directory: string; manifest: Manifest } {
    if (!this.#directory || !this.#manifest) throw new Error('Prepare or resume the deployment first');
    return { directory: this.#directory, manifest: this.#manifest };
  }
  async #verifyInputs(): Promise<void> {
    if (!this.#manifest || !this.#directory) throw new Error('Prepare or resume the deployment first');
    try {
      await lstat(join(this.#directory, 'configuration-transition.json'));
      throw new Error('Resume the interrupted Terraform configuration transition before execution');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const owner = decode((await privateRead(join(this.#directory, 'deployment.json'))).toString());
    if (canonical(owner) !== canonical(this.#manifest) || owner.engine !== 'terraform')
      throw new Error('Terraform deployment ownership changed');
    for (const [file, expected] of [
      ['main.tf.json', this.#manifest.configurationSha256],
      ['.terraform.lock.hcl', this.#manifest.providerLockSha256],
      ['deployment.tfrc', digest(cliConfig)],
    ]) {
      if (digest(await privateRead(join(this.#directory, file))) !== expected)
        throw new Error('Terraform configuration or provider lock changed');
    }
  }
  #environment(ambient: Record<string, string | undefined>): Record<string, string | undefined> {
    return owningRunnerEnvironment(this.#state().directory, ambient);
  }
  async #run(
    args: string[],
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
    originalPlanSource?: OriginalTerraformPlanSource,
  ): Promise<string> {
    signal?.throwIfAborted();
    if (this.#unsubmitted) {
      if (
        !['version', 'init', 'validate', 'plan', 'show'].includes(args[0]) ||
        (args[0] === 'plan' && !args.includes('-destroy'))
      )
        throw new Error('No-submission verification permits read-only empty destroy commands only');
      await this.#unsubmitted.assertOriginal();
    }
    const result = await this.execute({
      cwd: this.#state().directory,
      args,
      env: this.#environment(env),
      signal,
      ...(originalPlanSource ? { originalPlanSource } : {}),
    });
    await this.#unsubmitted?.assertOriginal();
    if (result.code !== 0) throw new TerraformCommandError(args[0], result.code, result.failureCategory);
    return result.stdout;
  }
  async #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#busy) throw new Error('Terraform deployment operation is already running');
    if (!this.#directory) throw new Error('Prepare or resume the deployment first');
    this.#busy = true;
    const lock = join(this.#directory, '.runner-lock');
    let release: (() => Promise<void>) | undefined;
    try {
      release = await acquireProcessLock(lock);
      // A dead runner parent cannot establish that its Terraform executor has stopped.
      if (this.#unsubmitted) await this.#unsubmitted.assertOriginal();
      else if (this.#cleanup) await this.#verifyCaptureCleanup();
      else {
        const executorStopped = await acquireProcessLock(join(this.#directory, '.terraform-executor-lock'));
        await executorStopped();
      }
      return await operation();
    } finally {
      if (release) await release();
      this.#busy = false;
    }
  }
  async #verifyCaptureCleanup(): Promise<void> {
    const scope = this.#cleanup;
    if (!scope || !this.#directory || this.#manifest?.deploymentId !== scope.deploymentId)
      throw new Error('Original cleanup owner differs');
    const directory = this.#directory;
    if (digest(await privateRead(join(directory, 'deployment.json'))) !== scope.deploymentManifestSha256)
      throw new Error('Original cleanup manifest changed');
    const lock = join(directory, '.terraform-executor-lock');
    for (const name of ['claim.json', 'lifetime.json', 'capture-unresolved.json'])
      if (
        scope.retainedLockInputs[name]?.path !== join(lock, name) ||
        scope.retainedLockInputs[name]?.sha256 !==
          scope.retainedLockSha256[name as keyof CaptureCleanupRecovery['retainedLockSha256']]
      )
        throw new Error('Original retained cleanup lock admission differs');
    this.#cleanupMonitor ??= await monitorOriginalInputs(scope.retainedLockInputs);
    await this.#cleanupMonitor.assertOriginal();
    for (const [name, expected] of Object.entries(scope.retainedLockSha256))
      if (digest(await privateRead(join(lock, name))) !== expected)
        throw new Error('Original failed cleanup lock changed');
    await assertExecutorProcessGroupAbsent(lock);
    await scope.assertIndependentClosure();
    const raw = await privateRead(join(directory, 'terraform.tfstate'));
    const state = decode(raw.toString());
    if (
      state.lineage !== scope.state.lineage ||
      !Number.isSafeInteger(state.serial) ||
      (state.serial as number) < scope.state.serial
    )
      throw new Error('Original reviewed cleanup state identity changed');
    if (!Array.isArray(state.resources)) throw new Error('Original cleanup state resources are malformed');
    if (scope.emptyOriginal) {
      await verifyEmptyOriginalCaptureCleanup(scope, directory, this.#manifest);
      this.#cleanupEmpty = true;
    }
    const verification = scope.verification;
    if (verification) {
      if (
        !verification.checkpoint.path.startsWith(`${join(directory, 'capture-cleanup-verification')}/`) ||
        digest(raw) !== verification.state.sha256 ||
        state.lineage !== verification.state.lineage ||
        state.serial !== verification.state.serial
      )
        throw new Error('Original empty cleanup verification state differs');
      this.#verificationMonitor ??= await monitorOriginalInputs({ checkpoint: verification.checkpoint });
      await this.#verificationMonitor.assertOriginal();
      const checkpoint = decode((await privateRead(verification.checkpoint.path)).toString());
      const receipt = object(checkpoint.receipt);
      const changes = receipt.changes;
      if (
        checkpoint.state !== 'applied' ||
        receipt.schemaVersion !== 1 ||
        receipt.engine !== 'terraform' ||
        receipt.operation !== 'destroy' ||
        receipt.noChanges !== false ||
        !/^[a-f0-9]{64}$/.test(String(receipt.planSha256)) ||
        receipt.deploymentId !== scope.deploymentId ||
        receipt.backendIdentity !== this.#manifest.backendIdentity ||
        receipt.configurationSha256 !== this.#manifest.configurationSha256 ||
        receipt.providerLockSha256 !== this.#manifest.providerLockSha256 ||
        !Array.isArray(changes) ||
        !changes.length ||
        changes.some(
          (change) =>
            object(change).actions === undefined || canonical(object(change).actions) !== canonical(['delete']),
        ) ||
        canonical(changes.map((change) => object(change).address).sort()) !==
          canonical(scope.resources.map((resource) => resource.address).sort())
      )
        throw new Error('Original applied destroy checkpoint required for cleanup verification');
      await this.#verificationMonitor.assertOriginal();
      this.#cleanupEmpty = true;
    }
    const resources = state.resources.map(object);
    const actual = resources
      .filter((r) => r.mode === 'managed')
      .flatMap((r) => {
        if (typeof r.type !== 'string' || typeof r.name !== 'string' || !Array.isArray(r.instances))
          throw new Error('Original cleanup state resource malformed');
        return r.instances.map((instance) => {
          const row = object(instance),
            attributes = object(row.attributes);
          const prefix = typeof r.module === 'string' ? `${r.module}.` : '';
          const suffix = row.index_key === undefined ? '' : `[${JSON.stringify(row.index_key)}]`;
          return { address: `${prefix}${r.type}.${r.name}${suffix}`, id: attributes.id };
        });
      });
    if (this.#cleanupEmpty) {
      if (actual.length) throw new Error('Owned cleanup resources remain');
    } else if (
      digest(raw) !== scope.state.sha256 ||
      canonical(actual.sort((a, b) => a.address.localeCompare(b.address))) !==
        canonical([...scope.resources].sort((a, b) => a.address.localeCompare(b.address)))
    )
      throw new Error('Original reviewed cleanup state or owned resources changed');
    await assertExecutorProcessGroupAbsent(lock);
    await scope.assertIndependentClosure();
  }

  /** Restricted stable state binding for a separately reviewed recovery destroy. */
  async readStateIdentity(): Promise<{ sha256: string; lineage: string; serial: number }> {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const state = await privateRead(join(this.#state().directory, 'terraform.tfstate'));
      const value = decode(state.toString());
      if (
        typeof value.lineage !== 'string' ||
        !value.lineage.trim() ||
        !Number.isSafeInteger(value.serial) ||
        (value.serial as number) < 0
      )
        throw new Error('Stable Terraform state identity unavailable');
      return { sha256: digest(state), lineage: value.lineage, serial: value.serial as number };
    });
  }
  /** Preserve even an interrupted attempt before Terraform can overwrite its binary plan. */
  async #archivePlanAttempt(): Promise<void> {
    const { directory } = this.#state();
    const files = new Map<string, Buffer>();
    for (const name of ['saved.tfplan', 'plan-receipt.json']) {
      try {
        files.set(name, await privateRead(join(directory, name)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    if (!files.size) return;
    for (const name of ['main.tf.json', 'deployment.json', '.terraform.lock.hcl', 'deployment.tfrc'])
      files.set(name, await privateRead(join(directory, name)));
    const { path: archive, inventory } = terraformPlanAttemptArchive(directory, files);
    await privateDirectory(archive);
    files.set('inventory.json', inventory);
    for (const [name, bytes] of files) {
      try {
        await writeFile(join(archive, name), bytes, { mode: 0o600, flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        if (digest(await privateRead(join(archive, name))) !== digest(bytes))
          throw new Error('Terraform plan history differs');
      }
    }
  }
  async plan(env: Record<string, string | undefined>, signal?: AbortSignal): Promise<PlanReceipt> {
    return this.#plan(env, signal);
  }
  /** Cloud adapters must establish ownership of every state resource before teardown. */
  async planDestroy(env: Record<string, string | undefined>, signal?: AbortSignal): Promise<PlanReceipt> {
    return this.#plan(env, signal, undefined, true);
  }
  /** One explicitly selected action; cloud lifecycle adapters supply ownership and convergence gates. */
  async planAction(
    intent: TerraformActionIntent,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<PlanReceipt> {
    intent = structuredClone(intent);
    validateActionIntent(intent);
    return this.#plan(env, signal, intent);
  }
  #inspectPlan(
    plan: Json,
    action?: TerraformActionIntent,
    destroy = false,
  ): Pick<PlanReceipt, 'changes' | 'noChanges'> & { actionInvocations: TerraformActionIntent[] } {
    if (
      !plan ||
      typeof plan.format_version !== 'string' ||
      !/^1\.\d+$/.test(plan.format_version) ||
      plan.terraform_version !== this.#state().manifest.terraformVersion ||
      plan.errored !== false ||
      plan.complete !== true ||
      typeof plan[['apply', 'able'].join('')] !== 'boolean' || // codespell:ignore applyable
      !Array.isArray(plan.resource_changes ?? [])
    )
      throw new Error('Terraform plan JSON is malformed or unsupported');
    const actionInvocations = inspectActionInvocations(plan, action);
    const changes: PlanReceipt['changes'] = [];
    for (const value of (plan.resource_changes ?? []) as unknown[]) {
      const resource = object(value);
      const actions = changeActions(object(resource.change).actions);
      if (
        typeof resource.address !== 'string' ||
        typeof resource.type !== 'string' ||
        changes.some((change) => change.address === resource.address)
      )
        throw new Error('Terraform resource change is malformed');
      changes.push({ address: resource.address, type: resource.type, actions });
    }
    const outputs = Object.values(object(plan.output_changes ?? {})).map((output) =>
      changeActions(object(output).actions, true),
    );
    const resourcesUnchanged =
      changes.every((change) => change.actions[0] === 'no-op') && outputs.every((actions) => actions[0] === 'no-op');
    if (action && !resourcesUnchanged)
      throw new Error('Terraform action plan contains unrelated resource or output changes');
    if (
      destroy &&
      (changes.some((change) => !['delete', 'no-op'].includes(change.actions.join(','))) ||
        outputs.some((actions) => !['delete', 'no-op'].includes(actions.join(','))))
    )
      throw new Error('Terraform destroy plan contains non-delete changes');
    const noChanges = resourcesUnchanged && actionInvocations.length === 0;
    if (!noChanges && !plan[['apply', 'able'].join('')])
      throw new Error('Terraform plan has changes but cannot be applied'); // codespell:ignore applyable
    return { changes, noChanges, actionInvocations };
  }
  async #plan(
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
    action?: TerraformActionIntent,
    destroy = false,
  ): Promise<PlanReceipt> {
    if (this.#cleanup && !destroy) throw new Error('Capture-independent cleanup permits destroy plans only');
    if (this.#unsubmitted && !destroy) throw new Error('No-submission verification permits empty destroy plans only');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      await this.#preserveActionSubmission();
      if (action) await this.#assertActionUnsubmitted();
      // An interrupted final read must leave the consumed destroy and its checkpoint intact.
      const verifyCleanup = this.#cleanupEmpty && !this.#cleanup?.emptyOriginal;
      const planFile = verifyCleanup ? cleanupVerificationPlan : 'saved.tfplan';
      const receiptFile = verifyCleanup ? cleanupVerificationReceipt : 'plan-receipt.json';
      if (!verifyCleanup) await this.#archivePlanAttempt();
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      await this.#run(['init', '-input=false', '-lockfile=readonly'], env, signal);
      await this.#verifyInputs();
      await this.#run(['validate', '-json'], env, signal);
      await this.#run(
        [
          'plan',
          '-input=false',
          // An absent-state source is held by the runner/source locks. Native
          // state locking would create a transient state and invalidate that proof.
          ...(this.#unsubmitted ? ['-lock=false'] : ['-lock=true', '-lock-timeout=60s']),
          '-refresh=true',
          `-out=${planFile}`,
          ...(action ? [`-invoke=${action.address}`] : []),
          ...(destroy ? ['-destroy'] : []),
        ],
        env,
        signal,
      );
      const { directory, manifest } = this.#state();
      const planPath = join(directory, planFile);
      const beforeShow = verifyCleanup ? digest(await privateRead(planPath)) : undefined;
      const raw = await this.#run(['show', '-json', planFile], env, signal);
      const { changes, noChanges, actionInvocations } = this.#inspectPlan(decode(raw), action, destroy);
      if (this.#unsubmitted && (!destroy || !noChanges || changes.length || actionInvocations.length))
        throw new Error('No-submission verification requires an empty destroy without resource or action changes');
      if (verifyCleanup) {
        if (!noChanges || changes.length || actionInvocations.length)
          throw new Error('Completed cleanup requires an empty destroy without resource or action changes');
        await this.#verifyCaptureCleanup();
      }
      const planSha256 = digest(await privateRead(planPath));
      if (verifyCleanup && beforeShow !== planSha256)
        throw new Error('Cleanup verification plan changed during inspection');
      const receipt: PlanReceipt = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        engine: 'terraform',
        backendIdentity: manifest.backendIdentity,
        configurationSha256: manifest.configurationSha256,
        providerLockSha256: manifest.providerLockSha256,
        planSha256,
        changes,
        noChanges,
        ...(actionInvocations.length ? { actionInvocations } : {}),
        ...(destroy ? { operation: 'destroy' as const } : {}),
      };
      await persist(join(directory, receiptFile), { state: 'planned', receipt });
      return receipt;
    });
  }
  async #assertActionUnsubmitted(): Promise<void> {
    try {
      await privateRead(join(this.#state().directory, 'action-attempt.json'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    throw new Error('This stage already recorded an action submission; observe its outcome instead of replaying it');
  }
  async #preserveActionSubmission(): Promise<void> {
    const directory = this.#state().directory;
    let journal: Json;
    try {
      journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (!['applying', 'applied'].includes(String(journal.state))) return;
    const actions = object(journal.receipt).actionInvocations;
    if (!Array.isArray(actions) || actions.length === 0) return;
    try {
      await privateRead(join(directory, 'action-attempt.json'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // Older workspaces recorded submission only in the journal that a refresh replaces.
      await persist(join(directory, 'action-attempt.json'), {
        schemaVersion: 1,
        legacyJournalState: journal.state,
        receipt: journal.receipt,
      });
    }
  }
  /** Internal adapter input only: select declared, non-sensitive outputs after convergence. */
  async readOutputs(
    names: string[],
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    names = [...names];
    if (
      !names.length ||
      new Set(names).size !== names.length ||
      names.some((name) => !/^[a-z][a-z0-9_]{0,63}$/.test(name))
    )
      throw new Error('Explicit unique Terraform output names are required');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
      const receipt = object(journal.receipt);
      if (
        !(journal.state === 'applied' || (journal.state === 'planned' && receipt.noChanges === true)) ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256
      )
        throw new Error('Terraform outputs require an applied or converged current configuration');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const outputs = decode(await this.#run(['output', '-json'], env, signal));
      const selected: Record<string, unknown> = {};
      for (const name of names) {
        const output = object(outputs[name]);
        if (output.sensitive !== false || !Object.hasOwn(output, 'value') || !Object.hasOwn(output, 'type'))
          throw new Error('Requested Terraform output is unavailable, malformed or sensitive');
        selected[name] = output.value;
      }
      return selected;
    });
  }
  /** Confirm the exact saved binary completed before a cloud adapter records post-apply ownership. */
  async assertApplied(receipt: PlanReceipt): Promise<void> {
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
      if (
        journal.state !== 'applied' ||
        canonical(journal.receipt) !== canonical(receipt) ||
        receipt.deploymentId !== manifest.deploymentId ||
        receipt.engine !== 'terraform' ||
        receipt.backendIdentity !== manifest.backendIdentity ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.providerLockSha256 !== manifest.providerLockSha256 ||
        receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan')))
      )
        throw new Error('Exact applied Terraform receipt required for ownership capture');
    });
  }
  /** Private lifecycle identity projection from the exact saved plan; never a conversational summary. */
  async readPlannedResourceIds(
    receipt: PlanReceipt,
    addresses: string[],
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, string | null>> {
    if (
      !addresses.length ||
      new Set(addresses).size !== addresses.length ||
      addresses.some((address) => !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(address))
    )
      throw new Error('Explicit unique root resource addresses are required');
    const projected = await this.readPlannedResourceFields(
      receipt,
      Object.fromEntries(addresses.map((address) => [address, ['id']])),
      env,
      signal,
    );
    return Object.fromEntries(
      Object.entries(projected).map(([address, values]) => {
        if (values === null) return [address, null];
        if (typeof values.id !== 'string' || !values.id)
          throw new Error('Terraform resource ID is unavailable or sensitive');
        return [address, values.id];
      }),
    );
  }
  /** Private field projection for cloud ownership checks. Never export this as a plan summary. */
  async readPlannedResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<Record<string, Record<string, unknown> | null>> {
    validateResourceSelections(selections);
    selections = structuredClone(selections);
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
      if (
        journal.state !== 'planned' ||
        canonical(journal.receipt) !== canonical(receipt) ||
        receipt.configurationSha256 !== manifest.configurationSha256 ||
        receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan')))
      )
        throw new Error('Terraform identity inspection saved plan differs');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
      const changes = plan.resource_changes === undefined ? [] : plan.resource_changes;
      if (!Array.isArray(changes)) throw new Error('Terraform plan resource identities unavailable');
      const result: Record<string, Record<string, unknown> | null> = {};
      for (const [address, fields] of Object.entries(selections)) {
        const matches = changes.map(object).filter((resource) => resource.address === address);
        if (matches.length > 1) throw new Error('Terraform resource identity is ambiguous');
        if (!matches.length) {
          result[address] = null;
          continue;
        }
        const change = object(matches[0].change);
        if (change.before === null || change.before === undefined) {
          result[address] = null;
          continue;
        }
        const before = object(change.before);
        const sensitivity =
          change.before_sensitive === undefined || change.before_sensitive === false
            ? {}
            : change.before_sensitive === true
              ? true
              : object(change.before_sensitive);
        const selected = projectResourceFields(before, sensitivity, fields);
        result[address] = selected;
      }
      if (receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan'))))
        throw new Error('Terraform identity inspection saved plan changed');
      return result;
    });
  }
  /** Restricted post-apply state projection, bound to the original binary and a stable isolated state snapshot. */
  async readAppliedResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<AppliedResourceProjection> {
    const { applyState: _applyState, ...projection } = await this.#readApplyStateFields(
      receipt,
      selections,
      env,
      signal,
      ['applied'],
    );
    return projection;
  }
  /** Inspection does not attest success or authorize another apply; the adapter must verify exact external outcomes. */
  async readApplyAttemptResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<ApplyAttemptResourceProjection> {
    return this.#readApplyStateFields(receipt, selections, env, signal, ['applying', 'applied']);
  }
  /** Read current identities after a no-change plan; never authorizes apply or attests an applied checkpoint. */
  async readNoChangeResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<NoChangeResourceProjection> {
    if (
      receipt.noChanges !== true ||
      receipt.operation ||
      receipt.actionInvocations?.length ||
      receipt.changes.some((change) => change.actions.length !== 1 || change.actions[0] !== 'no-op')
    )
      throw new Error('Exact no-change Terraform receipt required for planned state inspection');
    const projection = await this.#readApplyStateFields(receipt, selections, env, signal, ['planned']);
    return { ...projection, observation: 'no-change' };
  }
  /** Current state behind an exact actionable planned receipt; never exports planned replacement identities. */
  async readPlannedStateResourceFields(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<PlannedStateResourceProjection> {
    receipt = structuredClone(receipt);
    if (
      receipt.schemaVersion !== 1 ||
      typeof receipt.noChanges !== 'boolean' ||
      !Array.isArray(receipt.changes) ||
      receipt.actionInvocations?.length ||
      (receipt.operation && receipt.operation !== 'destroy')
    )
      throw new Error('Exact resource-only planned receipt required for state inspection');
    const projection = await this.#readApplyStateFields(receipt, selections, env, signal, ['planned']);
    return { ...projection, observation: 'planned-state' };
  }
  /** Recover only a coherent unconsumed resource receipt, independently checked against its saved binary. */
  async readCurrentResourcePlanReceipt(
    env: Record<string, string | undefined>,
    signal?: AbortSignal,
  ): Promise<CurrentResourcePlanSnapshot> {
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const journalPath = join(directory, 'plan-receipt.json'),
        planPath = join(directory, 'saved.tfplan');
      const journalBytes = await privateRead(journalPath),
        planBytes = await privateRead(planPath);
      const journal = decode(journalBytes.toString()),
        stored = object(journal.receipt);
      if (journal.state !== 'planned' || (stored.operation && stored.operation !== 'destroy'))
        throw new Error('Current resource plan is consumed or requires reconciliation');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      const { changes, noChanges } = this.#inspectPlan(
        decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal)),
        undefined,
        stored.operation === 'destroy',
      );
      const receipt: PlanReceipt = {
        schemaVersion: 1,
        deploymentId: manifest.deploymentId,
        engine: 'terraform',
        backendIdentity: manifest.backendIdentity,
        configurationSha256: manifest.configurationSha256,
        providerLockSha256: manifest.providerLockSha256,
        planSha256: digest(planBytes),
        changes,
        noChanges,
        ...(stored.operation === 'destroy' ? { operation: 'destroy' as const } : {}),
      };
      if (canonical(stored) !== canonical(receipt))
        throw new Error('Current resource receipt differs from saved binary plan');
      const state = await this.#verifyApplyReceipt(receipt, ['planned']);
      if (
        digest(journalBytes) !== digest(await privateRead(journalPath)) ||
        digest(planBytes) !== digest(await privateRead(planPath))
      )
        throw new Error('Current receipt or binary changed during recovery');
      return { schemaVersion: 1, receipt, checkpoint: { schemaVersion: 1, planSha256: receipt.planSha256, state } };
    });
  }
  async readApplyCheckpoint(receipt: PlanReceipt): Promise<ApplyCheckpoint> {
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const state = await this.#verifyApplyReceipt(receipt, ['planned', 'applying', 'applied']);
      return { schemaVersion: 1, planSha256: receipt.planSha256, state };
    });
  }
  async #verifyApplyReceipt(
    receipt: PlanReceipt,
    states: ApplyCheckpoint['state'][],
  ): Promise<ApplyCheckpoint['state']> {
    const { directory, manifest } = this.#state();
    const journal = decode((await privateRead(join(directory, 'plan-receipt.json'))).toString());
    const state = journal.state as ApplyCheckpoint['state'];
    if (
      !states.includes(state) ||
      canonical(journal.receipt) !== canonical(receipt) ||
      receipt.engine !== 'terraform' ||
      receipt.deploymentId !== manifest.deploymentId ||
      receipt.backendIdentity !== manifest.backendIdentity ||
      receipt.configurationSha256 !== manifest.configurationSha256 ||
      receipt.providerLockSha256 !== manifest.providerLockSha256 ||
      receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan')))
    )
      throw new Error(`Exact ${states.join('/')} Terraform receipt required for state identity inspection`);
    return state;
  }
  async #readApplyStateFields<S extends ApplyCheckpoint['state']>(
    receipt: PlanReceipt,
    selections: Record<string, string[]>,
    env: Record<string, string | undefined>,
    signal: AbortSignal | undefined,
    states: S[],
  ): Promise<AppliedResourceProjection & { applyState: S }> {
    validateResourceSelections(selections);
    selections = structuredClone(selections);
    receipt = structuredClone(receipt);
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const { directory, manifest } = this.#state();
      const applyState = (await this.#verifyApplyReceipt(receipt, states)) as S;
      const statePath = join(directory, 'terraform.tfstate');
      const snapshot = await privateRead(statePath);
      const identity = decode(snapshot.toString());
      if (
        typeof identity.lineage !== 'string' ||
        !identity.lineage.trim() ||
        !Number.isSafeInteger(identity.serial) ||
        (identity.serial as number) < 0
      )
        throw new Error('Terraform state identity is malformed');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== manifest.terraformVersion) throw new Error('Terraform version changed');
      let state = decode(await this.#run(['show', '-json', 'terraform.tfstate'], env, signal));
      if (hasReviewedDataSources(identity, state, Object.keys(selections))) {
        const configuration = await privateRead(join(directory, 'main.tf.json'));
        const planBytes = await privateRead(join(directory, 'saved.tfplan'));
        if (digest(configuration) !== receipt.configurationSha256 || digest(planBytes) !== receipt.planSha256)
          throw new Error('Reviewed Terraform data inputs changed before inspection');
        const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
        if (digest(planBytes) !== digest(await privateRead(join(directory, 'saved.tfplan'))))
          throw new Error('Reviewed Terraform data plan changed during inspection');
        state = projectReviewedDataSources(
          decode(configuration.toString()),
          plan,
          identity,
          state,
          manifest.terraformVersion,
          receipt.operation,
          Object.keys(selections),
        );
      }
      const result = projectAppliedStateSnapshot(state, identity, manifest.terraformVersion, receipt, selections);
      if (digest(snapshot) !== digest(await privateRead(statePath)))
        throw new Error('Terraform state changed during identity inspection');
      await this.#verifyInputs();
      if ((await this.#verifyApplyReceipt(receipt, states)) !== applyState)
        throw new Error('Terraform apply checkpoint changed during inspection');
      if (receipt.planSha256 !== digest(await privateRead(join(directory, 'saved.tfplan'))))
        throw new Error('Terraform saved plan changed during state identity inspection');
      return {
        schemaVersion: 1,
        applyState,
        planSha256: receipt.planSha256,
        stateSha256: digest(snapshot),
        lineage: identity.lineage,
        serial: identity.serial as number,
        resources: result,
      };
    });
  }

  /** Review under the owning lock; callbacks read this frozen projection without another Terraform command. */
  async #openOriginalPlanSource(plan: Json, receipt: PlanReceipt) {
    const { directory, manifest } = this.#state();
    if (!this.#busy || manifest.scope.cloud !== 'gcp' || receipt.actionInvocations?.length)
      throw new Error('Original GCP resource-only plan producer required');
    const inspected = this.#inspectPlan(plan, undefined, receipt.operation === 'destroy');
    if (canonical(inspected.changes) !== canonical(receipt.changes) || inspected.noChanges !== receipt.noChanges)
      throw new Error('Original owning resource plan inspection differs');
    const identityFields = [
      'id',
      'name',
      'project',
      'region',
      'zone',
      'namespace',
      'site_name',
      'image_id',
      'self_link',
    ];
    const resources = (plan.resource_changes === undefined ? [] : (plan.resource_changes as unknown[])).map(
      (input): OriginalTerraformPlanProjection['resources'][number] => {
        const row = object(input),
          change = object(row.change);
        if (
          typeof row.address !== 'string' ||
          typeof row.type !== 'string' ||
          (row.mode !== 'managed' && row.mode !== 'data') ||
          !Array.isArray(change.actions)
        )
          throw new Error('Exact original resource plan identity required');
        const phase = receipt.operation === 'destroy' ? 'before' : 'after';
        const values = change[phase] === null || change[phase] === undefined ? {} : object(change[phase]);
        const sensitivity = change[`${phase}_sensitive`],
          unknown = change[`${phase}_unknown`];
        if (
          unknown !== undefined &&
          typeof unknown !== 'boolean' &&
          (unknown === null || typeof unknown !== 'object' || Array.isArray(unknown))
        )
          throw new Error('Original Terraform identity unknown marker is malformed');
        const fields: Record<string, OriginalTerraformPlanProjection['resources'][number]['fields'][string]> = {};
        for (const field of identityFields) {
          const unknownMarker =
            unknown === true ? true : unknown && typeof unknown === 'object' ? (unknown as Json)[field] : undefined;
          if (unknownMarker !== undefined && typeof unknownMarker !== 'boolean')
            throw new Error('Original Terraform identity unknown marker is malformed');
          if (unknownMarker === true) {
            fields[field] = { status: 'unknown' };
          } else if (!Object.hasOwn(values, field)) {
            fields[field] = { status: 'unavailable' };
          } else {
            const value = projectResourceFields(values, sensitivity, [field])[field];
            if (
              value !== null &&
              typeof value !== 'string' &&
              typeof value !== 'boolean' &&
              !(typeof value === 'number' && Number.isSafeInteger(value))
            )
              throw new Error('Original Terraform plan identity scalar required');
            fields[field] = { status: 'known', value: value as string | number | boolean | null };
          }
        }
        return { address: row.address, type: row.type, mode: row.mode, actions: change.actions as string[], fields };
      },
    );
    const files: Record<string, OriginalInputBinding> = {};
    const hashes: Record<string, string> = {
      'saved.tfplan': receipt.planSha256,
      'main.tf.json': receipt.configurationSha256,
      '.terraform.lock.hcl': receipt.providerLockSha256,
      'deployment.json': digest(await privateRead(join(directory, 'deployment.json'))),
    };
    const fileKeys = ['dev', 'ino', 'uid', 'nlink', 'mode', 'size', 'mtimeNs', 'ctimeNs'] as const;
    const parentKeys = ['dev', 'ino', 'uid', 'mode'] as const;
    for (const [name, hash] of Object.entries(hashes)) {
      const path = join(directory, name),
        before = await lstat(path, { bigint: true }),
        parent = await lstat(dirname(path), { bigint: true });
      const raw = await privateRead(path),
        after = await lstat(path, { bigint: true }),
        finalParent = await lstat(dirname(path), { bigint: true });
      if (
        digest(raw) !== hash ||
        fileKeys.some((key) => before[key] !== after[key]) ||
        parentKeys.some((key) => parent[key] !== finalParent[key])
      )
        throw new Error('Original owning plan input changed during admission');
      if (name === 'deployment.json' && canonical(decode(raw.toString())) !== canonical(manifest))
        throw new Error('Original owning deployment manifest changed');
      files[name] = {
        path,
        sha256: hash,
        expectedIdentity: Object.fromEntries(fileKeys.map((key) => [key, before[key].toString()])) as NonNullable<
          OriginalInputBinding['expectedIdentity']
        >,
        expectedParentIdentity: Object.fromEntries(
          parentKeys.map((key) => [key, parent[key].toString()]),
        ) as NonNullable<OriginalInputBinding['expectedParentIdentity']>,
      };
    }
    const monitor = await monitorOriginalInputs(files);
    const projection: OriginalTerraformPlanProjection = freezeOriginalPlan(
      structuredClone({
        schemaVersion: 1,
        kind: 'original-terraform-resource-plan',
        directory,
        scope: manifest.scope,
        terraformVersion: manifest.terraformVersion,
        receipt,
        resources,
        executionAuthorized: false,
      }),
    );
    const source: OriginalTerraformPlanSource = Object.freeze({
      schemaVersion: 1,
      kind: 'original-terraform-plan-source',
      directory,
      planSha256: receipt.planSha256,
    });
    const lease: OriginalSourceLease = { projection, assertOriginal: monitor.assertOriginal, active: true };
    originalPlanSources.set(source, lease);
    originalPlanProjections.set(projection, lease);
    return {
      source,
      assertOriginal: monitor.assertOriginal,
      close: () => {
        lease.active = false;
        monitor.close();
      },
    };
  }

  async apply(receipt: PlanReceipt, env: Record<string, string | undefined>, signal?: AbortSignal): Promise<void> {
    receipt = structuredClone(receipt);
    if (this.#unsubmitted) throw new Error('No-submission verification is read-only and cannot apply');
    if (this.#cleanup?.verification) throw new Error('Capture cleanup verification cannot submit an apply');
    if (
      this.#cleanup &&
      (receipt.operation !== 'destroy' ||
        receipt.actionInvocations?.length ||
        receipt.changes.some(
          (change) =>
            !this.#cleanup?.resources.some((resource) => resource.address === change.address) ||
            JSON.stringify(change.actions) !== '["delete"]',
        ))
    )
      throw new Error('Capture-independent cleanup cannot apply creates, unrelated objects or provider actions');
    return this.#exclusive(async () => {
      await this.#verifyInputs();
      const journal = decode((await privateRead(join(this.#state().directory, 'plan-receipt.json'))).toString());
      if (journal.state !== 'planned') throw new Error('Saved plan is consumed or requires reconciliation');
      if (
        canonical(receipt) !== canonical(journal.receipt) ||
        receipt.engine !== 'terraform' ||
        receipt.deploymentId !== this.#state().manifest.deploymentId ||
        receipt.configurationSha256 !== this.#state().manifest.configurationSha256 ||
        receipt.providerLockSha256 !== this.#state().manifest.providerLockSha256 ||
        receipt.planSha256 !== digest(await privateRead(join(this.#state().directory, 'saved.tfplan')))
      )
        throw new Error('Terraform saved-plan receipt does not match');
      const version = decode(await this.#run(['version', '-json'], env, signal));
      if (version.terraform_version !== this.#state().manifest.terraformVersion)
        throw new Error('Terraform version changed');
      const expectedActions = receipt.actionInvocations ?? [];
      if (!Array.isArray(expectedActions) || expectedActions.length > 1)
        throw new Error('Saved action receipt is malformed');
      if (expectedActions.length) validateActionIntent(expectedActions[0]);
      const plan = decode(await this.#run(['show', '-json', 'saved.tfplan'], env, signal));
      inspectActionInvocations(plan, expectedActions[0]);
      if (receipt.planSha256 !== digest(await privateRead(join(this.#state().directory, 'saved.tfplan'))))
        throw new Error('Terraform saved plan changed during action inspection');
      if (expectedActions.length) {
        await this.#assertActionUnsubmitted();
        await persist(join(this.#state().directory, 'action-attempt.json'), {
          schemaVersion: 1,
          submittedAt: new Date().toISOString(),
          receipt,
        });
      }
      const originalSource =
        this.#planSource && this.#state().manifest.scope.cloud === 'gcp' && !expectedActions.length
          ? await this.#openOriginalPlanSource(plan, receipt)
          : undefined;
      try {
        await originalSource?.assertOriginal();
        await persist(join(this.#state().directory, 'plan-receipt.json'), { state: 'applying', receipt });
        await this.#run(
          ['apply', '-input=false', '-lock=true', '-lock-timeout=60s', 'saved.tfplan'],
          env,
          signal,
          originalSource?.source,
        );
        await originalSource?.assertOriginal();
      } finally {
        // Retire read authority only. Executor and reader group closure remain independent gates.
        originalSource?.close();
      }
      await persist(join(this.#state().directory, 'plan-receipt.json'), { state: 'applied', receipt });
      if (this.#cleanup) {
        this.#cleanupEmpty = true;
        await this.#verifyCaptureCleanup();
      }
    });
  }
}
