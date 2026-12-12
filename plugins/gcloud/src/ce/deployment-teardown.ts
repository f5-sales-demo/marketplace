import { join } from 'node:path';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import type { CePlatformService } from '../../../platform/src/ce/service';
import type { GcloudExecApi } from '../gcloud/exec';
import { translateGcpNativeCompute } from './compute-plan';
import { GCP_CE_API_RELEASE, type GcpCeContractBoundary } from './contract';
import { fingerprint } from './discovery';
import type { GcpOperationStore } from './native-operation';
import { applyGcpNativeTeardown } from './native-teardown';
import {
  assertGcpResourceOwnership,
  type GcpResourceIdentity,
  type GcpResourceSelector,
  readGcpResourceInventory,
  validateGcpResourceIdentity,
  validateGcpResourceSelector,
} from './ownership';
import type { GcpPolicyReceipt } from './policy';
import { planGcpOwnedTeardown } from './teardown-plan';
import { assertGcpTerraformHaProfile, gcpOwnedTerraformCleanupLifecycleFingerprint } from './terraform-ha-profile';
import type { GcpTerraformTeardownRuntime } from './terraform-teardown';
import type { GcpCeIntent } from './types';
import { validateIntent } from './validation';

export function assertGcpTeardownProfile(
  intent: GcpCeIntent,
  contract: GcpCeContractBoundary,
  engine: 'native' | 'terraform' = 'native',
) {
  validateIntent(intent);
  if (intent.engine !== engine) throw new Error(`Teardown requires owning engine ${engine}`);
  const ha = engine === 'terraform' && intent.sites.length === 1 && intent.sites[0].nodes.length === 3;
  if (ha) assertGcpTerraformHaProfile(intent, contract);
  assertTeardownScope(intent, contract, ha);
}
function assertTeardownScope(intent: GcpCeIntent, contract: GcpCeContractBoundary, ha: boolean) {
  if (!contract.singleNodeLifecycle || fingerprint(contract.release) !== fingerprint(GCP_CE_API_RELEASE))
    throw new Error('Qualified immutable teardown contract required');
  if (
    intent.sites.length !== 1 ||
    (!ha && intent.sites[0].nodes.length !== 1) ||
    intent.sites[0].nodes[0].interfaces.length !== 2 ||
    intent.sites[0].nodes[0].interfaces[1].role !== 'sli' ||
    intent.egress.mode !== 'external-ip' ||
    intent.ingress.profile !== 'none' ||
    intent.routing.profile !== 'static-insertion' ||
    intent.routing.destinationCidrs.length !== 0
  )
    throw new Error('Qualified disposable single-node teardown profile required');
}
async function storage(platform: CePlatformService, intent: GcpCeIntent) {
  const store = await platform.storage({
    deploymentId: intent.deploymentName,
    provider: 'gcp',
    engine: 'native',
    account: intent.project,
    region: intent.region,
  });
  const saved = (await store.read('gcp-deployment-intent.json')) as {
    intent?: GcpCeIntent;
    intentFingerprint?: string;
    platformContext?: string;
  };
  if (
    !saved.intent ||
    saved.intentFingerprint !== fingerprint(intent) ||
    fingerprint(saved.intent) !== fingerprint(intent) ||
    saved.platformContext !== intent.platformContext
  )
    throw new Error('Persisted teardown deployment context differs');
  return store;
}
/** Resolve cleanup from the exact original owning source; this cannot admit a deployment. */
export async function resolveGcpTerraformTeardownLifecycle(
  runtime: GcpTerraformTeardownRuntime,
  intent: GcpCeIntent,
  contract: GcpCeContractBoundary,
) {
  if (intent.engine !== 'terraform') throw new Error('Teardown requires owning engine terraform');
  validateIntent(intent);
  const ha = intent.sites.length === 1 && intent.sites[0].nodes.length === 3;
  if (!ha) {
    assertGcpTeardownProfile(intent, contract, 'terraform');
    return undefined;
  }
  const lifecycle = await gcpOwnedTerraformCleanupLifecycleFingerprint(runtime, intent, contract);
  assertTeardownScope(intent, contract, true);
  return lifecycle;
}
export function assertGcpTeardownTopology(intent: GcpCeIntent, resources: GcpResourceIdentity[]) {
  const node = intent.sites[0].nodes[0],
    site = intent.sites[0].name;
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const required = [
    `${prefix}/zones/${node.zone}/instances/${node.name}`,
    ...node.interfaces.flatMap((nic) => [
      `${prefix}/global/networks/${nic.network}`,
      `${prefix}/regions/${intent.region}/subnetworks/${nic.subnet}`,
    ]),
  ];
  const disks = resources.filter((resource) => resource.kind === 'disk');
  if (
    resources.length !== 6 ||
    disks.length !== 1 ||
    disks[0].nodeName !== node.name ||
    disks[0].siteName !== site ||
    !disks[0].selfLink.startsWith(`${prefix}/zones/${node.zone}/disks/`) ||
    required.some((link) => resources.filter((r) => r.selfLink === link).length !== 1)
  )
    throw new Error('Complete disposable teardown topology required');
}
/** Partial cleanup requires an unambiguous completed creation journal, never labels or inferred adoption. */
async function assertNativeCleanupTopology(
  store: GcpOperationStore,
  intent: GcpCeIntent,
  resources: GcpResourceIdentity[],
) {
  if (resources.length === 6) return assertGcpTeardownTopology(intent, resources);
  const cloud = translateGcpNativeCompute(intent);
  const checkpoint = (await store.read(`gcp-create-${cloud.sha256.slice(7)}.json`)) as {
    planHash?: string;
    actions?: Record<string, { state?: string }>;
  };
  if (
    checkpoint.planHash !== cloud.sha256 ||
    !checkpoint.actions ||
    !resources.length ||
    Object.entries(checkpoint.actions).some(
      ([id, action]) => action.state !== 'done' || !cloud.actions.some((a) => a.id === id),
    )
  )
    throw new Error('Partial cleanup requires reconciled creation journal');
  const node = intent.sites[0].nodes[0];
  const prefix = `https://www.googleapis.com/compute/v1/projects/${intent.project}`;
  const expected = cloud.actions
    .filter((action) => checkpoint.actions?.[action.id]?.state === 'done')
    .map((action) => {
      if (action.dependencies.some((id) => checkpoint.actions?.[id]?.state !== 'done'))
        throw new Error('Creation journal dependency differs');
      const name = action.argv[action.kind === 'subnetwork' ? 4 : 3];
      const scope =
        action.kind === 'instance'
          ? `zones/${node.zone}/instances`
          : action.kind === 'network'
            ? 'global/networks'
            : `regions/${intent.region}/subnetworks`;
      return `${prefix}/${scope}/${name}`;
    });
  const disks = resources.filter((resource) => resource.kind === 'disk');
  const hasInstance = expected.includes(`${prefix}/zones/${node.zone}/instances/${node.name}`);
  if (
    disks.length !== (hasInstance ? 1 : 0) ||
    resources.length !== expected.length + disks.length ||
    expected.some((link) => resources.filter((resource) => resource.selfLink === link).length !== 1) ||
    disks.some(
      (disk) =>
        disk.nodeName !== node.name ||
        disk.siteName !== intent.sites[0].name ||
        !disk.selfLink.startsWith(`${prefix}/zones/${node.zone}/disks/`),
    )
  )
    throw new Error('Partial cleanup ledger differs from completed creation journal');
}
export function gcpTeardownResourceObservationArgs(resource: GcpResourceSelector | GcpResourceIdentity): string[] {
  if (Object.hasOwn(resource, 'id')) validateGcpResourceIdentity(resource as GcpResourceIdentity);
  else validateGcpResourceSelector(resource);
  if (!['instance', 'disk', 'network', 'subnetwork', 'firewall'].includes(resource.kind))
    throw new Error('Qualified disposable teardown resource kind required');
  const parts = resource.selfLink.split('/'),
    scope = parts[7],
    location = parts[8],
    name = parts.at(-1) as string;
  const base =
    resource.kind === 'subnetwork'
      ? ['compute', 'networks', 'subnets']
      : [
          'compute',
          resource.kind === 'instance'
            ? 'instances'
            : resource.kind === 'disk'
              ? 'disks'
              : resource.kind === 'firewall'
                ? 'firewall-rules'
                : 'networks',
        ];
  return [
    ...base,
    'describe',
    name,
    `--project=${resource.project}`,
    ...(scope === 'zones' ? [`--zone=${location}`] : scope === 'regions' ? [`--region=${location}`] : []),
    '--format=json(id,selfLink)',
  ];
}
export async function observeGcpTeardownResource(
  api: GcloudExecApi,
  resource: GcpResourceSelector | GcpResourceIdentity,
  signal?: AbortSignal,
) {
  const response = await api.exec('gcloud', gcpTeardownResourceObservationArgs(resource), { signal });
  signal?.throwIfAborted();
  if (response.exitCode !== 0) {
    if (/\b404\b|was not found|not found/i.test(response.stderr)) return null;
    throw new Error('Teardown ownership observation unavailable');
  }
  const result = JSON.parse(response.stdout) as { id: string; selfLink: string };
  if (!result || typeof result !== 'object' || Array.isArray(result) || result.selfLink !== resource.selfLink)
    throw new Error('Observed GCP resource scope differs');
  validateGcpResourceIdentity({ ...resource, id: result.id, selfLink: result.selfLink });
  return { id: result.id, selfLink: result.selfLink };
}
export function assertGcpTeardownPolicyFresh(policy: GcpPolicyReceipt) {
  const age = Date.now() - Date.parse(policy.observedAt);
  if (
    policy.identity !== 'f5xc-ce-automation-policy/v2' ||
    !/^sha256:[a-f0-9]{64}$/.test(policy.normalizedSha256) ||
    !Number.isFinite(age) ||
    age < 0 ||
    age > 5 * 60_000
  )
    throw new Error('Current teardown policy required');
}
export async function planGcpDeploymentTeardown(
  platform: CePlatformService,
  api: GcloudExecApi,
  intent: GcpCeIntent,
  contract: GcpCeContractBoundary,
  policy: GcpPolicyReceipt,
  signal?: AbortSignal,
) {
  assertGcpTeardownProfile(intent, contract);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  if (!platform.gcpLifecycle) throw new Error('Qualified shared teardown lifecycle unavailable');
  const store = await storage(platform, intent),
    resources = await readGcpResourceInventory(store, intent);
  await assertNativeCleanupTopology(store, intent, resources);
  const cloud = planGcpOwnedTeardown(resources, {
    project: intent.project,
    region: intent.region,
    deploymentName: intent.deploymentName,
    engine: 'native',
  });
  const sources = [];
  for (const resource of resources) {
    const live = await observeGcpTeardownResource(api, resource, signal);
    if (!live) throw new Error('Initial teardown planning requires complete live inventory');
    await assertGcpResourceOwnership(store, resource, live);
    sources.push({ source: resource.selfLink, sha256: fingerprint(live) });
  }
  const lifecycle = await platform.gcpLifecycle(
    {
      deploymentId: intent.deploymentName,
      provider: 'gcp',
      engine: 'native',
      account: intent.project,
      region: intent.region,
    },
    intent.platformContext,
    signal,
  );
  const node = intent.sites[0].nodes[0],
    tokenName = `${node.name}-token`;
  const binding = await lifecycle.observeTeardown(tokenName, signal);
  const body = {
    schemaVersion: 1 as const,
    operation: 'teardown' as const,
    engine: 'native' as const,
    intentFingerprint: fingerprint(intent),
    deploymentName: intent.deploymentName,
    project: intent.project,
    region: intent.region,
    platformContext: intent.platformContext,
    apiRelease: contract.release,
    policyReceipt: policy,
    createdAt: new Date().toISOString(),
    cloud,
    platform: binding,
    sourceReceipts: sources,
    approval: 'required' as const,
    independentAbsence: 'required' as const,
  };
  const plan = { ...body, planHash: fingerprint(body) };
  await store.write(`gcp-reviewed-${plan.planHash.slice(7)}.json`, plan);
  return plan;
}
export type GcpDeploymentTeardownPlan = Awaited<ReturnType<typeof planGcpDeploymentTeardown>>;
export async function applyGcpDeploymentTeardown(
  platform: CePlatformService,
  api: GcloudExecApi,
  intent: GcpCeIntent,
  approvedHash: string,
  contract: GcpCeContractBoundary,
  policy: GcpPolicyReceipt,
  signal?: AbortSignal,
  onMutation?: () => void,
) {
  assertGcpTeardownProfile(intent, contract);
  assertGcpTeardownPolicyFresh(policy);
  signal?.throwIfAborted();
  if (!/^sha256:[a-f0-9]{64}$/.test(approvedHash) || !platform.gcpLifecycle)
    throw new Error('Exact reviewed teardown authorization required');
  const store = await storage(platform, intent);
  const plan = (await store.read(`gcp-reviewed-${approvedHash.slice(7)}.json`)) as GcpDeploymentTeardownPlan;
  const { planHash, ...body } = plan;
  if (
    plan.schemaVersion !== 1 ||
    plan.operation !== 'teardown' ||
    plan.engine !== 'native' ||
    plan.project !== intent.project ||
    plan.region !== intent.region ||
    plan.deploymentName !== intent.deploymentName ||
    plan.platformContext !== intent.platformContext ||
    planHash !== approvedHash ||
    fingerprint(body) !== approvedHash ||
    plan.intentFingerprint !== fingerprint(intent) ||
    fingerprint(plan.apiRelease) !== fingerprint(contract.release) ||
    plan.policyReceipt.normalizedSha256 !== policy.normalizedSha256
  )
    throw new Error('Reviewed teardown plan/contract differs');
  const authorizationName = `gcp-authorized-${approvedHash.slice(7)}.json`;
  let authorization: { planHash?: string } | undefined;
  try {
    authorization = (await store.read(authorizationName)) as typeof authorization;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const age = Date.now() - Date.parse(plan.createdAt);
  if (authorization ? authorization.planHash !== approvedHash : !Number.isFinite(age) || age < 0 || age > 5 * 60_000)
    throw new Error('Teardown authorization missing or review stale');
  const release = await acquireProcessLock(join(store.directory, '.gcp-deployment-lock'));
  try {
    const resources = await readGcpResourceInventory(store, intent);
    await assertNativeCleanupTopology(store, intent, resources);
    if (
      fingerprint(plan.cloud.resources.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink))) !==
      fingerprint(resources.slice().sort((a, b) => a.selfLink.localeCompare(b.selfLink)))
    )
      throw new Error('Reviewed teardown inventory differs');
    // Validate all resources before the first deletion, including later dependency targets.
    for (const resource of resources) {
      const live = await observeGcpTeardownResource(api, resource, signal);
      if (live) await assertGcpResourceOwnership(store, resource, live);
    }
    const lifecycle = await platform.gcpLifecycle(
      {
        deploymentId: intent.deploymentName,
        provider: 'gcp',
        engine: 'native',
        account: intent.project,
        region: intent.region,
      },
      intent.platformContext,
      signal,
    );
    const current = await lifecycle.observeTeardown(plan.platform.tokenName, signal);
    if (
      current.siteUid !== plan.platform.siteUid ||
      (plan.platform.siteAbsent && !current.siteAbsent) ||
      (!current.tokenAbsent && current.tokenIdentityHash !== plan.platform.tokenIdentityHash)
    )
      throw new Error('Reviewed teardown platform identity differs');
    await store.write(authorizationName, { planHash: approvedHash });
    const mutatingApi: GcloudExecApi = {
      exec: async (command, args, options) => {
        if (args.includes('delete')) onMutation?.();
        return api.exec(command, args, options);
      },
    };
    const shared = {
      read: (name: string) => store.read(name),
      write: (name: string, value: unknown) => store.write(name, value),
      exclusive: async <T>(fn: () => Promise<T>) => fn(),
    };
    const outcome = await applyGcpNativeTeardown(shared, mutatingApi, plan.cloud, plan.cloud.sha256, signal);
    if (outcome.state !== 'done') return { state: 'pending', phase: 'cloud', planHash: approvedHash };
    const token = current.tokenAbsent
      ? { absent: true }
      : await (async () => {
          onMutation?.();
          return lifecycle.revokeToken(plan.platform.tokenName, signal, plan.platform.tokenIdentityHash);
        })();
    if (!token.absent) return { state: 'pending', phase: 'token-revocation', planHash: approvedHash };
    const site = current.siteAbsent
      ? { absent: true }
      : await (async () => {
          onMutation?.();
          return lifecycle.deleteSite(signal);
        })();
    if (!site.absent) return { state: 'pending', phase: 'site-deletion', planHash: approvedHash };
    // Fresh absence reads after cloud and platform teardown; no label-based deletion.
    for (const resource of resources)
      if (await observeGcpTeardownResource(api, resource, signal))
        throw new Error('Independent cloud absence check failed');
    const absence = await lifecycle.observeTeardown(plan.platform.tokenName, signal);
    if (!absence.siteAbsent || !absence.tokenAbsent) throw new Error('Independent platform absence check failed');
    const evidence = {
      schemaVersion: 1,
      engine: 'native',
      deploymentName: intent.deploymentName,
      planHash: approvedHash,
      observedAt: new Date().toISOString(),
      cloudAbsent: resources.length,
      siteAbsent: true,
      tokenAbsent: true,
      state: 'done' as const,
    };
    await store.write(`gcp-evidence-${approvedHash.slice(7)}.json`, evidence);
    return evidence;
  } finally {
    await release();
  }
}
