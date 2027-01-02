import { presentTool as enrichTool } from './presentation';
import {
  type ControllerInvoker,
  controllerEnvironment,
  createKvmSmsv2Tools,
  invokeController as defaultInvokeController,
  KVM_SMSV2_CONTROLLER,
  supportsKvmController,
} from './tools';

interface KvmExtensionApi {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  typebox: { Type: Record<string, (...args: unknown[]) => unknown> };
  setLabel(label: string): void;
  registerTool?(tool: unknown): void;
  integrations: { register<_T>(definition: unknown): unknown };
  settings?: { get(key: string): unknown };
  on?(event: string, handler: unknown): void;
}

const factory = async (pi: KvmExtensionApi, invokeController: ControllerInvoker = defaultInvokeController) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('KVM SMSv2');
  const supported = supportsKvmController();
  async function probe(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!supported) return { state: 'unavailable', reason: 'unsupported_host' };
    try {
      const result = await invokeController(
        'setup',
        {},
        'status',
        controllerEnvironment({ settings: pi.settings }),
        signal,
      );
      signal?.throwIfAborted();
      const status = result.result as { state?: string; reason?: string } | undefined;
      if (status?.state === 'ready') return { state: 'ready', value: result };
      if (status?.reason === 'unsupported_host' || status?.reason === 'permission_denied')
        return { state: 'unavailable', reason: status.reason, value: result };
      if (status?.state === 'setup_required')
        return { state: 'setup_required', reason: status.reason ?? 'dependency_missing', value: result };
      return { state: 'error', reason: 'invalid_response' };
    } catch {
      signal?.throwIfAborted();
      return { state: 'error', reason: 'invalid_response' };
    }
  }
  const validate = async (signal?: AbortSignal) => {
    const status = await probe(signal);
    if (status.reason === 'unsupported_host') throw new Error('KVM requires Ubuntu 24.04 x86-64.');
    if (status.reason === 'permission_denied')
      throw new Error('KVM setup requires passwordless sudo. Verify sudo -n true.');
    if (status.reason === 'not_authenticated')
      throw new Error('Select an active F5 login profile and application namespace in Platform.');
    if (status.state === 'error') throw new Error('KVM controller readiness could not be verified.');
  };
  pi.integrations.register({
    id: 'kvm',
    name: 'KVM Secure Mesh Site v2',
    plugin: 'kvm',
    kind: 'local',
    // The runtime checks dependencies before calling probe.
    dependencies: supported ? ['platform'] : [],
    setup: {
      pluginDependencies: ['platform'],
      requiredEnvironment: ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_NAMESPACE'],
      profileFields: [],
      steps: [
        {
          kind: 'install',
          argv: [KVM_SMSV2_CONTROLLER, '--json', 'setup', 'apply'],
          timeoutMs: 7_200_000,
          environment: ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_NAMESPACE'],
          isSatisfied: async (signal?: AbortSignal) => (await probe(signal)).state === 'ready',
        },
      ],
      validate,
      verification: [
        {
          argv: [KVM_SMSV2_CONTROLLER, '--json', 'setup', 'status'],
          timeoutMs: 60_000,
        },
      ],
    },
    probe,
  });
  if (typeof pi.registerTool === 'function')
    for (const tool of createKvmSmsv2Tools(pi, invokeController)) pi.registerTool(presentTool(tool));
};

export default factory;
