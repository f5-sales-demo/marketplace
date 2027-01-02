import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import { assertExecutorProcessGroupAbsent } from '../../platform/src/ce/process-lock';
import { admitCeContextDirectory, admitCeStateDirectory } from '../../platform/src/ce/state-directory';
import { assertRecoveredClosedGcpCreateSource } from './closed-gcp-create-recovery';
import { completedCleanupExecutorLock, openCompletedCleanupSource } from './completed-cleanup-executor';
import captureSources from './gcp-capture-source-pins.json';
import { authenticateGoogleAdc } from './google-adc-authentication';
import type { GoogleAdcLease } from './google-adc-session';
import { createInstalledApplyController, type OriginalApplyCallbackContext } from './installed-apply-controller';
import {
  createInstalledCaptureContext,
  freezeAdmittedCaptureInputs,
  type InstalledCaptureContext,
} from './installed-capture-context';
import { createInstalledCaptureInputChecks } from './installed-capture-input-checks';
import { createInstalledCleanupExecutor } from './installed-cleanup-executor';
import {
  finalizeInstalledCapture,
  type InstalledCaptureInvocation,
  InstalledCaptureInvocations,
} from './installed-final-capture';
import { createInstalledGcpInvocationCompiler, selectInstalledGcpEnvironment } from './installed-gcp-invocation';
import { createInstalledReaderInputRetention } from './installed-reader-input-retention';
import pins from './installed-runtime-pins.json';
import {
  closeInstalledOriginalRuntimeSources,
  type OriginalInstalledRuntimeGroup,
} from './installed-runtime-source-closure';
import { resolveInstalledTerraformExecutable } from './installed-terraform-executable';
import { isOriginalCreationScopeProfile, resolveInstalledGcpVersionProfile } from './installed-version-profile';
import { linuxMonotonicMs } from './linux-clock';
import {
  assertSameOriginalInput,
  monitorOriginalInputs,
  type OriginalInputBinding,
  type OriginalInputIdentity,
} from './original-input-monitor';
import {
  assertPreparedCreationScope,
  closePreparedCreationScope,
  type PreparedOriginalCreationScope,
  prepareOriginalCreationScope,
} from './prepared-creation-scope';
import { verifyProviderPackage } from './provider-package';
import type { FinalReaderReserve } from './reader-final-reserve';
import {
  type Executor,
  type OriginalTerraformPlanSource,
  type PlanReceipt,
  readOriginalTerraformPlanSource,
} from './runner';
import type { CeTerraformRuntimeOptions, CeTerraformRuntimeRequest, GoogleAdcPolicy } from './service';
import {
  type ExecutionCaptureAdmission,
  type FinalExecutionCapture,
  type SignalFreeExecutionPolicy,
  signalFreeTerraformExecutor,
} from './signal-free-executor';
import { assertAbsentGcpCreateSource } from './unreleased-gcp-create';
import { createInstalledGcpCreateSubmission } from './unsubmitted-gcp-create';

const hash = (raw: string | Uint8Array) => createHash('sha256').update(raw).digest('hex');
const installer = join(import.meta.dir, '../scripts/install_runtime.py');
const modeName = 'google-runtime-mode.json';
const retainedInspectionMonitors = new Map<string, Awaited<ReturnType<typeof monitorOriginalInputs>>>();
export class InstalledTerraformSetupRequired extends Error {
  constructor(original?: unknown) {
    super('Install and set up the Terraform plugin observer runtime before selecting GCP Terraform', {
      cause: original,
    });
  }
}
export interface InstalledGcpCapture {
  prepare?(context: InstalledCaptureContext): Promise<void>;
  start(admission: ExecutionCaptureAdmission, callback?: OriginalApplyCallbackContext): Promise<void>;
  assertOriginal(): Promise<void>;
  finalCapture(
    capture: FinalExecutionCapture,
    reserve?: FinalReaderReserve,
    callback?: OriginalApplyCallbackContext,
  ): Promise<void>;
  closeAfterExecutorExit(): Promise<void>;
  /** Seal source-issued reader inputs after a failed final capture. This grants no parent closure. */
  retainFailedReaderGroupInputs?(): Promise<boolean>;
  /** Durable original reader evidence; legacy/custom captures may omit this. */
  readClosedReaderGroupInputs?(): Promise<Readonly<Record<string, OriginalInputBinding>>>;
}
export class InstalledCaptureSourcesUnavailable extends Error {
  constructor() {
    super('Verified Terraform plugin capture sources are missing or changed; reinstall the plugin');
  }
}
/** Admit shipped script bytes against the hashes compiled into the installed runtime. */
export async function inspectInstalledCaptureScripts(directory = join(import.meta.dir, '../scripts')) {
  try {
    const parent = await lstat(directory);
    if (
      !isAbsolute(directory) ||
      resolve(directory) !== directory ||
      (await realpath(directory)) !== directory ||
      !parent.isDirectory() ||
      parent.isSymbolicLink() ||
      parent.uid !== process.getuid?.() ||
      (parent.mode & 0o022) !== 0 ||
      captureSources.schemaVersion !== 1 ||
      captureSources.kind !== 'gcp-original-capture-sources'
    )
      throw new InstalledCaptureSourcesUnavailable();
    const inputs: Record<string, OriginalInputBinding> = {};
    for (const [name, expected] of Object.entries(captureSources.files)) {
      const actual = await owned(join(directory, name));
      if (actual.binding.sha256 !== expected) throw new InstalledCaptureSourcesUnavailable();
      inputs[`script:${name}`] = actual.binding;
    }
    return freezeAdmittedCaptureInputs(inputs);
  } catch (error) {
    if (error instanceof InstalledCaptureSourcesUnavailable) throw error;
    throw new InstalledCaptureSourcesUnavailable();
  }
}
export interface InstalledRuntimeFactoryOptions {
  contextStore?: 'contexts' | 'login-profiles';
  /** Compiled server implementation only; never accepted as a tool argument or receipt flag. */
  capture?: (request: CeTerraformRuntimeRequest, context: InstalledCaptureContext) => InstalledGcpCapture;
}
class OriginalRuntimeInputWrite extends Error {}

