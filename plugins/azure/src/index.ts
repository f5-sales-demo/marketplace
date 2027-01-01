import type { PluginInterface } from './az/types';
import { azureAccountProfile, azurePersonCollector } from './person';
import { presentTool as enrichTool } from './presentation';
import { type AzureProbeApi, azureProbes, azureSetupPlan, declaredPlan } from './setup';

export { retryAfterMsFromHeaders } from './az/status';
export { azureInstallArgv, azureSetupPlan } from './setup';

interface AzureExtensionApi extends PluginInterface, AzureProbeApi {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  setLabel(label: string): void;
  registerTool?(tool: unknown): void;
  personProfile?: { registerCollector?(collector: ReturnType<typeof azurePersonCollector>): void };
  integrations: { register(definition: unknown): { invalidate?(): void } };
}

type ExtensionFactory = (pi: AzureExtensionApi) => void | Promise<void>;

const factory: ExtensionFactory = async (pi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('Azure');

  const probes = azureProbes(pi);
  const collector = azurePersonCollector(probes);
  const canonicalCollector = pi.personProfile?.registerCollector;
  const account = pi.integrations.register({
    id: 'azure',
    name: 'Azure',
    plugin: 'azure',
    kind: 'network',
    probe: probes.account,
    ...(canonicalCollector ? {} : { profile: azureAccountProfile }),
  });
  if (canonicalCollector) pi.personProfile?.registerCollector?.(collector);

  pi.integrations.register({
    id: 'azure_resource_graph',
    name: 'Azure Resource Graph',
    plugin: 'azure',
    kind: 'network',
    setup: declaredPlan(probes.checks),
    prepareSetup: (signal?: AbortSignal) => azureSetupPlan(probes.checks, signal),
    async probe(signal?: AbortSignal) {
      const result = await probes.readiness(signal);
      if (result.state === 'ready') account.invalidate?.();
      return result;
    },
  });

  const azAvailable = Boolean(Bun.which('az', { PATH: process.env.PATH }));

  if (azAvailable && typeof pi.registerTool === 'function') {
    const { createAzAccountShowTool } = await import('./tools/az-account-show');
    const { createAzGroupListTool } = await import('./tools/az-group-list');
    const { createAzResourceListTool } = await import('./tools/az-resource-list');
    const { createAzVmListTool } = await import('./tools/az-vm-list');
    const { createAzResourceGraphQueryTool } = await import('./tools/az-resource-graph-query');
    const { createAzActivityLogListTool } = await import('./tools/az-activity-log-list');
    const { createAzureCeInventoryTool } = await import('./tools/azure-ce-inventory');
    const { createAzExecTool } = await import('./tools/az-exec');
    const { createAzHelpTool } = await import('./tools/az-help');
    const { createAzureComputeDiscoverTool } = await import('./tools/azure-compute-discover');
    const { createAzureCePlanTool } = await import('./tools/azure-ce-plan');
    const { createAzureCeApplyTool } = await import('./tools/azure-ce-apply');
    const { createAzureCeStatusTool } = await import('./tools/azure-ce-status');
    const { createAzureCeDiagnoseTool } = await import('./tools/azure-ce-diagnose');
    const { createAzureCloudInitAnalyzeTool } = await import('./tools/azure-cloud-init-analyze');

    pi.registerTool(presentTool(createAzAccountShowTool(pi)));
    pi.registerTool(presentTool(createAzGroupListTool(pi)));
    pi.registerTool(presentTool(createAzResourceListTool(pi)));
    pi.registerTool(presentTool(createAzVmListTool(pi)));
    pi.registerTool(presentTool(createAzResourceGraphQueryTool(pi)));
    pi.registerTool(presentTool(createAzActivityLogListTool(pi)));
    pi.registerTool(presentTool(createAzureCeInventoryTool(pi)));
    pi.registerTool(presentTool(createAzExecTool(pi)));
    pi.registerTool(presentTool(createAzHelpTool(pi)));
    pi.registerTool(presentTool(createAzureComputeDiscoverTool(pi)));
    pi.registerTool(presentTool(createAzureCePlanTool(pi)));
    pi.registerTool(presentTool(createAzureCeApplyTool(pi)));
    pi.registerTool(presentTool(createAzureCeStatusTool(pi)));
    pi.registerTool(presentTool(createAzureCeDiagnoseTool(pi)));
    pi.registerTool(presentTool(createAzureCloudInitAnalyzeTool(pi)));
  }
};

export default factory;
