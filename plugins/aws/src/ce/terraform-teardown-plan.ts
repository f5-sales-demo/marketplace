import { readdir } from 'node:fs/promises';
import type { CeDeploymentStore } from '../../../platform/src/ce/deployment-store';
import type { VerifiedIngressContract } from '../../../platform/src/ce/ingress-contract';
import type { CeRuntime } from '../../../platform/src/ce/runtime';
import type { AwsExecApi } from '../aws/exec';
import { verifyAwsCePlan } from './artifacts';
import { canonicalSha256 } from './canonical';
import type { AwsNativeRoutingCheckpoint } from './native-routing-checkpoint';
import { type AwsFoundationTeardownPlan, prepareAwsFoundationTeardown } from './terraform-foundation-teardown';
import { type AwsPendingTeardownPlan, prepareAwsPendingTeardown } from './terraform-pending-teardown';
import { type AwsPreflightTeardownPlan, prepareAwsPreflightTeardown } from './terraform-preflight-teardown';
import { type AwsTerraformTeardownPlan, compileAwsTerraformTeardown } from './terraform-teardown';
import { siteBindings } from './topology';
import type { AwsCePlan } from './types';

type Json = Record<string, unknown>;
const object = (value: unknown): Json => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Malformed teardown source record');
  return value as Json;
};
const safeName = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value);
async function optional(storage: CeDeploymentStore, name: string): Promise<unknown> {
  try {
    return await storage.read(name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
/** Assemble a registered deployment's manifest from verified live identity and restricted artifact projections.
 * No health booleans or caller-built object lists are accepted; bootstrap contents never leave storage reads.
 */
export async function collectAwsTeardownMaterial(
  input: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  storage: CeDeploymentStore,
  signal?: AbortSignal,
) {
  const base = structuredClone(input);
  verifyAwsCePlan(base);
  signal?.throwIfAborted();
  const selected = siteBindings(base),
    bindings = selected.map((row) => row.binding),
    owner = bindings[0].owner;
  if (runtime.engine !== base.engine || canonicalSha256(storage.owner) !== canonicalSha256(owner))
    throw new Error('Teardown preparation requires the owning deployment engine');
  await storage.verify();
  const patterns = selected.flatMap(({ site, binding }) =>
    site.nodeIndexes.flatMap((globalIndex, localIndex) => [
      {
        prefix: `${base.deploymentName.slice(0, 40)}-${globalIndex}-`,
        siteName: binding.siteName,
        node: binding.nodes[localIndex],
      },
      {
        prefix: `${binding.siteName.slice(0, 36)}-${localIndex + 1}-r-`,
        siteName: binding.siteName,
        node: binding.nodes[localIndex],
      },
    ]),
  );
  const tokenMatches = (file: string) =>
    patterns.filter((row) => file.startsWith(row.prefix) && /^[a-f0-9]{12}\.json$/.test(file.slice(row.prefix.length)));
  const ingressFile = (file: string) => /^ingress-plan-[a-f0-9]{24}\.json$/.test(file);
  const files = async () => {
    await storage.verify();
    const entries = await readdir(storage.directory, { withFileTypes: true });
    return entries
      .filter((entry) => ingressFile(entry.name) || tokenMatches(entry.name).length)
      .map((entry) => {
        if (!entry.isFile()) throw new Error('Teardown artifact is not a private regular file');
        return entry.name;
      })
      .sort();
  };
  const before = await files(),
    namespaces = new Set<string>(['default']);
  // Namespaces are read selectors only; every live listener later requires the integrity-checked projection.
  for (const file of before.filter(ingressFile)) {
    const value = object(await storage.read(file));
    const namespace = object(object(value.request).metadata).namespace;
    if (!safeName(namespace)) throw new Error('Stored listener namespace is invalid');
    namespaces.add(namespace);
    const originNamespace = object(object(object(value.material).intent).originPool).namespace;
    if (!safeName(originNamespace)) throw new Error('Stored origin namespace is invalid');
    namespaces.add(originNamespace);
  }
  const observe = async () => {
    let receipt = await runtime.teardownInventory(bindings, [...namespaces].sort(), contract, signal);
    if (
      receipt.status !== 'observed' &&
      base.engine === 'native' &&
      bindings.length === 1 &&
      bindings[0].nodes.length === 1
    ) {
      const pending = await runtime.preRegistrationInventory(bindings, [...namespaces].sort(), contract, signal);
      if (
        pending.status === 'observed' &&
        pending.sites.length === bindings.length &&
        pending.sites.every(
          (site) =>
            typeof site.siteUid === 'string' &&
            !!site.siteUid.trim() &&
            typeof site.physicalSiteUid === 'string' &&
            !!site.physicalSiteUid.trim(),
        ) &&
        pending.resources.every((resource) => resource.kind === 'tokens')
      ) {
        receipt = {
          ...pending,
          status: 'observed',
          sites: pending.sites.map((site) => ({
            siteName: site.siteName,
            siteUid: site.siteUid as string,
            physicalSiteUid: site.physicalSiteUid as string,
          })),
        };
      }
    }
    const observedAt = Date.parse(receipt.observedAt);
    if (
      receipt.status !== 'observed' ||
      canonicalSha256(receipt.owner) !== canonicalSha256(owner) ||
      receipt.siteContractFingerprint !== runtime.contract.fingerprint ||
      receipt.ingressContractFingerprint !== contract.fingerprint ||
      !Number.isFinite(observedAt) ||
      observedAt > Date.now() ||
      Date.now() - observedAt > 60000
    )
      throw new Error('Fresh platform teardown inventory is unavailable');
    return receipt;
  };
  const inventory = await observe(),
    ingress = runtime.ingress(contract, storage),
    originOperations = runtime.originTeardown(contract);
  const listeners = [];
  const listenerIds = new Set<string>();
  const listenerLocators = new Set<string>();
  for (const live of inventory.resources.filter((row) => row.kind === 'http_loadbalancers')) {
    if (!live.ingressPlanId) throw new Error('Live listener has no plan identity');
    const reference = await ingress.teardownReference(live.ingressPlanId);
    if (
      reference.phase !== 'created' ||
      reference.name !== live.name ||
      reference.namespace !== live.namespace ||
      reference.uid !== live.uid
    )
      throw new Error('Listener checkpoint differs from live resource');
    if (
      !inventory.resources.some(
        (row) =>
          row.kind === 'origin_pools' &&
          row.name === reference.originPool.name &&
          row.namespace === reference.originPool.namespace &&
          row.uid === reference.originPool.uid,
      )
    )
      throw new Error('Listener origin UID differs from live inventory');
    listeners.push({ id: reference.id, name: reference.name, namespace: reference.namespace });
    listenerIds.add(reference.id);
    listenerLocators.add(`${reference.namespace}/${reference.name}`);
  }
  for (const file of before.filter(ingressFile)) {
    const id = file.slice('ingress-plan-'.length, -'.json'.length);
    if (listenerIds.has(id)) continue;
    const reference = await ingress.teardownReference(id);
    const locator = `${reference.namespace}/${reference.name}`;
    if (reference.phase !== 'deleted')
      throw new Error('Checkpointed listener is unexpectedly absent from live inventory');
    if (listenerLocators.has(locator)) continue;
    listeners.push({ id: reference.id, name: reference.name, namespace: reference.namespace });
    listenerIds.add(reference.id);
    listenerLocators.add(locator);
  }
  const origins = [];
  for (const live of inventory.resources.filter((row) => row.kind === 'origin_pools'))
    origins.push(
      await originOperations.observe(owner, { name: live.name, namespace: live.namespace, uid: live.uid }, signal),
    );
  const routing = inventory.resources.filter(
    (row) => row.kind === 'bgps' || row.kind === 'bgp_routing_policys' || row.kind === 'external_connectors',
  );
  if (base.routing.profile === 'tgw-connect') {
    const saved = await optional(storage, `${base.engine}-routing-checkpoint.json`);
    if (saved === undefined) {
      if (routing.length) throw new Error('Live routing exists without an owning checkpoint');
    } else {
      const checkpoint = object(saved);
      let values: Record<string, unknown>;
      if (base.engine === 'terraform') {
        if (
          checkpoint.schemaVersion !== 2 ||
          checkpoint.engine !== 'terraform' ||
          checkpoint.planId !== base.planId ||
          checkpoint.planSha256 !== base.planSha256
        )
          throw new Error('Routing checkpoint source differs');
        values = object(checkpoint.resolvedValues);
      } else {
        const native = checkpoint as unknown as AwsNativeRoutingCheckpoint;
        const version = Number(checkpoint.schemaVersion);
        const legacy = version === 1;
        const checkpointedRouting = legacy ? routing.filter((row) => row.kind !== 'bgp_routing_policys') : routing;
        if (
          ![1, 2].includes(version) ||
          native.engine !== 'native' ||
          native.planId !== base.planId ||
          native.planSha256 !== base.planSha256 ||
          native.ownerSha256 !== canonicalSha256(owner) ||
          !Array.isArray(native.resources) ||
          native.resources.length !== checkpointedRouting.length
        )
          throw new Error('Routing checkpoint source differs');
        values = Object.fromEntries(native.resources.map((row) => [`__XC_ROUTING_${row.name}__`, row.uid]));
        if (legacy) {
          const policies = routing.filter((row) => row.kind === 'bgp_routing_policys');
          const expected = siteBindings(base).map(({ site }) => `${site.name.slice(0, 43)}-tgw-export-policy`);
          if (
            policies.length !== expected.length ||
            policies.some((row) => !expected.includes(row.name)) ||
            new Set(policies.map((row) => row.name)).size !== expected.length
          )
            throw new Error('Legacy routing policy inventory differs');
          for (const row of policies) values[`__XC_ROUTING_${row.name}__`] = row.uid;
        }
      }
      if (routing.some((row) => values[`__XC_ROUTING_${row.name}__`] !== row.uid))
        throw new Error('Routing checkpoint UID differs from live inventory');
    }
  }
  const tokenRows = new Map<string, { siteName: string; node: string; name: string }>();
  for (const file of before) {
    const matches = tokenMatches(file);
    if (!matches.length) continue;
    if (matches.length !== 1) throw new Error('Ambiguous historical enrollment filename');
    // The file also contains jwt. Explicitly project only these three nonsecret identity fields.
    const record = object(await storage.read(file));
    const { tokenName, siteName, node } = record;
    if (
      !safeName(tokenName) ||
      file !== `${tokenName}.json` ||
      siteName !== matches[0].siteName ||
      node !== matches[0].node
    )
      throw new Error('Historical enrollment identity differs');
    tokenRows.set(tokenName, { siteName: matches[0].siteName, node: matches[0].node, name: tokenName });
  }
  for (const live of inventory.resources.filter((row) => row.kind === 'tokens')) {
    if (!live.node || !live.siteName) throw new Error('Live token correlation missing');
    const existing = tokenRows.get(live.name);
    if (existing && (existing.node !== live.node || existing.siteName !== live.siteName))
      throw new Error('Live and historical token identities conflict');
    tokenRows.set(live.name, { siteName: live.siteName, node: live.node, name: live.name });
  }
  const drain = {
    schemaVersion: 1 as const,
    owner,
    sourcePlanSha256: base.planSha256,
    siteContractFingerprint: runtime.contract.fingerprint,
    ingressContractFingerprint: contract.fingerprint,
    listeners,
    origins,
    sites: bindings.map((binding) => {
      const site = inventory.sites.find((row) => row.siteName === binding.siteName);
      if (!site) throw new Error('Live site identity missing');
      return {
        binding,
        siteUid: site.siteUid,
        routing: routing
          .filter((row) => row.siteName === binding.siteName)
          .map((row) => ({
            kind:
              row.kind === 'bgps'
                ? ('bgp' as const)
                : row.kind === 'bgp_routing_policys'
                  ? ('bgp_routing_policy' as const)
                  : ('external_connector' as const),
            name: row.name,
            uid: row.uid,
          })),
      };
    }),
  };
  const retirement = inventory.sites.map((site) => ({
    ...site,
    tokens: [...tokenRows.values()]
      .filter((row) => row.siteName === site.siteName)
      .map(({ node, name }) => ({ node, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
  const after = await observe();
  const identities = (value: typeof inventory) => ({
    sites: [...value.sites].sort((a, b) => a.siteName.localeCompare(b.siteName)),
    resources: [...value.resources].sort((a, b) =>
      `${a.namespace}/${a.kind}/${a.name}`.localeCompare(`${b.namespace}/${b.kind}/${b.name}`),
    ),
  });
  if (
    canonicalSha256(identities(inventory)) !== canonicalSha256(identities(after)) ||
    canonicalSha256(before) !== canonicalSha256(await files())
  )
    throw new Error('Teardown source changed during preparation');
  signal?.throwIfAborted();
  await storage.verify();
  return { drain, retirement };
}

/** Retirement fixes the selected contract before mutation. Preparation resumes that
 * exact plan even after admission, registrations or cloud resources have disappeared.
 * Fresh execution prerequisites are still verified by the owning teardown coordinator.
 */
async function retiringPlan(
  base: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  storage: CeDeploymentStore,
  signal?: AbortSignal,
): Promise<
  AwsTerraformTeardownPlan | AwsFoundationTeardownPlan | AwsPendingTeardownPlan | AwsPreflightTeardownPlan | undefined
> {
  await storage.verify();
  const raw = await optional(storage, 'aws-terraform-lifecycle-retirement.json');
  if (raw === undefined) return;
  verifyAwsCePlan(base);
  const marker = object(raw),
    owner = siteBindings(base)[0].binding.owner;
  const prefixes: Record<string, string> = {
    'aws-ce-terraform-teardown': 'aws-ce-teardown-',
    'aws-ce-terraform-foundation-teardown': 'aws-ce-foundation-teardown-',
    'aws-ce-terraform-pending-teardown': 'aws-ce-pending-teardown-',
    'aws-ce-terraform-preflight-teardown': 'aws-ce-preflight-teardown-',
  };
  if (
    typeof marker.kind !== 'string' ||
    !Object.hasOwn(prefixes, marker.kind) ||
    typeof marker.teardownPlanSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(marker.teardownPlanSha256) ||
    runtime.engine !== 'terraform' ||
    canonicalSha256(storage.owner) !== canonicalSha256(owner) ||
    canonicalSha256(marker) !==
      canonicalSha256({
        schemaVersion: 1,
        engine: 'terraform',
        status: 'retiring',
        owner,
        sourcePlanSha256: base.planSha256,
        teardownPlanSha256: marker.teardownPlanSha256,
        kind: marker.kind,
      })
  )
    throw new Error('Existing Terraform retirement binding differs');
  const id = prefixes[marker.kind] + marker.teardownPlanSha256.slice(0, 24);
  const stored = object(await storage.read(`${id}.json`));
  const { planId, planSha256, ...draft } = stored;
  const drain = object(stored.drain);
  if (
    planId !== id ||
    planSha256 !== marker.teardownPlanSha256 ||
    canonicalSha256(draft) !== planSha256 ||
    stored.schemaVersion !== 1 ||
    stored.engine !== 'terraform' ||
    stored.kind !== marker.kind ||
    stored.sourcePlanSha256 !== base.planSha256 ||
    drain.sourcePlanSha256 !== base.planSha256 ||
    canonicalSha256(drain.owner) !== canonicalSha256(owner) ||
    drain.siteContractFingerprint !== runtime.contract.fingerprint ||
    drain.ingressContractFingerprint !== contract.fingerprint ||
    canonicalSha256(await storage.read('aws-terraform-lifecycle-retirement.json')) !== canonicalSha256(marker)
  )
    throw new Error('Original immutable Terraform retirement plan differs');
  signal?.throwIfAborted();
  return stored as unknown as
    | AwsTerraformTeardownPlan
    | AwsFoundationTeardownPlan
    | AwsPendingTeardownPlan
    | AwsPreflightTeardownPlan;
}

export async function prepareAwsTerraformTeardown(
  input: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  storage: CeDeploymentStore,
  signal?: AbortSignal,
  initialInstanceReader?: (signal?: AbortSignal) => Promise<Record<string, string>>,
  preflightApi?: AwsExecApi,
) {
  if (input.engine !== 'terraform') throw new Error('Terraform teardown preparation requires Terraform ownership');
  const existing = await retiringPlan(input, runtime, contract, storage, signal);
  if (existing && existing.kind !== 'aws-ce-terraform-preflight-teardown') return existing;
  const workflow = await optional(storage, 'terraform-workflow.json');
  if (
    existing?.kind === 'aws-ce-terraform-preflight-teardown' ||
    (workflow === undefined &&
      (await readdir(storage.directory)).some((name) => name.startsWith('observation-rejection-')))
  ) {
    if (!preflightApi) throw new Error('Preflight teardown requires authenticated current cloud inventory');
    return prepareAwsPreflightTeardown(input, runtime, contract, storage, preflightApi, signal);
  }
  const admission = await optional(storage, 'terraform-admission.json');
  const f5State = admission === undefined ? await optional(storage, 'terraform-f5-resources.json') : undefined;
  if (
    workflow !== undefined &&
    admission === undefined &&
    f5State !== undefined &&
    ['network-pending', 'registration-pending'].includes(String(object(workflow).stage))
  )
    return prepareAwsPendingTeardown(input, runtime, contract, storage, signal, initialInstanceReader);
  if (
    workflow !== undefined &&
    admission === undefined &&
    ['network-pending', 'registration-pending'].includes(String(object(workflow).stage))
  )
    return prepareAwsFoundationTeardown(input, runtime, contract, storage, signal);
  const registered = async () => {
    const { drain, retirement } = await collectAwsTeardownMaterial(input, runtime, contract, storage, signal);
    const plan = compileAwsTerraformTeardown(input, drain, retirement);
    await storage.write(`${plan.planId}.json`, plan);
    return plan;
  };
  if (
    workflow !== undefined &&
    admission !== undefined &&
    ['network-pending', 'registration-pending'].includes(String(object(workflow).stage)) &&
    Array.isArray(object(admission).admittedSites)
  ) {
    if ((object(admission).admittedSites as unknown[]).length === 0)
      return prepareAwsPendingTeardown(input, runtime, contract, storage, signal, initialInstanceReader);
    if (
      initialInstanceReader ||
      !(await readdir(storage.directory)).some((file) => file.startsWith('terraform-registration-'))
    ) {
      // Launch does not establish registration, and registration can also occur
      // without an approval journal. Qualify the existing registered contract first.
      try {
        return await registered();
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'Fresh platform teardown inventory is unavailable')
          throw error;
        // An unavailable registered inventory grants no deletion authority. The
        // separate pending contract must prove every current pre-registration identity.
        return prepareAwsPendingTeardown(input, runtime, contract, storage, signal, initialInstanceReader);
      }
    }
  }
  return registered();
}
