import { GCP_CE_API_RELEASE } from './contract';
import { collectGcpDeploymentFacts, type GcpDeploymentSources } from './deployment-review';
import { fingerprint } from './discovery';
import { translateGcpTerraformObserverSiteCompute } from './observer-plan';
import { GCP_OBSERVER_TERRAFORM_ARTIFACTS } from './terraform-public-artifacts';
import type { GcpCeIntent } from './types';
import { validateIntent } from './validation';

/** Initial collection scope only. This cannot issue public HA or execution authority. */
export function assertInitialGcpQualificationScope(intent: GcpCeIntent) {
  intent = structuredClone(intent);
  validateIntent(intent);
  const nodes = intent.sites[0]?.nodes;
  if (
    intent.schemaVersion !== 2 ||
    intent.engine !== 'terraform' ||
    intent.operation !== 'deploy' ||
    intent.region !== 'northamerica-northeast1' ||
    intent.machineType !== 'n2-standard-8' ||
    intent.diskGiB !== 80 ||
    !intent.image.name.endsWith('-byol') ||
    intent.sites.length !== 1 ||
    nodes?.length !== 3 ||
    !intent.observer ||
    intent.egress.mode !== 'external-ip' ||
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0 ||
    fingerprint(nodes.map((node) => node.zone).sort()) !==
      fingerprint(['northamerica-northeast1-a', 'northamerica-northeast1-b', 'northamerica-northeast1-c']) ||
    nodes.some((node) => fingerprint(node.interfaces) !== fingerprint(nodes[0].interfaces))
  )
    throw new Error('Exact initial three-node Terraform qualification scope required');
  const translated = translateGcpTerraformObserverSiteCompute(
    intent,
    GCP_OBSERVER_TERRAFORM_ARTIFACTS.versions,
    intent.observer,
  );
  return {
    schemaVersion: 1 as const,
    kind: 'initial-gcp-terraform-ha-qualification' as const,
    intentFingerprint: fingerprint(intent),
    inventory: translated.inventory,
    configurationFingerprint: fingerprint(translated.configuration),
    originalOperationMs: 7200000 as const,
    finalReserveMs: 300000 as const,
    executionAuthorized: false as const,
    publicationQualified: false as const,
  };
}

/** Reuse the complete current fact checks; public HA lifecycle admission stays separate. */
export async function collectInitialGcpQualificationPrerequisites(
  intent: GcpCeIntent,
  sources: GcpDeploymentSources,
  signal?: AbortSignal,
) {
  intent = structuredClone(intent);
  signal?.throwIfAborted();
  const scope = assertInitialGcpQualificationScope(intent);
  const boundary = await sources.contract(signal);
  if (
    fingerprint(boundary.release) !== fingerprint(GCP_CE_API_RELEASE) ||
    boundary.reason !== 'gcp_provider_requires_consumer_qualification' ||
    !boundary.observations ||
    !boundary.haObservations ||
    boundary.singleNodeLifecycle?.availability !== 'evidence_backed_single_node' ||
    boundary.singleNodeLifecycle.node_count !== 1 ||
    boundary.singleNodeLifecycle.interface_count !== 2 ||
    boundary.singleNodeLifecycle.consumer_runtime_qualification_required !== true ||
    fingerprint(boundary.observations) !==
      fingerprint({
        configuration: '/api/config/namespaces/system/securemesh_site_v2s/{site}',
        registrations: '/api/register/namespaces/system/registrations_by_site/{site}',
        health: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health',
      }) ||
    fingerprint(boundary.haObservations) !==
      fingerprint({
        componentStatus: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/ves-system/status?cached=false',
        serviceInventory: '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/list-service',
      })
  )
    throw new Error('Verified immutable GCP bootstrap and observation mapping required');
  const prerequisites = await collectGcpDeploymentFacts(intent, sources, boundary, signal);
  return { ...scope, prerequisites };
}