async function owned(path: string, maximum = 256 * 1024 * 1024) {
  if (!isAbsolute(path) || resolve(path) !== path || (await realpath(path)) !== path)
    throw new Error('Canonical owned runtime input required');
  const before = await lstat(path, { bigint: true });
  if (
    !before.isFile() ||
    before.isSymbolicLink() ||
    before.uid !== BigInt(process.getuid?.() ?? -1) ||
    before.nlink !== 1n ||
    (before.mode & 0o022n) !== 0n ||
    before.size > BigInt(maximum)
  )
    throw new Error('Owned original runtime input required');
  if (before.size === 0n) throw new OriginalRuntimeInputWrite('Owned original runtime input required');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await handle.stat({ bigint: true });
    const fileKeys = ['dev', 'ino', 'uid', 'nlink', 'mode'] as const;
    const keys = [...fileKeys, 'size', 'mtimeNs', 'ctimeNs'] as const;
    const assertUnchanged = (current: typeof before, phase: 'open' | 'read') => {
      const message = `Original runtime input changed during ${phase}`;
      if (fileKeys.some((key) => current[key] !== before[key]) || current.size > BigInt(maximum))
        throw new Error(message);
      if (keys.some((key) => current[key] !== before[key])) throw new OriginalRuntimeInputWrite(message);
    };
    assertUnchanged(opened, 'open');
    const bytes = await handle.readFile();
    assertUnchanged(await lstat(path, { bigint: true }), 'read');
    if (BigInt(bytes.length) !== before.size)
      throw new OriginalRuntimeInputWrite('Original runtime input extent changed');
    const parent = await lstat(dirname(path), { bigint: true });
    return {
      bytes,
      binding: Object.freeze({
        path,
        sha256: hash(bytes),
        expectedIdentity: Object.freeze(
          Object.fromEntries(keys.map((key) => [key, before[key].toString()])) as OriginalInputIdentity,
        ),
        expectedParentIdentity: Object.freeze({
          dev: parent.dev.toString(),
          ino: parent.ino.toString(),
          uid: parent.uid.toString(),
          mode: parent.mode.toString(),
        }),
      }) satisfies OriginalInputBinding,
    };
  } finally {
    await handle.close();
  }
}

export { owned as readOwnedInstalledInput };

/** The owning local backend can truncate and rewrite state during a delete.
 * All other runtime inputs still use one exact read. */
export async function readOwnedTerraformState(directory: string) {
  const path = join(directory, 'terraform.tfstate');
  const deadline = performance.now() + 400;
  for (;;) {
    try {
      return await owned(path, 16 * 1024 * 1024);
    } catch (error) {
      if (!(error instanceof OriginalRuntimeInputWrite) || performance.now() >= deadline) throw error;
      await Bun.sleep(25);
    }
  }
}

