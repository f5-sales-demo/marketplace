import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export const KVM_SMSV2_PROTOCOL = 'kvm.smsv2/v3';
export const KVM_SMSV2_CONTROLLER_VERSION = '3.0.4';
export const KVM_SMSV2_CONTROLLER = resolve(import.meta.dir, '..', 'scripts', 'kvm-smsv2ctl');

interface ExtensionApi {
  typebox: { Type: Record<string, (...args: unknown[]) => unknown> };
}

interface ToolExecutionContext {
  settings?: { get(key: string): unknown };
}

interface ControllerEnvelope {
  schemaVersion: typeof KVM_SMSV2_PROTOCOL;
  controllerVersion: string;
  action: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export type ControllerInvoker = (
  command: string,
  params?: Record<string, unknown>,
  action?: string,
  environment?: Record<string, string | undefined>,
  signal?: AbortSignal,
) => ControllerEnvelope | Promise<ControllerEnvelope>;

const CONTROLLER_LOGIN_KEYS = [
  'XCSH_API_URL',
  'XCSH_API_TOKEN',
  'XCSH_NAMESPACE',
  'XCSH_TENANT',
  'XCSH_LOGIN_PROFILE',
] as const;

export function controllerEnvironment(ctx?: ToolExecutionContext): Record<string, string | undefined> {
  const environment = { ...process.env };
  const active = ctx?.settings?.get('bash.environment');
  if (!active || typeof active !== 'object' || Array.isArray(active)) return environment;
  const values = active as Record<string, unknown>;
  if (['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_LOGIN_PROFILE'].some((name) => typeof values[name] === 'string')) {
    for (const name of CONTROLLER_LOGIN_KEYS) {
      const value = values[name];
      if (typeof value === 'string' && value) environment[name] = value;
      else delete environment[name];
    }
  }
  return environment;
}

export function parseControllerEnvelope(
  command: string,
  exitCode: number | null,
  stdout: Uint8Array,
  stderr: Uint8Array,
): ControllerEnvelope {
  const bytes = exitCode === 0 ? stdout : stderr;
  let envelope: ControllerEnvelope;
  try {
    envelope = JSON.parse(new TextDecoder().decode(bytes)) as ControllerEnvelope;
  } catch {
    throw new Error(`KVM SMSv2 controller returned an invalid envelope (exit ${exitCode})`);
  }
  if (envelope.schemaVersion !== KVM_SMSV2_PROTOCOL || envelope.action !== command)
    throw new Error('KVM SMSv2 controller returned an incompatible envelope');
  if (exitCode !== 0 || !envelope.ok) throw new Error(envelope.error ?? 'KVM SMSv2 controller failed');
  return envelope;
}

export function controllerArgv(command: string, params: Record<string, unknown> = {}, action?: string) {
  return [KVM_SMSV2_CONTROLLER, '--json', command, ...(action ? [action] : []), '--params', JSON.stringify(params)];
}

export async function runController(
  argv: string[],
  environment: Record<string, string | undefined>,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const child = Bun.spawn(argv, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: environment });
  const abort = () => child.kill('SIGTERM');
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).bytes(),
      new Response(child.stderr).bytes(),
    ]);
    signal?.throwIfAborted();
    return { exitCode, stdout, stderr };
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

export function supportsKvmController(
  host: Pick<NodeJS.Process, 'platform' | 'arch'> = process,
  readRelease = () => readFileSync('/etc/os-release', 'utf8'),
) {
  if (host.platform !== 'linux' || host.arch !== 'x64') return false;
  try {
    const release = readRelease();
    return /^ID=(?:ubuntu|"ubuntu")$/m.test(release) && /^VERSION_ID=(?:24\.04|"24\.04")$/m.test(release);
  } catch {
    return false;
  }
}

const containerMarkers = ['/.dockerenv', '/run/.containerenv', '/run/systemd/container'];
export const virtualizationGuidance =
  'KVM virtualization is unavailable. Enable CPU virtualization for this host or expose /dev/kvm to the guest.';

function hasKvmDevice() {
  try {
    return statSync('/dev/kvm').isCharacterDevice();
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR' ? false : undefined;
  }
}

/** An unknown capability or missing user access stays on the existing setup path. */
export function virtualizationUnavailable({
  hasDevice = hasKvmDevice,
  inContainer = () => containerMarkers.some((marker) => existsSync(marker)),
  readCpuInfo = () => readFileSync('/proc/cpuinfo', 'utf8'),
} = {}) {
  if (hasDevice() !== false) return false;
  // This setup can load host modules, but it does not attach host devices to a container.
  if (inContainer()) return true;
  try {
    const flags = [...readCpuInfo().matchAll(/^flags[ \t]*:[ \t]*(\S[^\r\n]*)/gm)];
    return (
      flags.length > 0 &&
      !flags.some(([, values]) => values.split(/\s+/).some((flag) => flag === 'vmx' || flag === 'svm'))
    );
  } catch {
    return false;
  }
}

