export { inspectOriginalGcpBootstrap, readOriginalGcpBootstrapJwt } from './ce/gcp-bootstrap-evidence';
export { openOriginalGcpBootstrapObservation } from './ce/gcp-bootstrap-observation';
export { createGcpLifecycleHttpPort } from './ce/gcp-http';
export { assertOriginalGcpPlatformHttpBody, openGcpLifecycleHttpCapture } from './ce/gcp-http-capture';

import { HttpCeV2Driver } from './ce/driver';
import { type CeEventBus, createCePlatformService, registerCePlatformService } from './ce/service';
import { presentTool as enrichTool } from './presentation';
import type { PlatformToolApi, PlatformToolContext } from './types';

interface PlatformExtensionApi extends PlatformToolApi {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  setLabel(label: string): void;
  registerTool(tool: unknown): void;
  integrations: { register<_T>(definition: unknown): unknown };
  settings?: { get(key: string): unknown };
  events?: CeEventBus;
  on?: (event: 'session_start' | 'context', handler: (event: unknown, context: PlatformToolContext) => void) => void;
}

type ExtensionFactory = (pi: PlatformExtensionApi) => void | Promise<void>;

function activeLoginEnvironment(
  pi: PlatformExtensionApi,
  settings?: PlatformToolContext['settings'],
): Record<string, string | undefined> {
  const environment = { ...process.env };
  const selectedSettings = settings ?? pi.settings;
  let profileAuthority = false;
  try {
    profileAuthority = selectedSettings?.get('xcsh.loginAuthority') === 'profile';
  } catch (error) {
    // Older published hosts throw for unknown keys and declare contextAuthority instead.
    if (!(error instanceof TypeError) || !selectedSettings) throw error;
    const legacy = selectedSettings.get('xcsh.contextAuthority');
    if (legacy !== 'context' && legacy !== 'environment') throw error;
  }
  const configured = selectedSettings?.get('bash.environment');
  const profileKeys = new Set([
    'XCSH_LOGIN_PROFILE',
    'XCSH_API_URL',
    'XCSH_API_TOKEN',
    'XCSH_TENANT',
    'XCSH_NAMESPACE',
  ]);
  if (profileAuthority) {
    for (const key of profileKeys) delete environment[key];
    environment.XCSH_LOGIN_PROFILE = '';
  }
  if (!configured || typeof configured !== 'object' || Array.isArray(configured)) return environment;
  for (const [name, value] of Object.entries(configured as Record<string, unknown>)) {
    if (
      /^XCSH_[A-Z0-9_]+$/.test(name) &&
      typeof value === 'string' &&
      ((profileAuthority && profileKeys.has(name)) || environment[name] === undefined)
    )
      environment[name] = value;
  }
  return environment;
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('F5 Distributed Cloud Platform');
  let sessionSettings: PlatformToolContext['settings'];
  const observeSession = (_event: unknown, context: PlatformToolContext) => {
    sessionSettings = context.settings;
  };
  pi.on?.('session_start', observeSession);
  pi.on?.('context', observeSession);
  if (pi.events) {
    const service = () => createCePlatformService(activeLoginEnvironment(pi, sessionSettings));
    registerCePlatformService(pi.events, {
      gcpBootstrapSource: () => {
        const active = service();
        if (!active.gcpBootstrapSource) throw new Error('Verified Platform bootstrap source unavailable');
        return active.gcpBootstrapSource();
      },
      gcpBootstrapObservation: (owner, contextName, binding) => {
        const active = service();
        if (!active.gcpBootstrapObservation) throw new Error('Original Platform bootstrap observation unavailable');
        return active.gcpBootstrapObservation(owner, contextName, binding);
      },
      storage: (owner) => service().storage(owner),
      capabilities: (contextName) => service().capabilities(contextName),
      runtime: (engine, contextName) => service().runtime(engine, contextName),
      gcpObservations: (owner, contextName, signal) => {
        const active = service();
        if (!active.gcpObservations) throw new Error('GCP observations unavailable');
        return active.gcpObservations(owner, contextName, signal);
      },
      gcpLifecycle: (owner, contextName, signal) => {
        const active = service();
        if (!active.gcpLifecycle) throw new Error('GCP lifecycle unavailable');
        return active.gcpLifecycle(owner, contextName, signal);
      },
    });
  }
  const makeDriver = (context?: PlatformToolContext) => {
    if (context?.settings) sessionSettings = context.settings;
    return new HttpCeV2Driver(activeLoginEnvironment(pi, context?.settings ?? sessionSettings));
  };
  const registerPlatform = (kind: 'login_wizard' | 'context_wizard') =>
    pi.integrations.register({
      id: 'platform',
      name: 'F5 Distributed Cloud Platform',
      plugin: 'platform',
      kind: 'local',
      setup: {
        pluginDependencies: [],
        requiredEnvironment: ['XCSH_API_URL', 'XCSH_API_TOKEN', 'XCSH_TENANT'],
        profileFields: [],
        steps: [],
        verification: [],
        guidedAction: { kind },
      },
      async probe(signal?: AbortSignal) {
        const {
          XCSH_API_URL: url,
          XCSH_API_TOKEN: token,
          XCSH_TENANT: tenant,
        } = activeLoginEnvironment(pi, sessionSettings);
        if (!url || !token || !tenant) return { state: 'setup_required', reason: 'not_authenticated' };
        let endpoint: URL;
        try {
          const base = new URL(url);
          const local = base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
          if ((base.protocol !== 'https:' && !local) || base.username || base.password || base.search || base.hash)
            return { state: 'setup_required', reason: 'invalid_configuration' };
          endpoint = new URL(base);
          endpoint.pathname = base.pathname.replace(/\/+$/, '') + '/api/web/namespaces';
        } catch {
          return { state: 'setup_required', reason: 'invalid_configuration' };
        }
        const timeout = AbortSignal.timeout(10_000);
        let response: Response;
        try {
          response = await fetch(endpoint, {
            headers: { Accept: 'application/json', Authorization: `APIToken ${token}` },
            redirect: 'manual',
            signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
          });
        } catch {
          signal?.throwIfAborted();
          return { state: 'unavailable', reason: 'network' };
        }
        if (response.status === 401) return { state: 'setup_required', reason: 'expired' };
        if (response.status === 403) return { state: 'unavailable', reason: 'permission_denied' };
        if (response.status === 429) return { state: 'rate_limited', reason: 'rate_limited' };
        if (response.status >= 500) return { state: 'unavailable', reason: 'network' };
        if (!response.ok) return { state: 'error', reason: 'invalid_response' };
        try {
          const body: unknown = await response.json();
          if (body && typeof body === 'object' && 'items' in body && Array.isArray(body.items))
            return { state: 'ready', value: { tenantConfigured: true } };
        } catch {
          signal?.throwIfAborted();
          if (timeout.aborted) return { state: 'unavailable', reason: 'network' };
        }
        return { state: 'error', reason: 'invalid_response' };
      },
    });
  try {
    registerPlatform('login_wizard');
  } catch (error) {
    // Published hosts validate the setup plan before registering the integration.
    if (!(error instanceof Error) || error.message !== 'Invalid integration setup plan') throw error;
    registerPlatform('context_wizard');
  }
  if (typeof pi.registerTool !== 'function') return;
  const { createF5xcCeV2SiteTool } = await import('./tools/f5xc-ce-v2-site');
  const { createF5xcCeV2BootstrapTool } = await import('./tools/f5xc-ce-v2-bootstrap');
  const { createF5xcCeV2StatusTool } = await import('./tools/f5xc-ce-v2-status');
  const { createF5xcCeV2CapabilitiesTool } = await import('./tools/f5xc-ce-v2-capabilities');
  pi.registerTool(presentTool(createF5xcCeV2CapabilitiesTool(pi, makeDriver)));
  pi.registerTool(presentTool(createF5xcCeV2SiteTool(pi, makeDriver)));
  pi.registerTool(presentTool(createF5xcCeV2BootstrapTool(pi, makeDriver)));
  pi.registerTool(presentTool(createF5xcCeV2StatusTool(pi)));
};

export default factory;