async function privateDirectory(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path) throw new Error('Canonical private runtime directory required');
  await mkdir(path, { recursive: true, mode: 0o700 });
  const stat = await lstat(path);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o777) !== 0o700 ||
    (await realpath(path)) !== path
  )
    throw new Error('Original private runtime directory required');
}
function runtimeRoot(env: Record<string, string | undefined>) {
  return env.XCSH_TERRAFORM_RUNTIME_DIR ?? join(homedir(), '.local/share/xcsh/terraform/runtime/python315-psutil722');
}
/** Reverify actual installed bytes before executing the interpreter or trusting its inspection output. */
export async function assertInstalledRuntime(env: Record<string, string | undefined> = process.env) {
  const root = runtimeRoot(env);
  try {
    if (process.platform !== 'linux' || process.arch !== 'x64') throw new InstalledTerraformSetupRequired();
    const rootInfo = await lstat(root);
    if (
      !rootInfo.isDirectory() ||
      rootInfo.isSymbolicLink() ||
      rootInfo.uid !== process.getuid?.() ||
      (rootInfo.mode & 0o777) !== 0o700 ||
      (await realpath(root)) !== root
    )
      throw new InstalledTerraformSetupRequired();
    const python = join(root, 'environment/bin/python3');
    const site = join(root, 'environment/lib/python3.15/site-packages');
    const bindings: Record<string, OriginalInputBinding> = {};
    for (const [role, path, expected] of [
      ['python', python, pins.pythonSha256],
      ['archive', join(root, 'archive.whl'), pins.wheelSha256],
      ['installer', installer, pins.installerSha256],
    ]) {
      const actual = await owned(path);
      if (actual.binding.sha256 !== expected) throw new InstalledTerraformSetupRequired();
      bindings[role] = actual.binding;
    }
    const config = await owned(join(root, 'environment/pyvenv.cfg'), 8192);
    const pairs = config.bytes
      .toString()
      .trim()
      .split('\n')
      .map((line) => line.split(' = ', 2));
    if (pairs.some((pair) => pair.length !== 2)) throw new InstalledTerraformSetupRequired();
    const cfg = Object.fromEntries(pairs);
    if (
      cfg['include-system-site-packages'] !== 'false' ||
      cfg.version !== '3.15.0' ||
      cfg.home !== dirname(cfg.executable)
    )
      throw new InstalledTerraformSetupRequired();
    const base = await owned(cfg.executable);
    if (base.binding.sha256 !== pins.pythonSha256) throw new InstalledTerraformSetupRequired();
    bindings.config = config.binding;
    bindings.base = base.binding;
    const names: string[] = [];
    const walk = async (directory: string) => {
      for (const name of await readdir(directory)) {
        const path = join(directory, name),
          stat = await lstat(path);
        if (stat.isSymbolicLink() || stat.uid !== process.getuid?.()) throw new InstalledTerraformSetupRequired();
        if (stat.isDirectory()) await walk(path);
        else names.push(path.slice(site.length + 1));
      }
    };
    await walk(site);
    if (JSON.stringify(names.sort()) !== JSON.stringify(Object.keys(pins.sdkFilesSha256).sort()))
      throw new InstalledTerraformSetupRequired();
    for (const [name, expected] of Object.entries(pins.sdkFilesSha256)) {
      const actual = await owned(join(site, name));
      if (actual.binding.sha256 !== expected) throw new InstalledTerraformSetupRequired();
      bindings[`sdk:${name}`] = actual.binding;
    }
    bindings.review = (await owned(join(root, 'review.json'), 65536)).binding;
    Object.assign(bindings, await inspectInstalledCaptureScripts());
    const monitor = await monitorOriginalInputs(bindings);
    let inspectionDirectory: string | undefined;
    let inspectionClosed = false;
    let state: Awaited<ReturnType<typeof admitCeStateDirectory>> | undefined;
    try {
      const admittedState = await admitCeStateDirectory(env);
      state = admittedState;
      const assertOriginal = async () => {
        await admittedState.assertOriginal();
        await monitor.assertOriginal();
      };
      const inspection = join(state.path, 'xcsh/terraform/runtime-inspections', randomUUID());
      await privateDirectory(inspection);
      inspectionDirectory = inspection;
      await assertOriginal();
      await writeFile(join(inspection, 'state-directory.private.json'), JSON.stringify(state.binding), {
        flag: 'wx',
        mode: 0o400,
      });
      const start = linuxMonotonicMs();
      const execute = signalFreeTerraformExecutor({
        python: { path: python, sha256: pins.pythonSha256 },
        executable: { path: python, sha256: pins.pythonSha256 },
        originalStartMs: start,
        originalDeadlineMs: start + 7200000,
        timeoutMs: 60000,
        assertOriginal,
        finalCapture: async (capture) => {
          await assertOriginal();
          await writeFile(join(inspection, 'inspection-capture.private.json'), JSON.stringify(capture), {
            flag: 'wx',
            mode: 0o400,
          });
          if (!capture.originalGroupClosed || capture.actualExitCode === null)
            throw new Error('Runtime inspection closure unresolved');
          await assertOriginal();
          inspectionClosed = true;
        },
      });
      const result = await execute({
        cwd: inspection,
        args: ['-I', '-B', installer, '--runtime-dir', root, '--check', '--binding'],
        env: { PATH: '/usr/bin:/bin' },
      });
      if (result.code !== 0) throw new InstalledTerraformSetupRequired();
      const reported = JSON.parse(result.stdout);
      if (
        reported.pythonPath !== python ||
        reported.pythonSha256 !== pins.pythonSha256 ||
        reported.sdkRoot !== site ||
        reported.sdkVersion !== '7.2.2' ||
        reported.wheelSha256 !== pins.wheelSha256
      )
        throw new InstalledTerraformSetupRequired();
      await assertOriginal();
      return Object.freeze({ root, python, bindings: Object.freeze(bindings) });
    } finally {
      const close = () => {
        state?.close();
        monitor.close();
      };
      if (!inspectionDirectory || inspectionClosed) close();
      else retainedInspectionMonitors.set(inspectionDirectory, { ...monitor, close });
    }
  } catch (error) {
    if (error instanceof InstalledTerraformSetupRequired) throw error;
    throw new InstalledTerraformSetupRequired(error);
  }
}
export function selectedGoogleAccountSha256(environment: Record<string, string | undefined> = process.env) {
  const command = Bun.spawnSync(['gcloud', 'config', 'get-value', 'account', '--quiet'], {
    env: { ...environment },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const account = command.stdout.toString().trim();
  if (command.exitCode !== 0 || !account || account === '(unset)')
    throw new Error('Selected Google account unavailable');
  return hash(account);
}
/** Resolve the ordinary configured-home route before capturing its original file identity.
 * Explicit source paths retain their canonical-input validation. */
export async function resolveInstalledGoogleAdcPath(
  environment: Record<string, string | undefined>,
  home = homedir(),
): Promise<string> {
  if (environment.GOOGLE_APPLICATION_CREDENTIALS !== undefined) return environment.GOOGLE_APPLICATION_CREDENTIALS;
  return realpath(
    join(environment.CLOUDSDK_CONFIG ?? join(home, '.config/gcloud'), 'application_default_credentials.json'),
  );
}

/** Concrete installed server resolver. Mutations remain gated on the actual capture implementation. */
export function createInstalledRuntimeResolver(
  environment: Record<string, string | undefined> = process.env,
  options: InstalledRuntimeFactoryOptions = {},
) {
  const env = { ...environment },
    captureFactory = options.capture,
    contextStore = options.contextStore ?? (env.XCSH_LOGIN_PROFILE === undefined ? 'contexts' : 'login-profiles');
  return async (request: CeTerraformRuntimeRequest): Promise<CeTerraformRuntimeOptions> => {
    const { owner, deployment, directory, platform, resume, cleanupSource, absenceSource } = request;
    if (absenceSource) {
      if (!cleanupSource || !resume) throw new Error('Original absent cleanup source requires closed reader resume');
      assertAbsentGcpCreateSource(absenceSource, owner, deployment, absenceSource.createReceipt);
      if (
        absenceSource.originalInputs['deployment.json'].path !== join(directory, owner.deploymentId, 'deployment.json')
      )
        throw new Error('Original absence verification workspace differs');
    }
    if (cleanupSource) {
      assertRecoveredClosedGcpCreateSource(cleanupSource, join(directory, deployment.deploymentId));
      if (!resume || owner.provider !== 'gcp' || deployment.stage !== undefined)
        throw new Error('Original installed cleanup requires GCP creation resume');
      await cleanupSource.assertIndependentClosure();
    }
    if (owner.provider !== 'gcp') return {};
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(deployment.deploymentId))
      throw new Error('Original Terraform deployment identity required');
    const executionDirectory = join(directory, deployment.deploymentId);
    const completedCleanup =
      cleanupSource && !absenceSource
        ? await openCompletedCleanupSource(executionDirectory, deployment.terraformVersion)
        : undefined;
    const executorLockName = completedCleanup
      ? completedCleanupExecutorLock
      : absenceSource
        ? '.terraform-absence-verification-executor-lock'
        : cleanupSource
          ? '.terraform-cleanup-executor-lock'
          : '.terraform-executor-lock';
    const store = await platform.storage(owner);
    let mode: unknown;
    try {
      mode = JSON.parse((await owned(join(directory, modeName), 65536)).bytes.toString());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const existingDeployment = await Bun.file(join(executionDirectory, 'deployment.json')).exists();
    if (!resume && existingDeployment) throw new Error('Existing deployment must resume its original runtime');
    if (resume && existingDeployment && !mode) throw new Error('Current GCP runtime mode required for resume');
    const runtime = await assertInstalledRuntime(env);
    const versionProfile = resolveInstalledGcpVersionProfile({
      terraformVersion: deployment.terraformVersion,
      providerLockSha256: hash(deployment.providerLock),
    });
    const terraformBinding = await resolveInstalledTerraformExecutable(versionProfile, env);
    const terraformPath = terraformBinding.path;
    const terraformFile = { binding: terraformBinding };
    const accountSha256 = selectedGoogleAccountSha256(env);
    const sourcePath = await resolveInstalledGoogleAdcPath(env);
    const source = await owned(sourcePath, 65536);
    const credential = JSON.parse(source.bytes.toString());
    if (credential.type !== 'authorized_user' || typeof credential.client_id !== 'string')
      throw new Error('Qualified authorized-user ADC mapping required');
    const audienceSha256 = hash(credential.client_id);
    const expectedMode = {
      schemaVersion: 1,
      kind: 'installed-google-adc-runtime',
      owner,
      providerLockSha256: hash(deployment.providerLock),
      qualificationSha256: pins.refreshQualificationSha256,
    };
    if (mode && fingerprint(mode) !== fingerprint(expectedMode))
      throw new Error('Original installed runtime mode changed');
    await privateDirectory(directory);
    if (!mode) await writeFile(join(directory, modeName), JSON.stringify(expectedMode), { flag: 'wx', mode: 0o400 });
    let monitor: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
    let providers: Awaited<ReturnType<typeof monitorOriginalInputs>> | undefined;
    let providerInputs: Readonly<Record<string, OriginalInputBinding>> | undefined;
    let executor: Executor | undefined;
    const planSource = 'gcp-resource-plan-v1' as const;
    const sourceExpectation = Object.freeze({
      directory: executionDirectory,
      engine: 'terraform' as const,
      deploymentId: owner.deploymentId,
      scope: Object.freeze({ cloud: 'gcp' as const, account: owner.account, region: owner.region }),
      terraformVersion: versionProfile.terraformVersion,
      backendIdentity: deployment.backendIdentity,
    });
    // Current source mapping enables scope preparation; installed/live gates remain separate.
    const originalCreationQualified = !cleanupSource && isOriginalCreationScopeProfile(versionProfile);
    let preparedCreationScope: PreparedOriginalCreationScope | undefined;
    let originalPlanSource: OriginalTerraformPlanSource | undefined;
    let originalCreateReceipt: PlanReceipt | undefined;
    const submission =
      originalCreationQualified && deployment.stage === undefined
        ? createInstalledGcpCreateSubmission({ store, owner, deployment })
        : undefined;
    let compileInvocation: ReturnType<typeof createInstalledGcpInvocationCompiler> | undefined;
    let capture: InstalledGcpCapture | undefined;
    let captureClosed = false;
    let prepareCapture: (() => Promise<void>) | undefined;
    let active = 0;
    const groups: OriginalInstalledRuntimeGroup[] = [];
    let closing = false;
    const retainReaderInputs = createInstalledReaderInputRetention({
      store,
      owner,
      executionDirectory,
      readInputs: async () => capture?.readClosedReaderGroupInputs?.(),
      createReceipt: () => originalCreateReceipt,
      executionGroups: () => groups,
    });
    let originalEnvironment: { XCSH_API_URL: string; XCSH_API_TOKEN: string } | undefined;
    let contextDirectory: Awaited<ReturnType<typeof admitCeContextDirectory>> | undefined;
    const retainCaptureSources = async (parentClosed: boolean, workerClosed = false) => {
      const retained = !workerClosed && originalCreateReceipt && (await capture?.retainFailedReaderGroupInputs?.());
      if (parentClosed || retained) await retainReaderInputs.retain();
    };
    const close = async () => {
      if (active) throw new Error('Original installed executor remains in flight');
      closing = true;
      await closeInstalledOriginalRuntimeSources({
        active,
        executionDirectory,
        groups,
        ...(cleanupSource ? { originalCreate: cleanupSource } : {}),
        ...(absenceSource ? { absenceSource } : {}),
        ...(completedCleanup ? { completedCleanup } : {}),
        closeCapture: async () => {
          await capture?.closeAfterExecutorExit();
        },
        retainCaptureSources: (captureClosed) => retainCaptureSources(true, captureClosed),
        retainLiveCaptureSources: () => retainCaptureSources(false),
        retire: () => {
          closePreparedCreationScope(preparedCreationScope);
          providers?.close();
          monitor?.close();
          contextDirectory?.close();
        },
      });
      await submission?.retireAndRetain(closedGcpCreateReaders);
    };
    const googleAdc: GoogleAdcPolicy = {
      closeFailedAcquisition: close,
      accountSha256,
      audienceSha256,
      qualificationSha256: pins.refreshQualificationSha256,
      acquire: async () => {
        if (closing) throw new Error('Original installed runtime is closed for acquisition');
        await store.verify();
        const currentSource = await owned(sourcePath, 65536);
        assertSameOriginalInput(source.binding, currentSource.binding);
        const snapshotPath = join(directory, `google-adc-${randomUUID()}.private.json`);
        await writeFile(snapshotPath, currentSource.bytes, { flag: 'wx', mode: 0o400 });
        const saved = (await store.read('gcp-terraform-input-identity.json')) as {
          intent: { project: string; region: string; deploymentName: string; engine: string; platformContext: string };
          intentFingerprint: string;
          platformContext: string;
        };
        if (
          !saved.intent ||
          saved.intent.project !== owner.account ||
          saved.intent.region !== owner.region ||
          saved.intent.deploymentName !== owner.deploymentId ||
          saved.intent.engine !== owner.engine ||
          saved.intentFingerprint !== fingerprint(saved.intent) ||
          saved.intent.platformContext !== saved.platformContext ||
          !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(saved.platformContext)
        )
          throw new Error('Original GCP platform context and ownership differ');
        if (
          contextStore === 'login-profiles' &&
          env.XCSH_LOGIN_PROFILE !== undefined &&
          env.XCSH_LOGIN_PROFILE !== saved.platformContext
        )
          throw new Error('Requested F5 login profile is not active in the original runtime');
        contextDirectory = await admitCeContextDirectory(env, undefined, contextStore);
        await contextDirectory.assertOriginal();
        const configPath = join(contextDirectory.path, `${saved.platformContext}.json`);
        const contextInput = await owned(configPath, 65536);
        await contextDirectory.assertOriginal();
        const context = JSON.parse(contextInput.bytes.toString());
        if (contextStore === 'login-profiles' && context.id !== saved.platformContext)
          throw new Error('Original F5 login profile identity differs');
        const url = new URL(context.apiUrl);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          typeof context.apiToken !== 'string' ||
          !context.apiToken
        )
          throw new Error('Original selected Platform credential unavailable');
        originalEnvironment = { XCSH_API_URL: url.origin, XCSH_API_TOKEN: context.apiToken };
        const environmentPath = join(directory, `platform-environment-${randomUUID()}.private.json`);
        await writeFile(environmentPath, JSON.stringify(originalEnvironment), { flag: 'wx', mode: 0o400 });
        const bindings: Record<string, OriginalInputBinding> = {
          ...runtime.bindings,
          terraform: terraformFile.binding,
          platformContext: contextInput.binding,
        };
        for (const name of [
          'main.tf.json',
          '.terraform.lock.hcl',
          'deployment.json',
          'deployment.tfrc',
          modeName,
          'gcp-terraform-input-identity.json',
        ]) {
          const path =
            name === 'gcp-terraform-input-identity.json'
              ? join(store.directory, name)
              : name === modeName
                ? join(directory, name)
                : join(executionDirectory, name);
          bindings[`workspace:${name}`] = (await owned(path)).binding;
        }
        const invocationEnvironment = selectInstalledGcpEnvironment({
          ...env,
          HOME: env.HOME ?? homedir(),
          PATH: env.PATH ?? process.env.PATH,
          GOOGLE_APPLICATION_CREDENTIALS: snapshotPath,
          ...originalEnvironment,
        });
        const invocationEnvironmentPath = join(directory, `runtime-environment-${randomUUID()}.private.json`);
        await writeFile(invocationEnvironmentPath, JSON.stringify(invocationEnvironment), { flag: 'wx', mode: 0o400 });
        bindings.runtimeEnvironment = (await owned(invocationEnvironmentPath)).binding;
        compileInvocation = createInstalledGcpInvocationCompiler({
          directory: executionDirectory,
          environment: invocationEnvironment,
          ...(absenceSource ? { absenceSource } : {}),
          cleanup: !!cleanupSource,
          ...(originalCreationQualified ? { readPreparedCreationScope: () => preparedCreationScope } : {}),
        });
        bindings.adc = (await owned(snapshotPath)).binding;
        bindings.platform = (await owned(environmentPath)).binding;
        monitor = await monitorOriginalInputs(bindings);
        const start = linuxMonotonicMs(),
          deadline = start + 7200000;
        const inputChecks = createInstalledCaptureInputChecks({
          verifyStore: async () => {
            if (!contextDirectory) throw new Error('Original Platform context route unavailable');
            await contextDirectory.assertOriginal();
            await store.verify();
          },
          monitors: () => {
            if (!monitor) throw new Error('Original installed input monitor unavailable');
            return providers ? [monitor, providers] : [monitor];
          },
          budget: { start, deadline },
          clock: linuxMonotonicMs,
        });
        // Executor/authentication/final hooks keep complete byte verification.
        const assertInputs = inputChecks.assertInputs;
        const assertWithinDeadline = inputChecks.assertWithinDeadline;
        const assertOriginal = async (checkLiveCollector = true) => {
          await cleanupSource?.assertIndependentClosure();
          await assertWithinDeadline();
          if (preparedCreationScope) await assertPreparedCreationScope(preparedCreationScope);
          if (captureClosed) {
            if (!capture?.readClosedReaderGroupInputs)
              throw new Error('Original closed installed capture source evidence unavailable');
            await capture.readClosedReaderGroupInputs();
          } else if (checkLiveCollector) await capture?.assertOriginal();
        };
        try {
          const authenticated = await authenticateGoogleAdc({
            credentialBytes: currentSource.bytes,
            project: owner.account,
            accountSha256,
            audienceSha256,
            assertOriginal,
          });
          await writeFile(
            join(directory, `google-authentication-${randomUUID()}.private.json`),
            JSON.stringify(authenticated),
            { flag: 'wx', mode: 0o400 },
          );
          const captureContext = createInstalledCaptureContext({
            ...(planSource
              ? { readOriginalPlanSource: () => readOriginalTerraformPlanSource(originalPlanSource, sourceExpectation) }
              : {}),
            authentication: {
              accountSha256: authenticated.accountSha256,
              audienceSha256: authenticated.audienceSha256,
              snapshotSha256: authenticated.snapshotSha256,
            },
            owner,
            executionDirectory,
            budget: { start, deadline },
            environment: { GOOGLE_APPLICATION_CREDENTIALS: snapshotPath, ...originalEnvironment },
            inputs: bindings,
            // Capture polling retains original identities without repeatedly hashing
            // the large executable set inside the original startup budget.
            assertInputs: inputChecks.assertCaptureInputs,
            assertWithinDeadline: inputChecks.assertCaptureWithinDeadline,
            readProviderInputs: async () => {
              if (!providers || !providerInputs) throw new Error('Original capture provider packages are not admitted');
              // bindProviders admits full digests; executor release and final
              // hooks recheck them. Capture retains those original bindings
              // through continuous file/parent identity and watcher checks.
              await providers.assertOriginalIdentity();
              return providerInputs;
            },
          });
          const worker = captureFactory?.(request, captureContext);
          capture = worker
            ? createInstalledApplyController(captureContext, worker, {
                persist: async (event) => {
                  const handle = await open(
                    join(directory, `google-original-apply-${randomUUID()}.private.json`),
                    'wx',
                    0o400,
                  );
                  try {
                    await handle.writeFile(JSON.stringify(event));
                    await handle.sync();
                  } finally {
                    await handle.close();
                  }
                },
              })
            : undefined;
          const captureInvocations = new InstalledCaptureInvocations();
          const verifyCaptureGroup = async (record: InstalledCaptureInvocation) => {
            const rows: Record<string, Record<string, unknown>> = {};
            for (const [name, input] of Object.entries(record.groupInputs)) {
              const current = await owned(input.path);
              assertSameOriginalInput(input, current.binding);
              rows[name] = JSON.parse(current.bytes.toString());
            }
            for (const row of Object.values(rows)) {
              if (
                row.schemaVersion !== 2 ||
                row.pid !== record.identity.pid ||
                row.group !== record.identity.group ||
                row.bootId !== record.identity.boot ||
                row.processStartTicks !== record.identity.start
              )
                throw new Error('Original installed executor group identity differs');
            }
            if (rows.claim.token !== rows.lifetime.token)
              throw new Error('Original installed executor group token differs');
          };
          const bindProviders = async () => {
            if (providers) return;
            const providerBindings: Record<string, OriginalInputBinding> = {};
            for (const [sourceName, version, executableName, expectedSha] of [
              [
                'registry.terraform.io/hashicorp/google',
                versionProfile.googleVersion,
                `terraform-provider-google_v${versionProfile.googleVersion}_x5`,
                versionProfile.googleProviderSha256,
              ],
              [
                'registry.terraform.io/f5-sales-demo/xcsh',
                versionProfile.xcshVersion,
                `terraform-provider-xcsh_v${versionProfile.xcshVersion}`,
                versionProfile.xcProviderSha256,
              ],
            ]) {
              const path = join(executionDirectory, '.terraform/providers', sourceName, version, 'linux_amd64');
              const verified = await verifyProviderPackage({
                directory: path,
                source: sourceName,
                version,
                executable: executableName,
                platform: 'linux_amd64',
                lock: deployment.providerLock,
                lockSha256: hash(deployment.providerLock),
              });
              if (verified.executableSha256 !== expectedSha)
                throw new Error('Original qualified provider executable changed');
              for (const [name, expected] of Object.entries(verified.filesSha256)) {
                const file = await owned(join(path, name));
                if (file.binding.sha256 !== expected) throw new Error('Original provider package changed');
                providerBindings[`${sourceName}:${name}`] = file.binding;
              }
            }
            providers = await monitorOriginalInputs(providerBindings);
            providerInputs = freezeAdmittedCaptureInputs(providerBindings);
          };
          prepareCapture = async () => {
            if (!capture) throw new Error('Original GCP guest capture controller is not qualified');
            await bindProviders();
            await capture.prepare?.(captureContext);
            if (originalCreationQualified) {
              preparedCreationScope = await prepareOriginalCreationScope(captureContext);
              await assertPreparedCreationScope(preparedCreationScope);
            }
          };
          const executionPolicy: SignalFreeExecutionPolicy = {
            python: { path: runtime.python, sha256: pins.pythonSha256 },
            executable: { path: terraformPath, sha256: versionProfile.terraformSha256 },
            originalStartMs: start,
            originalDeadlineMs: deadline,
            assertOriginal,
            assertOriginalIdentity: async () => {
              await inputChecks.assertCaptureWithinDeadline();
              if (preparedCreationScope) await assertPreparedCreationScope(preparedCreationScope);
              if (captureClosed) {
                if (!capture?.readClosedReaderGroupInputs)
                  throw new Error('Original closed installed capture evidence unavailable');
                await capture.readClosedReaderGroupInputs();
              } else await capture?.assertOriginal();
            },
            // Output reads are performed by the collectors themselves. Bind
            // them to the same original files and prepared scope without
            // recursively verifying every collector at each prefix read.
            assertOutputIdentity: async () => {
              await inputChecks.assertCaptureWithinDeadline();
              if (preparedCreationScope) await assertPreparedCreationScope(preparedCreationScope);
            },
            assertFinalInputs: assertInputs,
            assertFinalOutputIdentity: inputChecks.assertCaptureInputs,
            beforeRelease: async (admission) => {
              const currentGroup = join(directory, 'google-runtime-groups', randomUUID());
              await privateDirectory(currentGroup);
              for (const name of ['claim.json', 'lifetime.json'])
                await writeFile(
                  join(currentGroup, name),
                  await readFile(join(executionDirectory, executorLockName, name)),
                  { flag: 'wx', mode: 0o400 },
                );
              const groupInputs: Record<string, OriginalInputBinding> = {};
              groups.push(Object.freeze({ directory: currentGroup, inputs: groupInputs }));
              for (const name of ['claim', 'lifetime'])
                groupInputs[name] = (await owned(join(currentGroup, `${name}.json`))).binding;
              Object.freeze(groupInputs);
              const originalCapture = captureInvocations.admit({
                identity: admission.identity,
                budget: { start: admission.originalStartMs, deadline: admission.originalDeadlineMs },
                groupDirectory: currentGroup,
                groupInputs,
                capture: admission.args[0] === 'apply' ? capture : undefined,
              });
              await verifyCaptureGroup(originalCapture);
              if (!['version', 'init'].includes(admission.args[0])) await bindProviders();
              if (admission.args[0] === 'apply') {
                if (!capture) throw new Error('Original GCP guest capture controller is not qualified');
                await capture.start(admission);
              }
            },
            finalCapture: async (finished) => {
              await finalizeInstalledCapture(captureInvocations, finished, {
                persist: async (value) => {
                  const resultPath = join(directory, `google-runtime-final-${randomUUID()}.private.json`);
                  await writeFile(resultPath, JSON.stringify(value), { flag: 'wx', mode: 0o400 });
                },
                verify: verifyCaptureGroup,
                assertInputs,
                assertInputIdentity: inputChecks.assertCaptureInputs,
              });
              if (captureInvocations.find(finished).capture) {
                if (!capture?.readClosedReaderGroupInputs)
                  throw new Error('Original installed final capture reader source unavailable');
                // Final capture ends the live worker lifetime. Close its original
                // readers before later ADC/state checks; never reenter that lifetime.
                await capture.closeAfterExecutorExit();
                await capture.readClosedReaderGroupInputs();
                captureClosed = true;
              }
            },
          };
          executor = cleanupSource
            ? createInstalledCleanupExecutor({
                directory: executionDirectory,
                originalCreate: cleanupSource,
                ...(absenceSource ? { absenceSource } : {}),
                ...(completedCleanup ? { completedCleanup } : {}),
                python: executionPolicy.python,
                terraform: executionPolicy.executable,
                originalStartMs: start,
                originalDeadlineMs: deadline,
                assertInputs: executionPolicy.assertOriginal,
                assertInputIdentity: executionPolicy.assertOriginalIdentity,
                assertFinalInputs: executionPolicy.assertFinalInputs,
                assertFinalOutputIdentity: executionPolicy.assertFinalOutputIdentity,
                beforeRelease: executionPolicy.beforeRelease,
                finalCapture: executionPolicy.finalCapture,
              })
            : signalFreeTerraformExecutor(executionPolicy);
          return {
            schemaVersion: 1,
            kind: 'google-adc-snapshot',
            owner,
            snapshotPath,
            snapshotSha256: hash(currentSource.bytes),
            accountSha256,
            audienceSha256,
            authenticationReceiptSha256: authenticated.authenticationReceiptSha256,
            qualificationSha256: pins.refreshQualificationSha256,
            verifiedAt: authenticated.verifiedAt,
            expiresNoEarlierThan: authenticated.expiresNoEarlierThan,
            // The executor owns live collector verification. The lease also
            // verifies after refusal, when the collector's live phase has ended.
            assertOriginal: () => assertOriginal(false),
            closeAfterExecutorExit: close,
          } satisfies GoogleAdcLease;
        } catch (error) {
          await close();
          throw error;
        }
      },
    };
    const execute: Executor = async (invocation) => {
      if (closing) throw new Error('Original installed runtime is closed for execution');
      if (invocation.cwd !== executionDirectory) throw new Error('Original Terraform execution directory changed');
      if (!executor || !originalEnvironment || !compileInvocation)
        throw new Error('Original installed ADC lease has not been acquired');
      if (
        invocation.env.XCSH_API_URL !== originalEnvironment.XCSH_API_URL ||
        invocation.env.XCSH_API_TOKEN !== originalEnvironment.XCSH_API_TOKEN
      )
        throw new Error('Original selected Platform environment changed');
      if (!['version', 'init', 'validate', 'plan', 'show', 'output', 'apply'].includes(invocation.args[0]))
        throw new Error('Installed Terraform invocation is outside the owning runner');
      if (completedCleanup && invocation.args[0] === 'apply')
        throw new Error('Completed cleanup cannot submit an apply');
      if (cleanupSource && invocation.args[0] === 'plan' && !invocation.args.includes('-destroy'))
        throw new Error('Original installed cleanup admits only destroy planning');
      active++;
      let trackedCreate = false;
      try {
        await cleanupSource?.assertIndependentClosure();
        if (invocation.args[0] === 'apply') {
          if (planSource) {
            if (originalPlanSource) throw new Error('Original owning plan source cannot admit another apply actor');
            const originalProjection = await readOriginalTerraformPlanSource(
              invocation.originalPlanSource,
              sourceExpectation,
            );
            if (
              cleanupSource &&
              (originalProjection.receipt.operation !== 'destroy' ||
                originalProjection.receipt.actionInvocations?.length ||
                originalProjection.receipt.changes.some((row) => row.actions.join(',') !== 'delete'))
            )
              throw new Error('Original installed cleanup requires a source-issued delete-only saved plan');
            if (
              !cleanupSource &&
              originalProjection.receipt.operation === undefined &&
              originalProjection.receipt.changes.every((row) => row.actions.join(',') === 'create')
            ) {
              originalCreateReceipt = structuredClone(originalProjection.receipt);
              if (submission) {
                await submission.admit(originalProjection);
                trackedCreate = true;
              }
            }
            originalPlanSource = invocation.originalPlanSource;
          }
          if (!prepareCapture) throw new Error('Original installed capture preparation unavailable');
          await prepareCapture();
          if (preparedCreationScope) await assertPreparedCreationScope(preparedCreationScope);
        }
        const compiled = compileInvocation(invocation);
        const originalExecutor = executor;
        return trackedCreate && submission
          ? await submission.invokeNative(() => originalExecutor(compiled))
          : await executor(compiled);
      } finally {
        active--;
      }
    };
    const closedGcpCreateReaders = {
      readReference: retainReaderInputs.readReference,
      ...(submission ? { readUnsubmittedReference: () => submission.readReference() } : {}),
      assertIndependentClosure: async () => {
        if (!closing || active) throw new Error('Original installed GCP factory and execution must be closed');
        await store.verify();
        const parent = join(executionDirectory, '.terraform-executor-lock');
        let exists = true;
        try {
          await lstat(parent);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') exists = false;
          else throw error;
        }
        if (exists) await assertExecutorProcessGroupAbsent(parent);
        for (const group of groups) {
          if (
            Object.keys(group.inputs).sort().join(',') !== 'claim,lifetime' ||
            group.inputs.claim.path !== join(group.directory, 'claim.json') ||
            group.inputs.lifetime.path !== join(group.directory, 'lifetime.json')
          )
            throw new Error('Original installed GCP group bindings differ');
          const original = await monitorOriginalInputs(group.inputs);
          try {
            await original.assertOriginal();
            await assertExecutorProcessGroupAbsent(group.directory);
            await original.assertOriginal();
          } finally {
            original.close();
          }
        }
        if (!closing || active) throw new Error('Original installed GCP closure changed during inspection');
        await store.verify();
      },
    };
    return {
      ...(!cleanupSource ? { closedGcpCreateReaders } : {}),
      googleAdc,
      execute,
      ...(planSource ? { planSource } : {}),
      assertApplyReady: async () => {
        if (closing) throw new Error('Original installed runtime is closed for apply admission');
        if (!captureFactory) throw new Error('Original GCP guest capture controller is not qualified');
        await store.verify();
      },
    };
  };
}