export function kvmHostUnavailableReason(): 'unsupported_host' | 'virtualization_unavailable' | undefined {
  if (!supportsKvmController()) return 'unsupported_host';
  if (virtualizationUnavailable()) return 'virtualization_unavailable';
}

export const invokeController: ControllerInvoker = async (
  command,
  params = {},
  action,
  environment = process.env,
  signal,
) => {
  if (!supportsKvmController()) throw new Error('KVM requires Ubuntu 24.04 x86-64.');
  const result = await runController(controllerArgv(command, params, action), environment, signal);
  return parseControllerEnvelope(command, result.exitCode, result.stdout, result.stderr);
};

async function toolResult(
  name: string,
  invoke: ControllerInvoker,
  params: Record<string, unknown>,
  ctx?: ToolExecutionContext,
  signal?: AbortSignal,
) {
  const action = name.replace('kvm_smsv2_', '');
  try {
    signal?.throwIfAborted();
    const result = await invoke(action, params, undefined, controllerEnvironment(ctx), signal);
    signal?.throwIfAborted();
    return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
  } catch (error) {
    if (signal?.aborted) throw error;
    const result = {
      schemaVersion: KVM_SMSV2_PROTOCOL,
      controllerVersion: KVM_SMSV2_CONTROLLER_VERSION,
      action,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result, isError: true };
  }
}

export function createKvmSmsv2Tools(pi: ExtensionApi, invoke: ControllerInvoker = invokeController) {
  const { Type } = pi.typebox;
  const siteName = Type.Optional(
    Type.String({ description: 'Persisted XC site name override for the first run only.' }),
  );
  const applicationNamespace = Type.Optional(
    Type.String({
      description:
        'Selected project namespace for the HTTP-LB and origin pool; uses the active XCSH_NAMESPACE when omitted. The site remains in system.',
    }),
  );
  const deployment = Type.Object({ siteName, applicationNamespace });
  return [
    {
      name: 'kvm_smsv2_readiness',
      label: 'KVM SMSv2 readiness',
      description:
        'Inspect Ubuntu, wired LAN and bridge ownership, virtualization, capacity, services, and immutable artifacts.',
      parameters: Type.Object({}),
      execute: async (
        _id: string,
        _params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        _onUpdate: unknown,
        ctx: ToolExecutionContext,
      ) => toolResult('kvm_smsv2_readiness', invoke, {}, ctx, signal),
    },
    {
      name: 'kvm_smsv2_deploy',
      label: 'Deploy KVM SMSv2',
      description:
        'Prepare a rollback-protected wired bridge and execute one exact-hash, two-NIC CE and inside-VIP plan.',
      parameters: deployment,
      execute: async (
        _id: string,
        params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        _onUpdate: unknown,
        ctx: ToolExecutionContext,
      ) => toolResult('kvm_smsv2_deploy', invoke, params, ctx, signal),
    },
    {
      name: 'kvm_smsv2_status',
      label: 'KVM SMSv2 status',
      description: 'Report owned VM, SLO/SLI, XC site, VIP, origin, LAN HTTP, and receipt state.',
      parameters: Type.Object({}),
      execute: async (
        _id: string,
        _params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        _onUpdate: unknown,
        ctx: ToolExecutionContext,
      ) => toolResult('kvm_smsv2_status', invoke, {}, ctx, signal),
    },
    {
      name: 'kvm_smsv2_reconcile',
      label: 'Reconcile KVM SMSv2',
      description: 'Reconcile only the exact persisted and owned deployment through a new exact-hash saved plan.',
      parameters: deployment,
      execute: async (
        _id: string,
        params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        _onUpdate: unknown,
        ctx: ToolExecutionContext,
      ) => toolResult('kvm_smsv2_reconcile', invoke, params, ctx, signal),
    },
    {
      name: 'kvm_smsv2_destroy',
      label: 'Destroy KVM SMSv2',
      description:
        'Destroy only receipt-bound plugin resources and prove absence while preserving unrelated workloads.',
      parameters: Type.Object({}),
      execute: async (
        _id: string,
        _params: Record<string, unknown>,
        signal: AbortSignal | undefined,
        _onUpdate: unknown,
        ctx: ToolExecutionContext,
      ) => toolResult('kvm_smsv2_destroy', invoke, {}, ctx, signal),
    },
  ];
}
