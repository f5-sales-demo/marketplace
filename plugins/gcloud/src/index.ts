import type { ExtensionFactory } from '@f5-sales-demo/xcsh';
import { gcloudAccountProfile, gcloudPersonCollector } from './person';
import { presentTool as enrichTool } from './presentation';
import { gcloudProbes, gcloudSetup } from './setup';
import { detectErrorType, errorResult, renderError } from './tools/shared';

export { retryAfterMsFromHeaders } from './gcloud/exec';
export { gcloudInstallArgv } from './setup';

interface GcloudIntegrationApi {
  integrations: { register(definition: unknown): void };
  personProfile?: { registerCollector?(collector: ReturnType<typeof gcloudPersonCollector>): void };
}

/**
 * Wrap a factory tool so any error that still propagates out of its execute()
 * is converted into a structured error result carrying details.errorType.
 *
 * The per-tool handlers already catch gcloud errors and return a friendly
 * errorResult (a normal result); those never reach this wrapper. A genuine
 * cancellation (AbortError / ToolAbortError) is re-thrown so the agent loop
 * can distinguish user cancellation from a real tool failure.
 */
export function withErrorType<T extends { name: string; execute: (...args: never[]) => Promise<unknown> }>(tool: T): T {
  const originalExecute = tool.execute.bind(tool) as (...args: unknown[]) => Promise<unknown>;
  return {
    ...tool,
    execute: (async (...args: unknown[]) => {
      try {
        return await originalExecute(...args);
      } catch (err) {
        if (args[2] instanceof AbortSignal) args[2].throwIfAborted();
        const name = (err as { name?: string } | null | undefined)?.name;
        if (name === 'AbortError' || name === 'ToolAbortError') throw err;
        return errorResult(renderError(err), { tool: tool.name, errorType: detectErrorType(err) });
      }
    }) as T['execute'],
  };
}

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('GCloud');
  const probes = gcloudProbes(pi);
  const { declared, prepare } = gcloudSetup(probes);
  const api = pi as typeof pi & GcloudIntegrationApi;
  const collector = gcloudPersonCollector(probes);
  const hasCollector = typeof api.personProfile?.registerCollector === 'function';
  api.integrations.register({
    id: 'gcloud',
    name: 'Google Cloud',
    plugin: 'gcloud',
    kind: 'network',
    dependencies: ['platform'],
    setup: declared,
    prepareSetup: prepare,
    probe: probes.readiness,
    ...(hasCollector ? {} : { profile: gcloudAccountProfile }),
  });
  if (hasCollector) api.personProfile?.registerCollector?.(collector);

  // Check if gcloud CLI is available
  const gcloudAvailable = Boolean(Bun.which('gcloud', { PATH: process.env.PATH }));

  // Only register tools when the gcloud CLI is present.
  if (gcloudAvailable && typeof pi.registerTool === 'function') {
    const { createGcloudConfigListTool } = await import('./tools/gcloud-config-list');
    const { createGcloudProjectsListTool } = await import('./tools/gcloud-projects-list');
    const { createGcloudComputeInstancesListTool } = await import('./tools/gcloud-compute-instances-list');
    const { createGcloudStorageBucketsListTool } = await import('./tools/gcloud-storage-buckets-list');
    const { createGcloudExecTool } = await import('./tools/gcloud-exec');
    const { createGcloudHelpTool } = await import('./tools/gcloud-help');
    const { createGcpCeTools } = await import('./tools/gcp-ce');

    pi.registerTool(presentTool(withErrorType(createGcloudConfigListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudProjectsListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudComputeInstancesListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudStorageBucketsListTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudExecTool(pi))));
    pi.registerTool(presentTool(withErrorType(createGcloudHelpTool(pi))));
    for (const tool of createGcpCeTools(pi)) pi.registerTool(presentTool(withErrorType(tool)));
  }

  // Session start: notify if CLI missing
  if (typeof pi.on === 'function') {
    pi.on('session_start', async (_event: unknown, _ctx: { cwd: string }) => {
      if (!gcloudAvailable) {
        pi.logger.debug('GCloud: gcloud CLI not found');
      }
    });
  }
};

export default factory;

export { openGcpAppliedCleanupRuntime } from './ce/applied-cleanup-runtime';
export {
  persistGcpAppliedSourceCleanupOrigin,
  persistGcpAppliedSourceCleanupReview,
} from './ce/applied-source-cleanup-durable';
export {
  openGcpAppliedSourceTeardownOrigin,
  readGcpAppliedSourceTeardownOrigin,
  resumeGcpAppliedSourceTeardownOrigin,
} from './ce/applied-source-teardown-origin';
export { openGcpCaptureCleanupAdmission } from './ce/capture-cleanup-admission';
export { createGcpCaptureCleanupCli } from './ce/capture-cleanup-cli';
export {
  persistGcpCaptureCleanupOrigin,
  persistGcpCaptureCleanupReview,
  resumeGcpCaptureCleanupOrigin,
} from './ce/capture-cleanup-durable';
export { readGcpCaptureCleanupStateCandidate } from './ce/capture-cleanup-state';
export { openGcpCapturedCleanupRuntime } from './ce/captured-cleanup-runtime';
export { openGcpCapturedTeardownOrigin, readGcpCapturedTeardownOrigin } from './ce/captured-teardown-origin';
export {
  openInitialGcpAppliedCleanupRuntime,
  resumeInitialGcpAppliedCleanupRuntime,
} from './ce/initial-qualification-applied-cleanup';
export { readPublicTerraformCleanupOwnership } from './ce/terraform-public-teardown';
