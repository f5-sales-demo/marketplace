import { createHash } from 'node:crypto';
import type { AwsHaOperation } from './aws-ha-contract';
import { type ExpectedBgpSession, parseBgpSessions } from './bgp-evidence';
import { parseBgpRoutePaths, parseBgpRoutes } from './bgp-route-evidence';
import { type ExpectedBgpServiceTable, parseBgpServiceMembership } from './bgp-service-membership';
import { bindAwsCloudInit } from './bootstrap';
import { parseComponentCatalog } from './component-catalog';
import {
  type ExpectedCeComponentStatus,
  parseComponentStatus,
  validateExpectedComponentStatus,
} from './component-status';
import type { CeDeploymentStore } from './deployment-store';
import {
  type ExpectedCeForwardingRoutes,
  parseForwardingRoutes,
  validateExpectedForwardingRoutes,
} from './forwarding-route';
import type { VerifiedIngressContract } from './ingress-contract';
import { CeIngressLifecycle } from './ingress-lifecycle';
import { ceInitialAdminSettings } from './initial-admin';
import {
  type InitialRegistrationRetirement,
  initialRegistrationLocators,
  parseInitialRegistrationRetirement,
  validateInitialRegistrationRetirement,
} from './initial-registration-retirement';
import { defaultSoftwareSettings, type InitialSiteVersions, initialSoftwareSettings } from './initial-versions';
import {
  type CeInterfaceObservation,
  correlateCeInterfaces,
  type ExpectedCeInterface,
  verifyCeInterfaceGet,
} from './interface-evidence';
import {
  type ExpectedCeNodeHealth,
  type ExpectedCeNodeHealthIdentity,
  parseNodeHealthJson,
  validateExpectedNodeHealth,
  validateExpectedNodeHealthIdentity,
} from './node-health';
import { readCeObservation } from './observation-deadline';
import { CeOriginTeardown } from './origin-teardown';
import { type CePlatformDrainPlan, drainCePlatform } from './platform-drain';
import { correlateRegistrationDevices, verifyRegisteredInterfaceConfiguration } from './registration-devices';
import { parseRegistrationObservation, registrationInstanceBindings } from './registration-observation';
import type { RoutingKind, VerifiedRoutingContract } from './routing-contract';
import { writableSiteMetadata } from './site-labels';
import {
  collectCePendingAdmissionInventory,
  collectCePreRegistrationInventory,
  collectCeTeardownInventory,
  collectCeUnregisteredAbsence,
} from './teardown-inventory';
import type { VerifiedUpgradeContract } from './upgrade-contract';
import {
  parseSiteUpgradeState,
  parseSoftwareTargets,
  parseUpgradePrechecks,
  parseUpgradeProgress,
} from './upgrade-evidence';
import type { VerifiedCeContract } from './verified-contract';
import type { CeUpgradeObservationStage } from './version-observation-diagnostic';
import type { AwsGreBinding, AzureRelayPeer, AzureRelaySloBinding, AzureSloBinding } from './wire-routing';
import type { WireSiteIntent } from './wire-site';
import type { SiteUpgradeIntent } from './wire-upgrade';

type Json = Record<string, unknown>;
type Fetcher = (input: string | URL, init?: RequestInit) => Promise<Response>;
export interface CeOwner {
  deploymentId: string;
  engine: 'native' | 'terraform';
  provider: 'aws' | 'azure';
  account: string;
  region: string;
}
export interface SiteBinding {
  owner: CeOwner;
  siteName: string;
  nodes: string[];
  initialVersions?: InitialSiteVersions;
}
export type CeResourceMutation = (
  owner: CeOwner,
  path: string,
  init: RequestInit,
  signal?: AbortSignal,
) => Promise<Json>;
const CE_API_ERROR_BRAND = Symbol.for('xcsh.ce.api-error.v1');
export class CeApiError extends Error {
  readonly [CE_API_ERROR_BRAND] = true;
  static [Symbol.hasInstance](value: unknown): value is CeApiError {
    if (!(value instanceof Error)) return false;
    const candidate = value as Error & { [CE_API_ERROR_BRAND]?: unknown; category?: unknown; status?: unknown };
    return (
      candidate[CE_API_ERROR_BRAND] === true &&
      [
        'authorization',
        'expired',
        'throttled',
        'not-found',
        'conflict',
        'invalid-request',
        'transient',
        'malformed',
        'cancelled',
        'deadline',
      ].includes(String(candidate.category)) &&
      (candidate.status === undefined ||
        (Number.isInteger(candidate.status) && Number(candidate.status) >= 100 && Number(candidate.status) <= 599))
    );
  }
  constructor(
    readonly category:
      | 'authorization'
      | 'expired'
      | 'throttled'
      | 'not-found'
      | 'conflict'
      | 'invalid-request'
      | 'transient'
      | 'malformed'
      | 'cancelled'
      | 'deadline',
    readonly status?: number,
  ) {
    super(`F5 CE API ${category}${status ? ` (HTTP ${status})` : ''}`);
  }
}
function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CeApiError('malformed');
  return value as Json;
}
const safeName = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function subset(actual: unknown, desired: unknown): boolean {
  if (Array.isArray(desired))
    return (
      Array.isArray(actual) &&
      actual.length === desired.length &&
      desired.every((value, index) => subset(actual[index], value))
    );
  if (desired && typeof desired === 'object')
    return Boolean(
      actual &&
        typeof actual === 'object' &&
        !Array.isArray(actual) &&
        Object.entries(desired).every(([key, value]) => subset((actual as Json)[key], value)),
    );
  return actual === desired;
}

/** Shared F5 operations. A cloud adapter supplies explicit scope and durable checkpoints. */
export class CeRuntime {
  readonly #base: URL;
  readonly #credential: string;
  #mutationOwner?: CeOwner;
  constructor(
    readonly contract: VerifiedCeContract,
    readonly engine: 'native' | 'terraform',
    apiUrl: string,
    credential: string,
    readonly fetcher: Fetcher = fetch,
    readonly resourceMutation?: CeResourceMutation,
    readonly recordBinding?: (binding: SiteBinding, siteUid: string, expected?: ExpectedCeInterface[]) => Promise<void>,
    readonly reserveRegistrationApproval?: (binding: SiteBinding, identity: Json) => Promise<boolean>,
    readonly retireRegistrationApprovals?: (
      binding: SiteBinding,
      verifyAbsent: (registration: string) => Promise<void>,
      signal?: AbortSignal,
    ) => Promise<void>,
  ) {
    this.#base = new URL(apiUrl);
    if (
      this.#base.protocol !== 'https:' ||
      this.#base.username ||
      this.#base.password ||
      this.#base.search ||
      this.#base.hash ||
      !credential
    )
      throw new Error('Explicit HTTPS tenant and credential required');
    this.#credential = credential;
  }
  async #request(
    path: string,
    init: RequestInit = {},
    signal?: AbortSignal,
    parser?: (text: string) => Json,
  ): Promise<Json> {
    const url = new URL(path, this.#base);
    if (!path.startsWith('/api/') || url.origin !== this.#base.origin)
      throw new Error('F5 request escaped tenant scope');
    if (
      this.engine === 'terraform' &&
      (this.#mutationOwner?.provider ?? 'aws') === 'aws' &&
      ['POST', 'PUT', 'DELETE'].includes(init.method ?? 'GET') &&
      path.startsWith('/api/config/')
    ) {
      if (!this.resourceMutation || !this.#mutationOwner)
        throw new Error('Terraform F5 resource-state execution is unavailable; native REST mutation is prohibited');
      return this.resourceMutation(this.#mutationOwner, path, init, signal);
    }
    const deadline = AbortSignal.timeout(60_000);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      const response = await this.fetcher(url, {
        ...init,
        redirect: 'error',
        signal: combined,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `APIToken ${this.#credential}`,
        },
      });
      if (!response.ok) {
        const status = response.status;
        throw new CeApiError(
          status === 401
            ? 'expired'
            : status === 403
              ? 'authorization'
              : status === 404
                ? 'not-found'
                : status === 409
                  ? 'conflict'
                  : status === 429
                    ? 'throttled'
                    : status >= 500
                      ? 'transient'
                      : 'invalid-request',
          status,
        );
      }
      if (!response.body) return {};
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 16 * 1024 * 1024) {
            await reader.cancel();
            throw new CeApiError('malformed');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return {};
      try {
        return parser ? parser(text) : object(JSON.parse(text));
      } catch {
        throw new CeApiError('malformed');
      }
    } catch (error) {
      if (signal?.aborted) throw new CeApiError('cancelled');
      if (deadline.aborted) throw new CeApiError('deadline');
      if (error instanceof CeApiError) throw error;
      throw new CeApiError('transient');
    }
  }
  #binding(binding: SiteBinding, mutation = false): void {
    if (
      !safeName.test(binding.siteName) ||
      !safeName.test(binding.owner.deploymentId) ||
      !['aws', 'azure'].includes(binding.owner.provider) ||
      !['native', 'terraform'].includes(binding.owner.engine) ||
      !binding.owner.account ||
      !binding.owner.region ||
      !Array.isArray(binding.nodes) ||
      !binding.nodes.length ||
      binding.nodes.some((node) => !safeName.test(node)) ||
      new Set(binding.nodes).size !== binding.nodes.length
    )
      throw new Error('Invalid CE deployment binding');
    if (mutation && binding.owner.engine !== this.engine)
      throw new Error('Only the owning execution engine may mutate the site');
    if (mutation) this.#mutationOwner = structuredClone(binding.owner);
  }
  #labels(binding: SiteBinding): Json {
    return {
      'xcsh-ce-deployment': binding.owner.deploymentId,
      'xcsh-ce-engine': binding.owner.engine,
      'xcsh-ce-provider': binding.owner.provider,
      'xcsh-ce-account': binding.owner.account,
      'xcsh-ce-region': binding.owner.region,
    };
  }
  #owned(site: Json, binding: SiteBinding): void {
    const metadata = object(site.metadata);
    if (
      metadata.name !== binding.siteName ||
      metadata.namespace !== 'system' ||
      !subset(metadata.labels, this.#labels(binding))
    )
      throw new Error('Live site ownership or scope does not match deployment');
  }
  #sitePath(binding: SiteBinding): string {
    return `/api/config/namespaces/system/securemesh_site_v2s/${binding.siteName}`;
  }
  async observeSite(binding: SiteBinding, signal?: AbortSignal): Promise<Json> {
    this.#binding(binding);
    return this.#request(this.#sitePath(binding), {}, signal);
  }
  async observeOwnedSite(binding: SiteBinding, signal?: AbortSignal): Promise<Json> {
    const site = await this.observeSite(binding, signal);
    this.#owned(site, binding);
    return site;
  }
  /** Read-only, freshly collected version evidence; this does not authorize an upgrade. */
  /** Owned installed-version snapshot for power recovery. Collection does not qualify publisher freshness. */
  async observePowerVersions(binding: SiteBinding, signal?: AbortSignal) {
    binding = structuredClone(binding);
    this.#binding(binding);
    const source = `/api/config/namespaces/system/sites/${binding.siteName}`;
    const base = {
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      nodes: [...binding.nodes],
      contractFingerprint: this.contract.fingerprint,
      source,
      collectedAt: new Date().toISOString(),
      freshness: 'unqualified' as const,
      canSatisfyInterfaceMutationGate: false as const,
    };
    try {
      const logical = await this.observeOwnedSite(binding, signal),
        siteUid = object(logical.system_metadata).uid;
      if (typeof siteUid !== 'string' || !siteUid.trim()) throw new CeApiError('malformed');
      const read = async () => {
        const physical = await this.#request(source, {}, signal);
        this.#owned(physical, binding);
        return parseSiteUpgradeState(physical, binding);
      };
      const state = await read(),
        finalLogical = await this.observeOwnedSite(binding, signal),
        finalState = await read();
      if (object(finalLogical.system_metadata).uid !== siteUid || JSON.stringify(state) !== JSON.stringify(finalState))
        throw new CeApiError('conflict');
      return {
        ...base,
        ...state,
        siteUid,
        status: 'observed' as const,
        collectedAt: new Date().toISOString(),
        stable:
          state.online &&
          [state.software, state.os].every(
            (version) => version.phase === 'UPGRADE_COMPLETED' && ['Completed', 'success'].includes(version.result),
          ),
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        stable: false,
        collectedAt: new Date().toISOString(),
        reason: error instanceof CeApiError ? error.category : 'ownership-or-response-invalid',
      };
    }
  }

  async observeUpgrade(
    binding: SiteBinding,
    contract: VerifiedUpgradeContract,
    targetSoftware?: string,
    signal?: AbortSignal,
  ) {
    binding = structuredClone(binding);
    this.#binding(binding);
    if (targetSoftware !== undefined)
      contract.build({ siteName: binding.siteName, kind: 'software', version: targetSoftware });
    const source = `/api/config/namespaces/system/sites/${binding.siteName}`;
    const base = {
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      nodes: [...binding.nodes],
      contractFingerprint: contract.fingerprint,
      siteContractFingerprint: this.contract.fingerprint,
      source,
      startedAt: new Date().toISOString(),
      targetSoftware,
    };
    let failedStage: CeUpgradeObservationStage = 'logical-site';
    try {
      const logical = await this.observeOwnedSite(binding, signal);
      const siteUid = object(logical.system_metadata).uid;
      if (typeof siteUid !== 'string' || !siteUid.trim()) throw new CeApiError('malformed');
      failedStage = 'physical-site';
      const physical = await this.#request(source, {}, signal);
      this.#owned(physical, binding);
      failedStage = 'site-versions';
      const state = parseSiteUpgradeState(physical, binding);
      // OS eligibility must use the installed software, including a preceding software upgrade.
      const selectedSoftware = targetSoftware ?? state.software.installed;
      failedStage = 'upgrade-paths';
      const paths = contract.observationPaths(
        binding.siteName,
        { software: state.software.installed, os: state.os.installed },
        selectedSoftware,
      );
      failedStage = 'targets';
      const targets = parseSoftwareTargets(await this.#request(paths.targets, {}, signal));
      failedStage = 'prechecks';
      const prechecks = parseUpgradePrechecks(await this.#request(paths.precheck, {}, signal));
      failedStage = 'progress';
      const progress = parseUpgradeProgress(await this.#request(paths.progress, {}, signal), binding.siteName);
      // Re-read identity and state: a replacement or upgrade during collection invalidates the snapshot.
      failedStage = 'logical-site-recheck';
      const finalLogical = await this.observeOwnedSite(binding, signal);
      failedStage = 'physical-site-recheck';
      const finalPhysical = await this.#request(source, {}, signal);
      this.#owned(finalPhysical, binding);
      failedStage = 'stability-recheck';
      if (
        object(finalLogical.system_metadata).uid !== siteUid ||
        JSON.stringify(parseSiteUpgradeState(finalPhysical, binding)) !== JSON.stringify(state)
      )
        throw new CeApiError('conflict');
      return {
        ...base,
        targetSoftware: selectedSoftware,
        status: 'observed' as const,
        observedAt: new Date().toISOString(),
        sources: paths,
        siteUid,
        ...state,
        targets,
        prechecks,
        progress,
        targetSoftwareListed: targets.includes(selectedSoftware),
        nodeHealth: 'unknown' as const,
        routing: 'unknown' as const,
        traffic: 'unknown' as const,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        failedStage,
        observedAt: new Date().toISOString(),
        reason: error instanceof CeApiError ? error.category : 'ownership-or-response-invalid',
      };
    }
  }

  /** Submit one verified upgrade after rechecking the exact logical site identity. */
  async submitUpgrade(
    binding: SiteBinding,
    contract: VerifiedUpgradeContract,
    target: Pick<SiteUpgradeIntent, 'kind' | 'version'>,
    expectedSiteUid: string,
    onMutationBoundary: () => Promise<void>,
    signal?: AbortSignal,
  ) {
    binding = structuredClone(binding);
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (typeof expectedSiteUid !== 'string' || !expectedSiteUid.trim())
      throw new Error('Exact logical site identity is required for upgrade');
    const request = contract.build({ siteName: binding.siteName, ...structuredClone(target) });
    const site = await this.observeOwnedSite(binding, signal);
    if (object(site.system_metadata).uid !== expectedSiteUid)
      throw new Error('Upgrade site identity changed before mutation');
    await onMutationBoundary();
    await this.#request(request.path, { method: request.method, body: JSON.stringify(request.body) }, signal);
    return {
      status: 'submitted' as const,
      siteName: binding.siteName,
      siteUid: expectedSiteUid,
      target: structuredClone(target),
      contractFingerprint: contract.fingerprint,
      source: request.path,
      submittedAt: new Date().toISOString(),
    };
  }
  teardownInventory(
    bindings: SiteBinding[],
    namespaces: string[],
    contract: VerifiedIngressContract,
    signal?: AbortSignal,
  ) {
    for (const binding of bindings) this.#binding(binding);
    return collectCeTeardownInventory(
      { request: (path, init, signal) => this.#request(path, init, signal) },
      bindings,
      namespaces,
      { site: this.contract.fingerprint, ingress: contract.fingerprint },
      signal,
    );
  }
  unregisteredAbsence(
    bindings: SiteBinding[],
    namespaces: string[],
    contract: VerifiedIngressContract,
    signal?: AbortSignal,
  ) {
    for (const binding of bindings) this.#binding(binding);
    return collectCeUnregisteredAbsence(
      { request: (path, init, signal) => this.#request(path, init, signal) },
      bindings,
      namespaces,
      { site: this.contract.fingerprint, ingress: contract.fingerprint },
      signal,
    );
  }
  pendingAdmissionInventory(
    bindings: SiteBinding[],
    namespaces: string[],
    contract: VerifiedIngressContract,
    signal?: AbortSignal,
  ) {
    for (const binding of bindings) this.#binding(binding);
    return collectCePendingAdmissionInventory(
      { request: (path, init, signal) => this.#request(path, init, signal) },
      bindings,
      namespaces,
      { site: this.contract.fingerprint, ingress: contract.fingerprint },
      signal,
    );
  }
  preRegistrationInventory(
    bindings: SiteBinding[],
    namespaces: string[],
    contract: VerifiedIngressContract,
    signal?: AbortSignal,
    initialInstances?: Record<string, string>,
  ) {
    for (const binding of bindings) this.#binding(binding);
    return collectCePreRegistrationInventory(
      { request: (path, init, signal) => this.#request(path, init, signal) },
      bindings,
      namespaces,
      { site: this.contract.fingerprint, ingress: contract.fingerprint },
      signal,
      initialInstances,
    );
  }
  drainPlatform(
    plan: CePlatformDrainPlan,
    contract: VerifiedIngressContract,
    storage: CeDeploymentStore,
    signal?: AbortSignal,
  ) {
    const ingress = this.ingress(contract, storage),
      origins = this.originTeardown(contract);
    return drainCePlatform(
      plan,
      storage,
      {
        engine: this.engine,
        siteContractFingerprint: this.contract.fingerprint,
        ingressContractFingerprint: contract.fingerprint,
        observeOwnedSite: (binding, signal) => this.observeOwnedSite(binding, signal),
        deleteListener: async (listener, signal) => {
          const saved = (await storage.read(`ingress-plan-${listener.id}.json`)) as {
            request?: { metadata?: { name?: string; namespace?: string } };
          };
          if (
            saved?.request?.metadata?.name !== listener.name ||
            saved.request.metadata.namespace !== listener.namespace
          )
            throw new Error('Drain listener differs from persisted ingress plan');
          await ingress.delete(listener.id, signal);
        },
        deleteOrigin: (snapshot, listeners, signal) => origins.delete(snapshot, listeners, signal),
        deleteRouting: (binding, resource, signal) => this.deleteRouting(binding, resource, signal),
      },
      signal,
    );
  }
  originTeardown(contract: VerifiedIngressContract): CeOriginTeardown {
    return new CeOriginTeardown(
      { engine: this.engine, request: (path, init, signal) => this.#request(path, init, signal) },
      contract.fingerprint,
    );
  }
  ingress(contract: VerifiedIngressContract, storage: CeDeploymentStore): CeIngressLifecycle {
    if (storage.owner.engine !== this.engine) throw new Error('Ingress storage belongs to another engine');
    this.#mutationOwner = structuredClone(storage.owner);
    return new CeIngressLifecycle(
      {
        engine: this.engine,
        siteFingerprint: this.contract.fingerprint,
        observeOwnedSite: (binding, signal) => this.observeOwnedSite(binding, signal),
        observeAwsInterfaces: (binding, expected, signal) => this.observeAwsInterfaces(binding, expected, signal),
        observeAzureInterfaces: (binding, expected, signal) => this.observeAzureInterfaces(binding, expected, signal),
        request: (path, init, signal) => this.#request(path, init, signal),
      },
      contract,
      storage,
    );
  }
  /** Schema-projected writable configuration, excluding runtime status and resource versions. */
  ownedSiteConfiguration(binding: SiteBinding, site: Json): Json {
    this.#binding(binding);
    this.#owned(site, binding);
    const request = this.contract.siteCreateRequest(site);
    // XC provider 15.12.1 exposes these API readback flags as computed-only.
    // Preserve them for the native API; Terraform creation cannot set them.
    if (binding.owner.engine === 'terraform') {
      const provider = object(object(request.spec)[binding.owner.provider]);
      const nodes = object(provider.not_managed).node_list;
      if (Array.isArray(nodes))
        for (const node of nodes) {
          const interfaces = object(node).interface_list;
          if (Array.isArray(interfaces))
            for (const iface of interfaces)
              for (const key of ['is_primary', 'is_management']) delete object(iface)[key];
        }
    }
    return { ...request, metadata: writableSiteMetadata(object(request.metadata)) };
  }
  async ensureSite(
    binding: SiteBinding,
    intent: WireSiteIntent,
    checkpoint: (site: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'creation');
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      intent.provider !== binding.owner.provider ||
      !subset(
        intent.nodes.map((node) => node.hostname),
        binding.nodes,
      )
    )
      throw new Error('Site intent and deployment binding disagree');
    if (binding.initialVersions) {
      const software = initialSoftwareSettings(binding.initialVersions);
      if (intent.settings.software_settings && !subset(intent.settings.software_settings, software))
        throw new Error('Initial versions differ from the owning site binding');
      intent = { ...intent, settings: { ...intent.settings, software_settings: software } };
    }
    const spec = this.contract.buildSite(intent);
    await this.#ensureSpec(binding, spec, checkpoint, signal);
  }
  async replaceSite(
    binding: SiteBinding,
    intent: WireSiteIntent,
    expected: { uid: string; resourceVersion: string },
    checkpoint: (site: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      intent.provider !== binding.owner.provider ||
      !subset(
        intent.nodes.map((node) => node.hostname),
        binding.nodes,
      )
    )
      throw new Error('Site intent and deployment binding disagree');
    const before = await this.observeOwnedSite(binding, signal);
    if (object(before.system_metadata).uid !== expected.uid || before.resource_version !== expected.resourceVersion)
      throw new Error('Site UID or resource version changed; replan required');
    const desired = this.contract.buildSite(intent, 'lifecycle');
    const original = object(object(object(before.spec)[binding.owner.provider]).not_managed).node_list as Json[];
    const nodes = object(object(desired[binding.owner.provider]).not_managed).node_list as Json[];
    for (const node of nodes)
      for (const iface of node.interface_list as Json[]) {
        const ethernet = object(iface.ethernet_interface);
        const observed = (
          original.find((item) => item.hostname === node.hostname)?.interface_list as Json[] | undefined
        )?.find(
          (item) =>
            object(item.ethernet_interface).mac === ethernet.mac &&
            object(item.ethernet_interface).device === ethernet.device,
        );
        if (!observed) throw new Error('Physical interface changes require the owning cloud replacement workflow');
        for (const field of ['is_primary', 'is_management'])
          if (typeof observed[field] === 'boolean') iface[field] = observed[field];
      }
    const replacement = this.contract.siteReplaceRequest({ ...before, spec: desired });
    this.contract.validateObservedSiteReplace(before, replacement);
    await checkpoint({ phase: 'replace-prepared', uid: expected.uid, resourceVersion: expected.resourceVersion });
    await this.#request(this.#sitePath(binding), { method: 'PUT', body: JSON.stringify(replacement) }, signal);
    const after = await this.observeOwnedSite(binding, signal);
    if (object(after.system_metadata).uid !== expected.uid || !subset(after.spec, replacement.spec))
      throw new Error('Replacement configuration has not converged');
    await this.recordBinding?.(binding, expected.uid);
    await checkpoint({ phase: 'replace-observed', uid: expected.uid, resourceVersion: after.resource_version });
  }
  /** Explicit owned-site replacement, including sites whose interfaces already match the plan. */
  async prepareAwsSiteReplacement(
    binding: SiteBinding,
    instances: Record<string, string>,
    expected: Array<ExpectedCeInterface & { mtu: number }>,
    signal?: AbortSignal,
  ): Promise<Json> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'replacement');
    this.requireAwsHaBinding(binding, 'lifecycle');
    const devices = await this.observeAwsGuestDevices(binding, instances, expected, signal);
    if (devices.status !== 'observed') throw new Error('Replacement guest interface inventory is unavailable');
    const before = await this.observeOwnedSite(binding, signal);
    verifyRegisteredInterfaceConfiguration(object(before.spec), devices.interfaces);
    const uid = object(before.system_metadata).uid;
    if (typeof uid !== 'string' || !uid || typeof before.resource_version !== 'string' || !before.resource_version)
      throw new Error('Replacement site identity and resource version are required');
    const request = this.ownedSiteConfiguration(binding, before);
    const interfaces = devices.interfaces.map((device) => {
      const desired = expected.find((item) => item.node === device.node && item.mac.toLowerCase() === device.mac);
      if (!desired || !Number.isInteger(desired.mtu) || desired.mtu < 576 || desired.mtu > 8000)
        throw new Error('Replacement interface MTU is invalid');
      return { ...device, mtu: desired.mtu };
    });
    const nodes = object(object(object(request.spec).aws).not_managed).node_list as Json[];
    for (const node of nodes)
      for (const iface of node.interface_list as Json[]) {
        const expected = interfaces.find(
          (item) => item.node === node.hostname && item.mac === object(iface.ethernet_interface).mac,
        );
        if (!expected) throw new Error('Replacement interface identity differs');
        iface.mtu = expected.mtu;
      }
    this.contract.validateSiteCreate(request);
    return {
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      uid,
      resourceVersion: before.resource_version,
      contractFingerprint: this.contract.fingerprint,
      instances: { ...instances },
      interfaces,
      request,
      source: this.#sitePath(binding),
      deviceSource: devices.source,
      evidenceKind: 'owned-site-replacement',
      observedAt: new Date().toISOString(),
    };
  }
  /** Recreate only after the owning cloud adapter has quiesced the recorded nodes and removed the old site. */
  async ensureAwsPreparedSite(
    binding: SiteBinding,
    preparation: Json,
    checkpoint: (site: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'replacement');
    this.requireAwsHaBinding(binding, 'creation');
    this.requireAwsHaBinding(binding, 'lifecycle');
    const request = object(preparation.request);
    if (
      binding.owner.provider !== 'aws' ||
      !subset(preparation.owner, binding.owner) ||
      preparation.contractFingerprint !== this.contract.fingerprint ||
      preparation.siteName !== binding.siteName ||
      !['preboot-interface-configuration-required', 'owned-site-replacement'].includes(
        String(preparation.evidenceKind),
      ) ||
      typeof preparation.uid !== 'string' ||
      !preparation.uid
    )
      throw new Error('Prepared site ownership, contract or identity differs');
    this.#owned(request, binding);
    this.contract.validateSiteCreate(request);
    if (
      binding.initialVersions &&
      !subset(object(request.spec).software_settings, initialSoftwareSettings(binding.initialVersions))
    )
      throw new Error('Prepared site initial versions differ from the owning binding');
    const interfaces = preparation.interfaces as Array<ExpectedCeInterface & { device: string; mtu: number }>;
    if (
      !Array.isArray(interfaces) ||
      interfaces.some((item) => !binding.nodes.includes(item.node)) ||
      new Set(interfaces.map((item) => item.node)).size !== binding.nodes.length
    )
      throw new Error('Prepared site nodes differ from deployment');
    verifyRegisteredInterfaceConfiguration(object(request.spec), interfaces);
    const nodes = object(object(object(request.spec).aws).not_managed).node_list as Json[];
    for (const node of nodes)
      for (const iface of node.interface_list as Json[]) {
        const expected = interfaces.find(
          (item) => item.node === node.hostname && item.mac === object(iface.ethernet_interface).mac,
        );
        if (
          !expected ||
          !Number.isInteger(expected.mtu) ||
          expected.mtu < 576 ||
          expected.mtu > 8000 ||
          iface.mtu !== expected.mtu
        )
          throw new Error('Prepared MTU differs from the replacement requirement');
      }
    let existing: Json | undefined;
    try {
      existing = await this.observeSite(binding, signal);
    } catch (error) {
      if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
    }
    if (existing && object(existing.system_metadata).uid === preparation.uid)
      throw new Error('Original site still exists; coupled replacement has not removed it');
    await this.#ensureSpec(
      binding,
      object(request.spec),
      checkpoint,
      signal,
      writableSiteMetadata(object(request.metadata)),
    );
  }
  /** Reserve a site before provider-assigned NIC identities exist. No node is claimed registered. */
  async reserveSite(
    binding: SiteBinding,
    checkpoint: (site: Json) => Promise<void>,
    signal?: AbortSignal,
    advertisedRoutes: string[] = [],
    adminSshPublicKey?: string,
  ): Promise<void> {
    this.#binding(binding, true);
    if (adminSshPublicKey !== undefined && (binding.owner.provider !== 'aws' || binding.nodes.length !== 1))
      throw new Error('Administrator Mesh reservation requires one AWS node');
    this.requireAwsHaBinding(binding, 'creation');
    this.requireAwsHaBinding(binding, 'lifecycle');
    const administrator = ceInitialAdminSettings(adminSshPublicKey);
    if (![1, 3].includes(binding.nodes.length)) throw new Error('A site reservation needs one or three intended nodes');
    if (
      !Array.isArray(advertisedRoutes) ||
      advertisedRoutes.some((route) => !/^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(route))
    )
      throw new Error('Site reservation has invalid advertised route');
    const spec = {
      software_settings: binding.initialVersions
        ? initialSoftwareSettings(binding.initialVersions)
        : defaultSoftwareSettings(),
      [binding.owner.provider]: { not_managed: {} },
      [binding.nodes.length === 3 ? 'enable_ha' : 'disable_ha']: {},
      disable_management_network: {},
      ...(adminSshPublicKey === undefined ? { block_all_services: {} } : administrator),
      no_network_policy: {},
      no_forward_proxy: {},
      logs_streaming_disabled: {},
      ...(advertisedRoutes.length
        ? {
            local_vrf: {
              slo_config: {
                static_routes: {
                  static_routes: advertisedRoutes.map((ip_prefixes) => ({
                    ip_prefixes: [ip_prefixes],
                    default_gateway: {},
                    attrs: ['ROUTE_ATTR_ADVERTISE', 'ROUTE_ATTR_INSTALL_FORWARDING'],
                  })),
                },
              },
            },
          }
        : {}),
    };
    this.contract.validateSite(spec);
    await this.#ensureSpec(binding, spec, checkpoint, signal);
  }
  requireBootstrapContract(provider: 'aws' | 'azure'): void {
    this.contract.bootstrapQuery(provider);
  }
  requireAzureRelayRoutingContract(): void {
    this.contract.requireAzureRelayRoutingContract();
  }
  requireRoutingContract(provider: 'aws' | 'azure'): void {
    this.contract.requireRoutingContract(provider);
  }
  async #ensureSpec(
    binding: SiteBinding,
    spec: Json,
    checkpoint: (site: Json) => Promise<void>,
    signal?: AbortSignal,
    metadata?: Json,
  ): Promise<void> {
    let existing: Json | undefined;
    try {
      existing = await this.observeSite(binding, signal);
    } catch (error) {
      if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
    }
    if (!existing) {
      try {
        await this.#request(
          '/api/config/namespaces/system/securemesh_site_v2s',
          {
            method: 'POST',
            body: JSON.stringify({
              metadata: metadata ?? { name: binding.siteName, namespace: 'system', labels: this.#labels(binding) },
              spec,
            }),
          },
          signal,
        );
      } catch (error) {
        // A dropped response may follow a successful create. Read before any future create retry.
        if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
      }
      existing = await this.observeSite(binding, signal);
    }
    this.#owned(existing, binding);
    if (metadata && !subset(existing.metadata, metadata))
      throw new Error('Existing site metadata differs; replan required');
    if (!subset(existing.spec, spec)) throw new Error('Existing site configuration differs; replan required');
    const uid = object(existing.system_metadata).uid;
    if (typeof uid !== 'string' || !uid) throw new CeApiError('malformed');
    await this.recordBinding?.(binding, uid);
    await checkpoint({
      siteName: binding.siteName,
      uid,
      owner: binding.owner,
      contractFingerprint: this.contract.fingerprint,
    });
  }
  requireAwsRoutingContract(): void {
    if (!this.contract.awsRoutingAvailable)
      throw new Error('Pinned AWS routing schemas are required before deployment');
  }
  async reconcileTerraformResources(owner: CeOwner, signal?: AbortSignal): Promise<void> {
    if (this.engine !== 'terraform' || owner.engine !== 'terraform' || !this.resourceMutation)
      throw new Error('Terraform F5 state service is unavailable');
    await this.resourceMutation(owner, '/api/config/terraform-f5-reconcile', { method: 'RECONCILE' }, signal);
  }
  /** Reconcile only a submitted apply whose exact state/API outcome is proven; never replay apply. */
  async reconcileObservedTerraformResources(owner: CeOwner, signal?: AbortSignal): Promise<void> {
    if (this.engine !== 'terraform' || owner.engine !== 'terraform' || !this.resourceMutation)
      throw new Error('Terraform F5 state service is unavailable');
    await this.resourceMutation(owner, '/api/config/terraform-f5-reconcile', { method: 'RECONCILE_OBSERVED' }, signal);
  }
  /** Cancel an original unsubmitted F5 plan only after prior state/API and owner-runner proof. */
  async cancelUnsubmittedTerraformResources(owner: CeOwner, signal?: AbortSignal): Promise<void> {
    if (this.engine !== 'terraform' || owner.engine !== 'terraform' || !this.resourceMutation)
      throw new Error('Terraform F5 state service is unavailable');
    await this.resourceMutation(owner, '/api/config/terraform-f5-cancel', { method: 'CANCEL_UNSUBMITTED' }, signal);
  }
  requireAwsHaContract(operation: AwsHaOperation = 'creation'): void {
    this.contract.requireAwsHaOperation(operation);
  }
  private requireAwsHaBinding(binding: SiteBinding, operation: AwsHaOperation): void {
    if (binding.owner.provider === 'aws' && binding.nodes.length === 3) this.requireAwsHaContract(operation);
  }
  async observeAwsGuestDevices(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
  ) {
    if (binding.owner.provider !== 'aws') throw new Error('AWS registration inventory requires AWS ownership');
    return this.observeRegisteredDevices(binding, expectedInstances, expected, signal);
  }
  async observeRegisteredDevices(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
  ) {
    this.#binding(binding);
    const source = `/api/register/namespaces/system/registrations_by_site/${binding.siteName}`;
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      source,
      observedAt: new Date().toISOString(),
      evidenceKind: 'registration-hardware-inventory' as const,
    };
    try {
      if (
        Object.keys(expectedInstances).length !== binding.nodes.length ||
        binding.nodes.some((node) => !Object.hasOwn(expectedInstances, node))
      )
        throw new Error('Registration inventory scope differs');
      this.#owned(await this.observeSite(binding, signal), binding);
      const response = await this.#request(source, {}, signal);
      const interfaces = correlateRegistrationDevices(
        response,
        binding.siteName,
        expectedInstances,
        expected,
        binding.owner.provider,
      );
      return { ...base, status: 'observed' as const, interfaces };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ...base, status: 'unknown' as const, interfaces: [] };
    }
  }
  async observeAwsRegisteredConfiguration(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
  ) {
    if (binding.owner.provider !== 'aws') throw new Error('AWS configuration observation requires AWS ownership');
    return this.observeRegisteredConfiguration(binding, expectedInstances, expected, signal);
  }
  async observeRegisteredConfiguration(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
  ) {
    const evidence = await this.observeRegisteredDevices(binding, expectedInstances, expected, signal);
    if (evidence.status !== 'observed') return { ...evidence, status: 'unknown' as const };
    try {
      const configuration = await this.#request(
        this.contract.configurationPath(binding.owner.provider, binding.siteName),
        {},
        signal,
      );
      this.#owned(configuration, binding);
      verifyRegisteredInterfaceConfiguration(object(configuration.spec), evidence.interfaces, binding.owner.provider);
      const uid = object(configuration.system_metadata).uid;
      if (typeof uid !== 'string' || !uid) throw new CeApiError('malformed');
      // Seed identity bindings before public status observes links; configuration alone is not link evidence.
      await this.recordBinding?.(binding, uid, evidence.interfaces);
      return {
        ...evidence,
        configurationSource: this.#sitePath(binding),
        siteUid: uid,
        observedAt: new Date().toISOString(),
        status: 'configured' as const,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ...evidence, status: 'unknown' as const };
    }
  }
  async ensureAwsInterfaceMtu(
    binding: SiteBinding,
    instances: Record<string, string>,
    expected: Array<ExpectedCeInterface & { mtu: number }>,
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (expected.some((item) => !Number.isInteger(item.mtu) || item.mtu < 576 || item.mtu > 8000))
      throw new Error('Explicit supported interface MTU is required');
    const devices = await this.observeAwsGuestDevices(binding, instances, expected, signal);
    if (devices.status !== 'observed') throw new Error('Guest interface inventory has not converged');
    const before = await this.observeSite(binding, signal);
    this.#owned(before, binding);
    verifyRegisteredInterfaceConfiguration(object(before.spec), devices.interfaces);
    const uid = object(before.system_metadata).uid;
    if (typeof uid !== 'string' || !uid) throw new CeApiError('malformed');
    const nodes = object(object(object(before.spec).aws).not_managed).node_list as Json[];
    const matches = (node: Json, iface: Json) => {
      const ethernet = object(iface.ethernet_interface);
      return expected.find((item) => item.node === node.hostname && item.mac.toLowerCase() === ethernet.mac);
    };
    const changed = nodes.some((node) =>
      (node.interface_list as Json[]).some((iface) => iface.mtu !== matches(node, iface)?.mtu),
    );
    if (changed) {
      if (typeof before.resource_version !== 'string' || !before.resource_version)
        throw new Error('Site resource version is required for an interface update');
      const request = this.ownedSiteConfiguration(binding, before);
      const desiredNodes = object(object(object(request.spec).aws).not_managed).node_list as Json[];
      for (const node of desiredNodes)
        for (const iface of node.interface_list as Json[]) {
          const desired = matches(node, iface);
          if (!desired) throw new Error('Preboot interface identity differs from observed inventory');
          iface.mtu = desired.mtu;
        }
      this.contract.validateSiteCreate(request);
      await checkpoint({
        owner: binding.owner,
        siteName: binding.siteName,
        uid,
        contractFingerprint: this.contract.fingerprint,
        resourceVersion: before.resource_version,
        instances: { ...instances },
        interfaces: devices.interfaces.map((device) => ({
          ...device,
          mtu: expected.find((item) => item.node === device.node && item.mac.toLowerCase() === device.mac)?.mtu,
        })),
        source: this.#sitePath(binding),
        deviceSource: `/api/register/namespaces/system/registrations_by_site/${binding.siteName}`,
        request,
        evidenceKind: 'preboot-interface-configuration-required',
        observedAt: new Date().toISOString(),
        packetMtu: 'unknown',
      });
      throw new Error('AWS interface MTU requires coupled VM/site replacement with configuration before registration');
    }
    await checkpoint({
      owner: binding.owner,
      siteName: binding.siteName,
      uid,
      contractFingerprint: this.contract.fingerprint,
      interfaces: expected,
      source: this.#sitePath(binding),
      evidenceKind: 'configured-mtu',
      observedAt: new Date().toISOString(),
      packetMtu: 'unknown',
    });
  }
  async observeAwsInterfaces(
    binding: SiteBinding,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
    expectedSiteUid?: string,
  ): Promise<CeInterfaceObservation> {
    if (binding.owner.provider !== 'aws') throw new Error('AWS interface observation requires AWS ownership');
    return this.observeInterfaces(binding, expected, signal, true, expectedSiteUid);
  }
  async observeAzureInterfaces(
    binding: SiteBinding,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
    expectedSiteUid?: string,
  ): Promise<CeInterfaceObservation> {
    if (binding.owner.provider !== 'azure') throw new Error('Azure interface observation requires Azure ownership');
    return this.observeInterfaces(binding, expected, signal, true, expectedSiteUid);
  }
  /** Read-only surviving-node scope; never replaces the complete persisted deployment interface binding. */
  async observeAzureInterfacesForNodes(
    binding: SiteBinding,
    complete: ExpectedCeInterface[],
    nodes: string[],
    signal?: AbortSignal,
  ) {
    this.#binding(binding);
    if (
      binding.owner.provider !== 'azure' ||
      binding.nodes.length !== 3 ||
      nodes.length !== 2 ||
      new Set(nodes).size !== 2 ||
      nodes.some((node) => !binding.nodes.includes(node)) ||
      complete.length !== 6 ||
      new Set(complete.map((row) => `${row.node}/${row.role}`)).size !== 6 ||
      complete.some((row) => !binding.nodes.includes(row.node) || !['slo', 'sli'].includes(row.role)) ||
      binding.nodes.some((node) => complete.filter((row) => row.node === node).length !== 2)
    )
      throw new Error('Azure surviving interface scope requires complete three-node SLO/SLI bindings');
    return this.observeInterfaces(
      binding,
      complete.filter((row) => nodes.includes(row.node)),
      signal,
      false,
    );
  }
  /** Current owned route/session membership; collection time never substitutes for original publisher freshness. */
  async observeBgpServiceMembership(
    binding: SiteBinding,
    siteUid: string,
    expected: ExpectedBgpSession[],
    tables: ExpectedBgpServiceTable[],
    prefixes: string[],
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    tables = structuredClone(tables);
    prefixes = structuredClone(prefixes);
    this.#binding(binding);
    const nodes = [...new Set(expected.map((s) => s.node))];
    if (!siteUid.trim() || nodes.length !== binding.nodes.length || nodes.some((node) => !binding.nodes.includes(node)))
      throw Error('BGP service logical site UID or expected nodes differ');
    const checkSite = async () => {
      const site = await this.observeOwnedSite(binding, signal);
      if (object(site.system_metadata).uid !== siteUid) throw Error('BGP service site identity changed');
    };
    await checkSite();
    const sources = {
      peers: this.contract.bgpPeersPath(binding.owner.provider, binding.siteName),
      routes: this.contract.bgpRoutesPath(binding.owner.provider, binding.siteName),
    };
    const peerResponse = await this.#request(sources.peers, {}, signal);
    const routeResponse = await this.#request(sources.routes, {}, signal);
    const observation = parseBgpServiceMembership(peerResponse, routeResponse, expected, tables, prefixes);
    await checkSite();
    signal?.throwIfAborted();
    return {
      ...observation,
      pathInventory: parseBgpRoutePaths(routeResponse, nodes),
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      siteUid,
      sources,
      contractFingerprint: this.contract.fingerprint,
      collectedAt: new Date().toISOString(),
    };
  }
  async observeBgpSessions(binding: SiteBinding, expected: ExpectedBgpSession[], signal?: AbortSignal) {
    this.#binding(binding);
    this.#owned(await this.observeSite(binding, signal), binding);
    const source = this.contract.bgpPeersPath(binding.owner.provider, binding.siteName);
    const evidence = parseBgpSessions(await this.#request(source, {}, signal), expected);
    return {
      ...evidence,
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      source,
      observedAt: new Date().toISOString(),
      contractFingerprint: this.contract.fingerprint,
    };
  }
  async observeBgpRoutes(binding: SiteBinding, signal?: AbortSignal) {
    return this.observeBgpRoutesForNodes(binding, binding.nodes, signal);
  }
  async observeBgpRoutesForNodes(binding: SiteBinding, expectedNodes: string[], signal?: AbortSignal) {
    this.#binding(binding);
    if (
      !Array.isArray(expectedNodes) ||
      expectedNodes.length < 1 ||
      expectedNodes.length > binding.nodes.length ||
      new Set(expectedNodes).size !== expectedNodes.length ||
      expectedNodes.some((node) => !binding.nodes.includes(node))
    )
      throw new Error('BGP route observation nodes differ from the owned site');
    this.#owned(await this.observeSite(binding, signal), binding);
    const source = this.contract.bgpRoutesPath(binding.owner.provider, binding.siteName);
    const response = await this.#request(source, {}, signal);
    const evidence = parseBgpRoutes(response, expectedNodes);
    return {
      ...evidence,
      pathInventory: parseBgpRoutePaths(response, expectedNodes),
      owner: structuredClone(binding.owner),
      siteName: binding.siteName,
      source,
      observedAt: new Date().toISOString(),
      contractFingerprint: this.contract.fingerprint,
    };
  }
  private async observeInterfaces(
    binding: SiteBinding,
    expected: ExpectedCeInterface[],
    signal?: AbortSignal,
    persistBinding = true,
    expectedSiteUid?: string,
  ): Promise<CeInterfaceObservation> {
    this.#binding(binding);
    const observedAt = new Date().toISOString();
    try {
      if (expected.some((item) => !binding.nodes.includes(item.node)))
        throw new Error('Interface binding differs from site');
      const configuration = await this.#request(
        this.contract.configurationPath(binding.owner.provider, binding.siteName),
        {},
        signal,
      );
      this.#owned(configuration, binding);
      if (expectedSiteUid !== undefined && object(configuration.system_metadata).uid !== expectedSiteUid)
        throw new CeApiError('conflict');
      const objects = await this.#request(
        '/api/config/namespaces/system/network_interfaces?report_fields=get_spec&report_fields=system_metadata',
        {},
        signal,
      );
      const physical = await this.#request(`/api/config/namespaces/system/sites/${binding.siteName}`, {}, signal);
      const interfaces = correlateCeInterfaces(configuration, objects, physical, expected, binding.owner.provider);
      for (const observed of interfaces) {
        const exact = await this.#request(
          `/api/config/namespaces/system/network_interfaces/${encodeURIComponent(observed.interfaceName)}`,
          {},
          signal,
        );
        verifyCeInterfaceGet(configuration, exact, observed);
      }
      const finalConfiguration = await this.#request(
        this.contract.configurationPath(binding.owner.provider, binding.siteName),
        {},
        signal,
      );
      this.#owned(finalConfiguration, binding);
      if (
        object(finalConfiguration.system_metadata).uid !== object(configuration.system_metadata).uid ||
        JSON.stringify(finalConfiguration.spec) !== JSON.stringify(configuration.spec)
      )
        throw new CeApiError('conflict');
      if (persistBinding)
        await this.recordBinding?.(
          binding,
          String(object(configuration.system_metadata).uid),
          interfaces.map((observed, index) => ({
            ...expected[index],
            node: observed.node,
            role: observed.role,
            mac: observed.mac,
            device: observed.device,
            interfaceName: observed.interfaceName,
            interfaceUid: observed.interfaceUid,
          })),
        );
      return {
        status: interfaces.every((row) => row.linkUp) ? 'observed' : 'down',
        interfaces,
        observedAt,
        freshness: 'unqualified',
        canSatisfyInterfaceMutationGate: false,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        status: 'unknown',
        interfaces: [],
        observedAt,
        freshness: 'unqualified',
        canSatisfyInterfaceMutationGate: false,
      };
    }
  }
  async ensureAwsRouting(
    binding: SiteBinding,
    localAsn: number,
    remoteAsn: number,
    interfaces: AwsGreBinding[],
    deniedExportPrefixes: string[],
    checkpoint: (resource: Json) => Promise<void>,
    signal?: AbortSignal,
    rebind?: {
      contract: VerifiedRoutingContract;
      siteUid: string;
      resources: { kind: RoutingKind; name: string; uid: string }[];
    },
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (binding.owner.provider !== 'aws' || interfaces.some((item) => !binding.nodes.includes(item.node)))
      throw new Error('AWS routing interface and site ownership differ');
    this.#owned(await this.observeSite(binding, signal), binding);
    const routing = this.contract.buildAwsRouting(
      binding.siteName,
      localAsn,
      remoteAsn,
      interfaces,
      deniedExportPrefixes,
    );
    if (rebind) {
      const expected = [
        ...routing.connectors.map((r) => `external_connector/${r.name}`),
        `bgp_routing_policy/${routing.exportPolicy.name}`,
        `bgp/${routing.bgp.name}`,
      ];
      const recorded = rebind.resources.map((r) => `${r.kind}/${r.name}`);
      if (
        !rebind.siteUid.trim() ||
        recorded.length !== expected.length ||
        new Set(recorded).size !== recorded.length ||
        expected.some((key) => !recorded.includes(key)) ||
        rebind.resources.some((r) => !r.uid.trim())
      )
        throw new Error('Exact replacement routing inventory required');
    }

    for (const [kind, resources] of [
      ['external_connector', routing.connectors],
      ['bgp_routing_policy', [routing.exportPolicy]],
      ['bgp', [routing.bgp]],
    ] as const)
      for (const resource of resources) {
        const path = `/api/config/namespaces/system/${kind}s/${resource.name}`;
        const observe = () => this.#request(path, {}, signal);
        let existing: Json | undefined;
        try {
          existing = await observe();
        } catch (error) {
          if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
        }
        if (!existing && rebind) throw new Error('Recorded replacement routing object is missing');
        if (!existing) {
          // Revalidate site ownership and retain its logical UID at each child-object mutation boundary.
          const site = await this.observeOwnedSite(binding, signal);
          const siteUid = object(site.system_metadata).uid;
          if (typeof siteUid !== 'string' || !siteUid.trim())
            throw new Error('Routing creation requires a logical site UID');
          this.contract.validateRouting(kind, resource.spec);
          try {
            await this.#request(
              `/api/config/namespaces/system/${kind}s`,
              {
                method: 'POST',
                body: JSON.stringify({
                  metadata: {
                    name: resource.name,
                    namespace: 'system',
                    labels: { ...this.#labels(binding), 'xcsh-ce-site': binding.siteName, 'xcsh-ce-site-uid': siteUid },
                  },
                  spec: resource.spec,
                }),
              },
              signal,
            );
          } catch (error) {
            if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
          }
          existing = await observe();
        }
        this.#owned(existing, { ...binding, siteName: resource.name });
        if (
          object(object(existing.metadata).labels)['xcsh-ce-site'] !== binding.siteName ||
          !subset(existing.spec, resource.spec) ||
          (kind === 'bgp' &&
            Array.isArray(object(existing.spec).peers) &&
            (object(existing.spec).peers as unknown[]).some((peer) => Object.hasOwn(object(peer), 'routing_policies')))
        )
          throw new Error('Existing routing object differs from site-bound intent; replan required');
        const uid = object(existing.system_metadata).uid;
        if (typeof uid !== 'string' || !uid) throw new CeApiError('malformed');
        if (rebind) {
          const recorded = rebind.resources.find((r) => r.kind === kind && r.name === resource.name);
          if (uid !== recorded?.uid) throw new Error('Replacement routing object UID changed');
          const site = await this.observeSite(binding, signal);
          this.#owned(site, binding);
          if (object(site.system_metadata).uid !== rebind.siteUid) throw new Error('Replacement site UID changed');
          if (object(object(existing.metadata).labels)['xcsh-ce-site-uid'] !== rebind.siteUid) {
            const body = rebind.contract.build(kind, existing, resource.spec, rebind.siteUid);
            // Durable intent precedes the mutation. A lost response is reconciled by exact UID and label.
            await checkpoint({
              kind,
              name: resource.name,
              uid,
              siteName: binding.siteName,
              owner: binding.owner,
              siteUid: rebind.siteUid,
              phase: 'rebind-pending',
              contractFingerprint: rebind.contract.fingerprint,
            });
            const freshSite = await this.observeSite(binding, signal);
            this.#owned(freshSite, binding);
            if (object(freshSite.system_metadata).uid !== rebind.siteUid)
              throw new Error('Replacement site UID changed');
            const fresh = await observe();
            this.#owned(fresh, { ...binding, siteName: resource.name });
            if (
              object(fresh.system_metadata).uid !== uid ||
              fresh.resource_version !== existing.resource_version ||
              !subset(fresh.metadata, existing.metadata) ||
              !subset(existing.metadata, fresh.metadata) ||
              !subset(fresh.spec, existing.spec) ||
              !subset(existing.spec, fresh.spec)
            )
              throw new Error('Routing changed before replacement rebind');
            try {
              await this.#request(path, { method: 'PUT', body: JSON.stringify(body) }, signal);
            } catch (error) {
              if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
            }
            existing = await observe();
            this.#owned(existing, { ...binding, siteName: resource.name });
            if (
              object(existing.system_metadata).uid !== uid ||
              object(object(existing.metadata).labels)['xcsh-ce-site-uid'] !== rebind.siteUid ||
              !subset(existing.spec, resource.spec)
            )
              throw new Error('Routing replacement readback differs');
          }
        }
        await checkpoint({
          kind,
          name: resource.name,
          siteName: binding.siteName,
          uid,
          owner: binding.owner,
          contractFingerprint: this.contract.fingerprint,
        });
      }
  }
  /** Configure ordinary CE-to-relay BGP. Cloud relay identity, current CE evidence and transit/traffic are separate coordinator gates. */
  async ensureAzureRelayRouting(
    binding: SiteBinding,
    localAsn: number,
    interfaces: AzureRelaySloBinding[],
    relays: AzureRelayPeer[],
    checkpoint: (resource: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    binding = structuredClone(binding);
    interfaces = structuredClone(interfaces);
    relays = structuredClone(relays);
    this.#binding(binding, true);
    if (
      binding.owner.provider !== 'azure' ||
      interfaces.length !== binding.nodes.length ||
      interfaces.some((item) => !binding.nodes.includes(item.node))
    )
      throw new Error('Azure relay routing interface and site ownership differ');
    this.requireAzureRelayRoutingContract();
    const routing = this.contract.buildAzureRelayRouting(binding.siteName, localAsn, interfaces, relays);
    if (this.engine === 'terraform') await this.reconcileTerraformResources(binding.owner, signal);
    const original = await this.observeOwnedSite(binding, signal);
    const siteUid = object(original.system_metadata).uid;
    if (typeof siteUid !== 'string' || !siteUid.trim())
      throw new Error('Azure relay routing requires a logical site UID');
    const assertSite = async () => {
      const current = await this.observeOwnedSite(binding, signal);
      if (object(current.system_metadata).uid !== siteUid) throw new Error('Azure relay logical site UID changed');
    };
    const resource = routing.bgp;
    const path = `/api/config/namespaces/system/bgps/${resource.name}`;
    const observe = () => this.#request(path, {}, signal);
    let existing: Json | undefined;
    try {
      existing = await observe();
    } catch (error) {
      if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
    }
    if (!existing) {
      await assertSite();
      this.contract.validateRouting('bgp', resource.spec);
      const init = {
        method: 'POST',
        body: JSON.stringify(
          this.contract.routingCreateRequest(
            'bgp',
            {
              name: resource.name,
              namespace: 'system',
              labels: { ...this.#labels(binding), 'xcsh-ce-site': binding.siteName, 'xcsh-ce-site-uid': siteUid },
            },
            resource.spec,
          ),
        ),
      };
      if (this.engine === 'terraform') {
        if (!this.resourceMutation) throw new Error('Terraform relay routing resource executor is unavailable');
        // The owning provider executor reconciles submitted work and returns only after its saved apply/state contract passes.
        await this.resourceMutation(binding.owner, '/api/config/namespaces/system/bgps', init, signal);
      } else {
        try {
          await this.#request('/api/config/namespaces/system/bgps', init, signal);
        } catch (error) {
          if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
        }
      }
      existing = await observe();
    }
    this.#owned(existing, { ...binding, siteName: resource.name });
    const labels = object(object(existing.metadata).labels);
    if (
      labels['xcsh-ce-site'] !== binding.siteName ||
      labels['xcsh-ce-site-uid'] !== siteUid ||
      !subset(existing.spec, resource.spec)
    )
      throw new Error('Existing Azure relay routing object differs from site-bound intent');
    const uid = object(existing.system_metadata).uid;
    if (typeof uid !== 'string' || !uid.trim()) throw new CeApiError('malformed');
    await assertSite();
    await checkpoint({
      kind: 'bgp',
      name: resource.name,
      uid,
      siteName: binding.siteName,
      siteUid,
      owner: binding.owner,
      localAsn,
      interfaces,
      relays,
      expectedSessions: routing.expectedSessions,
      expectedPeers: routing.expectedPeers,
      contractFingerprint: this.contract.fingerprint,
    });
  }
  async ensureAzureRouting(
    binding: SiteBinding,
    localAsn: number,
    remoteAsn: number,
    interfaces: AzureSloBinding[],
    routeServerAddresses: string[],
    checkpoint: (resource: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireRoutingContract('azure');
    if (
      binding.owner.provider !== 'azure' ||
      interfaces.length !== binding.nodes.length ||
      interfaces.some((item) => !binding.nodes.includes(item.node))
    )
      throw new Error('Azure routing interface and site ownership differ');
    let site = await this.observeOwnedSite(binding, signal);
    let siteUid = object(site.system_metadata).uid;
    if (typeof siteUid !== 'string' || !siteUid.trim()) throw new Error('Azure routing requires a logical site UID');
    const routing = this.contract.buildAzureRouting(
      binding.siteName,
      localAsn,
      remoteAsn,
      interfaces,
      routeServerAddresses,
    );
    const resource = routing.bgp;
    const path = `/api/config/namespaces/system/bgps/${resource.name}`;
    const observe = () => this.#request(path, {}, signal);
    let existing: Json | undefined;
    try {
      existing = await observe();
    } catch (error) {
      if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
    }
    if (!existing) {
      // Revalidate ownership immediately before the mutation. A lost response is
      // reconciled by the deterministic name, exact site UID, labels and spec.
      site = await this.observeOwnedSite(binding, signal);
      siteUid = object(site.system_metadata).uid;
      if (typeof siteUid !== 'string' || !siteUid.trim()) throw new Error('Azure routing requires a logical site UID');
      this.contract.validateRouting('bgp', resource.spec);
      try {
        await this.#request(
          '/api/config/namespaces/system/bgps',
          {
            method: 'POST',
            body: JSON.stringify({
              metadata: {
                name: resource.name,
                namespace: 'system',
                labels: { ...this.#labels(binding), 'xcsh-ce-site': binding.siteName, 'xcsh-ce-site-uid': siteUid },
              },
              spec: resource.spec,
            }),
          },
          signal,
        );
      } catch (error) {
        if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
      }
      existing = await observe();
    }
    this.#owned(existing, { ...binding, siteName: resource.name });
    if (
      object(object(existing.metadata).labels)['xcsh-ce-site'] !== binding.siteName ||
      object(object(existing.metadata).labels)['xcsh-ce-site-uid'] !== siteUid ||
      !subset(existing.spec, resource.spec)
    )
      throw new Error('Existing Azure routing object differs from site-bound intent; replan required');
    const uid = object(existing.system_metadata).uid;
    if (typeof uid !== 'string' || !uid.trim()) throw new CeApiError('malformed');
    await checkpoint({
      kind: 'bgp',
      name: resource.name,
      uid,
      siteName: binding.siteName,
      siteUid,
      owner: binding.owner,
      localAsn,
      remoteAsn,
      interfaces: interfaces.map(({ node, interfaceName }) => ({ node, interfaceName })),
      expectedSessions: routing.expectedSessions,
      routeServerAddresses: [...routeServerAddresses],
      contractFingerprint: this.contract.fingerprint,
    });
  }
  /** Internal native creation. The owning coordinator persists disposition before submission; submitted attempts only reconcile. */
  async createPowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ) {
    return this.#createPowerRoutingPolicy(input, disposition, checkpoint, signal, 'native');
  }
  async createTerraformPowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ) {
    return this.#createPowerRoutingPolicy(input, disposition, checkpoint, signal, 'terraform');
  }
  async #createPowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal: AbortSignal | undefined,
    expectedEngine: 'native' | 'terraform',
  ) {
    const intent = structuredClone(input);
    const { binding, siteUid, name, spec, attemptId } = intent;
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      this.engine !== expectedEngine ||
      (expectedEngine === 'terraform' && !this.resourceMutation) ||
      binding.owner.provider !== 'aws' ||
      !safeName.test(name) ||
      !siteUid.trim() ||
      !/^[a-f0-9]{64}$/.test(attemptId) ||
      intent.contractFingerprint !== this.contract.fingerprint ||
      !['not-submitted', 'submitted'].includes(disposition)
    )
      throw Error('Power policy creation identity or contract differs');
    this.contract.validateRouting('bgp_routing_policy', spec);
    const request = this.contract.routingCreateRequest(
      'bgp_routing_policy',
      {
        name,
        namespace: 'system',
        labels: {
          ...this.#labels(binding),
          'xcsh-ce-site': binding.siteName,
          'xcsh-ce-site-uid': siteUid,
          'xcsh-ce-power-attempt': attemptId,
        },
      },
      spec,
    );
    const checkSite = async () => {
      const site = await this.observeOwnedSite(binding, signal);
      if (object(site.system_metadata).uid !== siteUid) throw Error('Power policy site identity changed');
    };
    await checkSite();
    const path = `/api/config/namespaces/system/bgp_routing_policys/${name}`;
    const read = async () => {
      let child: Json;
      try {
        child = await this.#request(path, {}, signal);
      } catch (error) {
        if (error instanceof CeApiError && error.category === 'not-found') return undefined;
        throw error;
      }
      this.#owned(child, { ...binding, siteName: name });
      const labels = object(object(child.metadata).labels),
        uid = object(child.system_metadata).uid;
      if (
        labels['xcsh-ce-site'] !== binding.siteName ||
        labels['xcsh-ce-site-uid'] !== siteUid ||
        labels['xcsh-ce-power-attempt'] !== attemptId ||
        typeof uid !== 'string' ||
        !uid.trim()
      )
        throw Error('Power policy child identity or original attempt differs');
      if (typeof child.resource_version !== 'string' || !child.resource_version.trim())
        throw Error('Power policy revision missing');
      const projected = this.contract.routingReplaceRequest('bgp_routing_policy', child, object(child.spec), siteUid);
      if (!subset(projected.spec, spec) || !subset(spec, projected.spec))
        throw Error('Power policy actual spec differs');
      return {
        ...intent,
        kind: 'bgp_routing_policy' as const,
        uid,
        resourceVersion: child.resource_version,
        spec: object(projected.spec),
        collectedAt: new Date().toISOString(),
      };
    };
    let observed = await read();
    if (!observed && disposition === 'not-submitted') {
      await checkpoint({ ...intent, kind: 'bgp_routing_policy', phase: 'power-policy-create-dispatch' });
      await checkSite();
      // Another original worker may have completed during persistence. Never replace or adopt a foreign attempt.
      observed = await read();
      if (!observed) {
        signal?.throwIfAborted();
        try {
          await this.#request(
            '/api/config/namespaces/system/bgp_routing_policys',
            {
              method: 'POST',
              body: JSON.stringify(request),
            },
            signal,
          );
        } catch (error) {
          if (!(error instanceof CeApiError && ['transient', 'conflict', 'deadline'].includes(error.category)))
            throw error;
        }
        observed = await read();
      }
    }
    await checkSite();
    return observed
      ? { ...observed, status: 'observed' as const }
      : { ...intent, status: 'pending' as const, collectedAt: new Date().toISOString() };
  }
  /** Internal retirement after the coordinator verifies restored BGP and service evidence. Submitted deletions never replay. */
  async deletePowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      uid: string;
      resourceVersion: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ) {
    return this.#deletePowerRoutingPolicy(input, disposition, checkpoint, signal, 'native');
  }
  async deleteTerraformPowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      uid: string;
      resourceVersion: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ) {
    return this.#deletePowerRoutingPolicy(input, disposition, checkpoint, signal, 'terraform');
  }
  async #deletePowerRoutingPolicy(
    input: {
      binding: SiteBinding;
      siteUid: string;
      name: string;
      uid: string;
      resourceVersion: string;
      spec: Json;
      attemptId: string;
      contractFingerprint: string;
    },
    disposition: 'not-submitted' | 'submitted',
    checkpoint: (record: Json) => Promise<void>,
    signal: AbortSignal | undefined,
    expectedEngine: 'native' | 'terraform',
  ) {
    const snapshot = structuredClone(input),
      { binding, siteUid, name, uid, resourceVersion, spec, attemptId } = snapshot;
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      this.engine !== expectedEngine ||
      (expectedEngine === 'terraform' && !this.resourceMutation) ||
      binding.owner.provider !== 'aws' ||
      !safeName.test(name) ||
      !siteUid.trim() ||
      !uid.trim() ||
      !resourceVersion.trim() ||
      !/^[a-f0-9]{64}$/.test(attemptId) ||
      snapshot.contractFingerprint !== this.contract.fingerprint ||
      !['not-submitted', 'submitted'].includes(disposition)
    )
      throw Error('Power policy retirement identity or contract differs');
    this.contract.validateRouting('bgp_routing_policy', spec);
    const checkSite = async () => {
      const site = await this.observeOwnedSite(binding, signal);
      if (object(site.system_metadata).uid !== siteUid) throw Error('Power policy retirement site identity changed');
    };
    const path = `/api/config/namespaces/system/bgp_routing_policys/${name}`;
    const read = async () => {
      let child: Json;
      try {
        child = await this.#request(path, {}, signal);
      } catch (error) {
        if (error instanceof CeApiError && error.category === 'not-found') return undefined;
        throw error;
      }
      this.#owned(child, { ...binding, siteName: name });
      const labels = object(object(child.metadata).labels);
      if (
        object(child.system_metadata).uid !== uid ||
        labels['xcsh-ce-site'] !== binding.siteName ||
        labels['xcsh-ce-site-uid'] !== siteUid ||
        labels['xcsh-ce-power-attempt'] !== attemptId ||
        child.resource_version !== resourceVersion
      )
        throw Error('Power policy retirement child identity, attempt or revision differs');
      this.contract.validateRouting('bgp_routing_policy', object(child.spec));
      if (!subset(child.spec, spec) || !subset(spec, child.spec))
        throw Error('Power policy retirement actual spec differs');
      return child;
    };
    await checkSite();
    let existing = await read();
    if (existing && disposition === 'not-submitted') {
      await checkpoint({ ...snapshot, kind: 'bgp_routing_policy', phase: 'power-policy-delete-dispatch' });
      await checkSite();
      existing = await read();
      if (existing) {
        signal?.throwIfAborted();
        try {
          await this.#request(path, { method: 'DELETE' }, signal);
        } catch (error) {
          if (
            !(
              error instanceof CeApiError && ['transient', 'conflict', 'deadline', 'not-found'].includes(error.category)
            )
          )
            throw error;
        }
        existing = await read();
      }
    }
    await checkSite();
    return {
      ...snapshot,
      status: existing ? ('pending' as const) : ('deleted' as const),
      collectedAt: new Date().toISOString(),
    };
  }
  /** Current owned routing configuration; collection time is not a CE publisher heartbeat. */
  async observePowerRouting(
    binding: SiteBinding,
    kind: 'bgp' | 'bgp_routing_policy' | 'external_connector',
    name: string,
    signal?: AbortSignal,
  ) {
    this.#binding(binding);
    if (
      binding.owner.provider !== 'aws' ||
      !['bgp', 'bgp_routing_policy', 'external_connector'].includes(kind) ||
      !safeName.test(name)
    )
      throw Error('Power routing observation scope differs');
    const site = await this.observeOwnedSite(binding, signal);
    const siteUid = object(site.system_metadata).uid;
    if (typeof siteUid !== 'string' || !siteUid.trim()) throw Error('Power routing site identity missing');
    const child = await this.#request(`/api/config/namespaces/system/${kind}s/${name}`, {}, signal);
    this.#owned(child, { ...binding, siteName: name });
    const uid = object(child.system_metadata).uid;
    if (
      typeof uid !== 'string' ||
      !uid.trim() ||
      object(object(child.metadata).labels)['xcsh-ce-site'] !== binding.siteName ||
      object(object(child.metadata).labels)['xcsh-ce-site-uid'] !== siteUid
    )
      throw Error('Power routing child identity differs');
    if (typeof child.resource_version !== 'string' || !child.resource_version.trim())
      throw Error('Power routing revision missing');
    const request = this.contract.routingReplaceRequest(kind, child, object(child.spec), siteUid);
    const finalSite = await this.observeOwnedSite(binding, signal);
    if (object(finalSite.system_metadata).uid !== siteUid)
      throw Error('Power routing site identity changed during observation');
    return {
      binding: structuredClone(binding),
      kind,
      name,
      uid,
      siteUid,
      resourceVersion: child.resource_version,
      spec: object(request.spec),
      contractFingerprint: this.contract.fingerprint,
      collectedAt: new Date().toISOString(),
    };
  }
  /** Internal routing replacement. Coordinator supplies an owned immutable power plan and persists the original attempt. */
  async replacePowerRouting(
    snapshot: {
      binding: SiteBinding;
      siteUid: string;
      kind: 'bgp' | 'bgp_routing_policy';
      name: string;
      uid: string;
      resourceVersion: string;
      spec: Json;
      contractFingerprint: string;
    },
    desired: Json,
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    const { binding } = snapshot;
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      binding.owner.provider !== 'aws' ||
      snapshot.contractFingerprint !== this.contract.fingerprint ||
      !['bgp', 'bgp_routing_policy'].includes(snapshot.kind) ||
      !safeName.test(snapshot.name) ||
      !snapshot.uid.trim() ||
      !snapshot.siteUid.trim() ||
      !snapshot.resourceVersion.trim()
    )
      throw Error('Power routing identity or contract differs');
    const site = await this.observeOwnedSite(binding, signal);
    if (object(site.system_metadata).uid !== snapshot.siteUid) throw Error('Power routing site identity differs');
    const path = `/api/config/namespaces/system/${snapshot.kind}s/${snapshot.name}`;
    const check = (value: Json) => {
      this.#owned(value, { ...binding, siteName: snapshot.name });
      if (
        object(value.system_metadata).uid !== snapshot.uid ||
        object(object(value.metadata).labels)['xcsh-ce-site'] !== binding.siteName ||
        object(object(value.metadata).labels)['xcsh-ce-site-uid'] !== snapshot.siteUid
      )
        throw Error('Power routing object identity differs');
    };
    let existing = await this.#request(path, {}, signal);
    check(existing);
    const request = this.contract.routingReplaceRequest(snapshot.kind, existing, desired, snapshot.siteUid);
    const projection = this.contract.routingReplaceRequest(
      snapshot.kind,
      existing,
      object(existing.spec),
      snapshot.siteUid,
    );
    if (subset(projection.spec, request.spec) && subset(request.spec, projection.spec)) return;
    if (
      existing.resource_version !== snapshot.resourceVersion ||
      !subset(projection.spec, snapshot.spec) ||
      !subset(snapshot.spec, projection.spec)
    )
      throw Error('Power routing original revision differs; reconcile retained attempt');
    await checkpoint({
      kind: snapshot.kind,
      name: snapshot.name,
      uid: snapshot.uid,
      siteUid: snapshot.siteUid,
      resourceVersion: snapshot.resourceVersion,
      contractFingerprint: snapshot.contractFingerprint,
      phase: 'power-routing-dispatch',
    });
    const freshSite = await this.observeOwnedSite(binding, signal);
    if (object(freshSite.system_metadata).uid !== snapshot.siteUid) throw Error('Power routing site identity changed');
    const fresh = await this.#request(path, {}, signal);
    check(fresh);
    const freshProjection = this.contract.routingReplaceRequest(
      snapshot.kind,
      fresh,
      object(fresh.spec),
      snapshot.siteUid,
    );
    if (
      fresh.resource_version !== snapshot.resourceVersion ||
      !subset(freshProjection.spec, snapshot.spec) ||
      !subset(snapshot.spec, freshProjection.spec)
    )
      throw Error('Power routing original revision changed');
    try {
      await this.#request(path, { method: 'PUT', body: JSON.stringify(request) }, signal);
    } catch (error) {
      if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
    }
    existing = await this.#request(path, {}, signal);
    check(existing);
    const observed = this.contract.routingReplaceRequest(
      snapshot.kind,
      existing,
      object(existing.spec),
      snapshot.siteUid,
    );
    if (!subset(observed.spec, request.spec) || !subset(request.spec, observed.spec))
      throw Error('Power routing replacement pending; reconcile retained attempt');
  }
  /** Remove only a routing object recorded for this exact owned site. */
  async deleteRouting(
    binding: SiteBinding,
    resource: { kind: RoutingKind; name: string; uid: string },
    signal?: AbortSignal,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (
      !['bgp', 'bgp_routing_policy', 'external_connector'].includes(resource.kind) ||
      !safeName.test(resource.name) ||
      typeof resource.uid !== 'string' ||
      !resource.uid.trim()
    )
      throw new Error('Exact routing kind, name and checkpoint UID required');
    const path = `/api/config/namespaces/system/${resource.kind}s/${resource.name}`;
    let existing: Json;
    try {
      existing = await this.#request(path, {}, signal);
    } catch (error) {
      if (error instanceof CeApiError && error.category === 'not-found') return;
      throw error;
    }
    this.#owned(existing, { ...binding, siteName: resource.name });
    if (
      object(existing.system_metadata).uid !== resource.uid ||
      object(object(existing.metadata).labels)['xcsh-ce-site'] !== binding.siteName
    )
      throw new Error('Routing checkpoint UID or site ownership differs');
    await this.observeOwnedSite(binding, signal);
    await this.#request(path, { method: 'DELETE' }, signal);
    try {
      await this.#request(path, {}, signal);
    } catch (error) {
      if (error instanceof CeApiError && error.category === 'not-found') return;
      throw error;
    }
    throw new Error('Routing deletion is still converging; resume teardown');
  }
  async deleteSite(binding: SiteBinding, signal?: AbortSignal): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    let site: Json;
    try {
      site = await this.observeSite(binding, signal);
    } catch (error) {
      if (error instanceof CeApiError && error.category === 'not-found') return;
      throw error;
    }
    this.#owned(site, binding);
    await this.#request(this.#sitePath(binding), { method: 'DELETE' }, signal);
  }
  /** Teardown mutation bound to the recorded logical UID, with ambiguous-response readback. */
  async deleteSiteExact(binding: SiteBinding, expectedUid: string, signal?: AbortSignal) {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    signal?.throwIfAborted();
    if (typeof expectedUid !== 'string' || !expectedUid.trim()) throw new Error('Exact site UID required for deletion');
    const source = this.#sitePath(binding);
    const read = async () => {
      try {
        return await this.#request(source, {}, signal);
      } catch (error) {
        if (error instanceof CeApiError && error.category === 'not-found') return undefined;
        throw error;
      }
    };
    const absentRead = async (path: string) => {
      try {
        return await this.#request(path, {}, signal);
      } catch (error) {
        if (error instanceof CeApiError && error.category === 'not-found') return undefined;
        throw error;
      }
    };
    const readPhysical = () => absentRead(`/api/config/namespaces/system/sites/${binding.siteName}`);
    const readRegistrations = () =>
      absentRead(`/api/register/namespaces/system/registrations_by_site/${binding.siteName}`);
    const check = (site: Json) => {
      this.#owned(site, binding);
      if (object(site.system_metadata).uid !== expectedUid)
        throw new Error('Site UID changed before or during deletion');
    };
    let current = await read();
    if (current) {
      check(current);
      try {
        await this.#request(source, { method: 'DELETE' }, signal);
      } catch (error) {
        if (!(error instanceof CeApiError) || !['not-found', 'transient', 'deadline'].includes(error.category))
          throw error;
      }
      current = await read();
      if (current) check(current);
    }
    if (!current && this.retireRegistrationApprovals) {
      const physical = await readPhysical();
      const registrations = await readRegistrations();
      if (
        !physical &&
        (!registrations ||
          (Array.isArray(registrations.items) &&
            registrations.items.length === 0 &&
            !registrations.next_page_token &&
            !registrations.next_token &&
            !registrations.continuation_token &&
            !registrations.continue &&
            !registrations.nextLink &&
            (registrations.errors === undefined ||
              (Array.isArray(registrations.errors) && registrations.errors.length === 0))))
      )
        await this.#finalizeApprovalRetirement(binding, signal);
    }
    return {
      status: current ? ('pending' as const) : ('deleted' as const),
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expectedUid,
      source,
      contractFingerprint: this.contract.fingerprint,
      observedAt: new Date().toISOString(),
    };
  }
  async #finalizeApprovalRetirement(binding: SiteBinding, signal?: AbortSignal) {
    if (!this.retireRegistrationApprovals) return;
    await this.retireRegistrationApprovals(
      binding,
      async (registration) => {
        try {
          await this.#request(`/api/register/namespaces/system/registrations/${registration}`, {}, signal);
        } catch (error) {
          if (error instanceof CeApiError && error.category === 'not-found') return;
          throw error;
        }
        throw Error('Exact registration absence is required before approval retirement');
      },
      signal,
    );
  }
  /** Logical deletion alone does not prove physical-site and registration retirement. */
  async observeSiteDeletion(
    binding: SiteBinding,
    expected: { siteUid: string; physicalSiteUid: string },
    signal?: AbortSignal,
  ) {
    this.#binding(binding);
    signal?.throwIfAborted();
    if (![expected.siteUid, expected.physicalSiteUid].every((uid) => typeof uid === 'string' && uid.trim()))
      throw new Error('Logical and physical site UIDs are required for deletion observation');
    const sources = {
      logical: this.#sitePath(binding),
      physical: `/api/config/namespaces/system/sites/${binding.siteName}`,
      registrations: `/api/register/namespaces/system/registrations_by_site/${binding.siteName}`,
    };
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      ...expected,
      sources,
      contractFingerprint: this.contract.fingerprint,
    };
    const read = async (path: string) => {
      try {
        return await this.#request(path, {}, signal);
      } catch (error) {
        if (error instanceof CeApiError && error.category === 'not-found') return undefined;
        throw error;
      }
    };
    try {
      const logical = await read(sources.logical);
      if (logical) {
        this.#owned(logical, binding);
        if (object(logical.system_metadata).uid !== expected.siteUid) throw new Error('Logical site identity changed');
      }
      const physical = await read(sources.physical);
      if (
        physical &&
        (object(physical.metadata).name !== binding.siteName ||
          object(physical.metadata).namespace !== 'system' ||
          object(physical.system_metadata).uid !== expected.physicalSiteUid)
      )
        throw new Error('Physical site identity changed');
      const registrations = await read(sources.registrations);
      let activeRegistrations = 0;
      if (registrations) {
        if (
          !Array.isArray(registrations.items) ||
          registrations.next_page_token ||
          registrations.next_token ||
          registrations.continuation_token ||
          registrations.continue ||
          registrations.nextLink ||
          (registrations.errors !== undefined && (!Array.isArray(registrations.errors) || registrations.errors.length))
        )
          throw new Error('Incomplete registration retirement evidence');
        const seen = new Set<string>();
        const inactive = ['RETIRED', 'FAILED', 'DONE', 'FAILED_INACTIVE'];
        const active = ['NOTSET', 'NEW', 'APPROVED', 'ADMITTED', 'PENDING', 'ONLINE', 'UPGRADING', 'MAINTENANCE'];
        for (const raw of registrations.items) {
          const item = object(raw),
            spec = object(item.get_spec),
            state = object(object(item.object).status).current_state;
          if (
            typeof item.name !== 'string' ||
            !/^r-[a-z0-9-]+$/.test(item.name) ||
            seen.has(item.name) ||
            object(spec.passport).cluster_name !== binding.siteName ||
            !binding.nodes.includes(String(object(spec.infra).hostname)) ||
            typeof state !== 'string' ||
            ![...inactive, ...active].includes(state)
          )
            throw new Error('Registration retirement identity is malformed or foreign');
          seen.add(item.name);
          if (active.includes(state)) activeRegistrations++;
        }
      }
      // The lifecycle observer finalizes local producer journals only after full
      // remote deletion. Exact GET absence still applies to each reserved registration.
      if (!logical && !physical && activeRegistrations === 0) await this.#finalizeApprovalRetirement(binding, signal);
      return {
        ...base,
        status: !logical && !physical && activeRegistrations === 0 ? ('deleted' as const) : ('pending' as const),
        logicalAbsent: !logical,
        physicalAbsent: !physical,
        activeRegistrations,
        observedAt: new Date().toISOString(),
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        reason: error instanceof CeApiError ? error.category : 'identity-or-response-invalid',
        observedAt: new Date().toISOString(),
      };
    }
  }
  #validateIssuedBootstrapToken(binding: SiteBinding, node: string, tokenName: string, token: Json) {
    const metadata = object(token.metadata);
    if (
      metadata.name !== tokenName ||
      metadata.namespace !== 'system' ||
      !subset(metadata.labels, { ...this.#labels(binding), 'xcsh-ce-node': node })
    )
      throw new Error('Registration token ownership does not match node');
    const spec = object(token.spec);
    if (
      spec.site_name !== binding.siteName ||
      ![1, 'JWT'].includes(spec.type as string | number) ||
      typeof spec.content !== 'string'
    )
      throw new Error('Registration JWT is not bound to the site');
    if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(spec.content))
      throw Error('Malformed site-bound registration JWT');
    let expiresAt: number;
    try {
      const claims = object(JSON.parse(Buffer.from(spec.content.split('.')[1], 'base64url').toString('utf8')));
      expiresAt = typeof claims.exp === 'number' ? claims.exp * 1000 : NaN;
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() + 60_000) throw new Error();
    } catch {
      throw new Error('Registration JWT expiry is missing or too near');
    }
    return { jwt: spec.content as string, expiresAt };
  }

  /** Read-only current enrollment witness. Expected JWT digest comes from the owning private
   * compiled bootstrap, never a public acknowledgment. No token is created or renewed here. */
  async observeIssuedBootstrapToken(
    binding: SiteBinding,
    node: string,
    tokenName: string,
    expectedJwtSha256: string,
    signal?: AbortSignal,
  ) {
    this.#binding(binding, true);
    if (!binding.nodes.includes(node) || !safeName.test(tokenName) || !/^[a-f0-9]{64}$/.test(expectedJwtSha256))
      throw Error('Bootstrap witness requires resolved owning node, token and digest');
    const fixed = structuredClone(binding);
    this.contract.bootstrapQuery(fixed.owner.provider);
    this.#owned(await this.observeSite(fixed, signal), fixed);
    const token = await this.#request(`/api/register/namespaces/system/tokens/${tokenName}`, {}, signal);
    const { jwt, expiresAt } = this.#validateIssuedBootstrapToken(fixed, node, tokenName, token);
    const tokenSha256 = createHash('sha256').update(jwt).digest('hex');
    if (tokenSha256 !== expectedJwtSha256) throw Error('Current registration token differs from compiled bootstrap');
    this.#binding(binding, true);
    if (JSON.stringify(binding) !== JSON.stringify(fixed)) throw Error('Bootstrap witness owning request changed');
    signal?.throwIfAborted();
    return {
      schemaVersion: 1 as const,
      kind: 'ce-issued-bootstrap-current' as const,
      owner: structuredClone(fixed.owner),
      node,
      tokenName,
      siteName: fixed.siteName,
      tokenSha256,
      expiresAt,
    };
  }

  async bootstrap(
    binding: SiteBinding,
    node: string,
    tokenName: string,
    persistIssuedToken: (secret: { tokenName: string; siteName: string; node: string; jwt: string }) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<string> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'creation');
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (!binding.nodes.includes(node) || !safeName.test(tokenName))
      throw new Error('Bootstrap node is not in this site');
    const bootstrap = this.contract.bootstrapQuery(binding.owner.provider);
    this.#owned(await this.observeSite(binding, signal), binding);
    const path = `/api/register/namespaces/system/tokens/${tokenName}`;
    let token: Json | undefined;
    try {
      token = await this.#request(path, {}, signal);
    } catch (error) {
      if (!(error instanceof CeApiError && error.category === 'not-found')) throw error;
    }
    if (!token) {
      try {
        await this.#request(
          '/api/register/namespaces/system/tokens',
          {
            method: 'POST',
            body: JSON.stringify({
              metadata: {
                name: tokenName,
                namespace: 'system',
                labels: { ...this.#labels(binding), 'xcsh-ce-node': node },
              },
              spec: { type: 1, site_name: binding.siteName },
            }),
          },
          signal,
        );
      } catch (error) {
        if (!(error instanceof CeApiError && ['transient', 'conflict'].includes(error.category))) throw error;
      }
      token = await this.#request(path, {}, signal);
    }
    const { jwt } = this.#validateIssuedBootstrapToken(binding, node, tokenName, token);
    // The checkpoint is restricted secret storage, never a public plan or evidence artifact.
    await persistIssuedToken({ tokenName, siteName: binding.siteName, node, jwt });
    const query = new URLSearchParams({
      provider: bootstrap.provider,
      site_name: binding.siteName,
      enable_management_network: String(bootstrap.enableManagementNetwork),
    });
    return bindAwsCloudInit(
      await this.#request(`/api/register/namespaces/system/get-cloud-init-config?${query}`, {}, signal),
      jwt,
    );
  }
  async deleteBootstrapTokenExact(
    binding: SiteBinding,
    node: string,
    tokenName: string,
    expectedUid: string,
    signal?: AbortSignal,
  ): Promise<void> {
    if (typeof expectedUid !== 'string' || !expectedUid.trim()) throw new Error('Exact token UID required');
    return this.#deleteBootstrapToken(binding, node, tokenName, signal, expectedUid);
  }
  async deleteBootstrapToken(
    binding: SiteBinding,
    node: string,
    tokenName: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.#deleteBootstrapToken(binding, node, tokenName, signal);
  }
  async #deleteBootstrapToken(
    binding: SiteBinding,
    node: string,
    tokenName: string,
    signal?: AbortSignal,
    expectedUid?: string,
  ): Promise<void> {
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    if (!binding.nodes.includes(node) || !safeName.test(tokenName)) throw new Error('Bootstrap identity mismatch');
    const path = `/api/register/namespaces/system/tokens/${tokenName}`;
    let token: Json;
    try {
      token = await this.#request(path, {}, signal);
    } catch (error) {
      if (error instanceof CeApiError && error.category === 'not-found') return;
      throw error;
    }
    const metadata = object(token.metadata);
    if (
      (expectedUid !== undefined && object(token.system_metadata).uid !== expectedUid) ||
      metadata.name !== tokenName ||
      metadata.namespace !== 'system' ||
      object(token.spec).site_name !== binding.siteName ||
      !subset(metadata.labels, { ...this.#labels(binding), 'xcsh-ce-node': node })
    )
      throw new Error('Registration token ownership mismatch');
    signal?.throwIfAborted();
    try {
      await this.#request(path, { method: 'DELETE' }, signal);
    } catch (error) {
      if (!(error instanceof CeApiError) || !['not-found', 'transient', 'deadline'].includes(error.category))
        throw error;
    }
    try {
      await this.#request(path, {}, signal);
    } catch (error) {
      if (error instanceof CeApiError && error.category === 'not-found') return;
      throw error;
    }
    throw new Error('Registration token deletion is still converging; resume revocation');
  }
  /** Structured observational route requests; no cloud/configuration mutation and no heartbeat inference. */
  async observeForwardingRoutes(binding: SiteBinding, expected: ExpectedCeForwardingRoutes, signal?: AbortSignal) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      contractFingerprint: this.contract.fingerprint,
      collectedAt: new Date().toISOString(),
      scope: 'reported-forwarding-interface' as const,
      interfaceNamespace: 'unqualified' as const,
      freshness: 'unqualified' as const,
      operationalAcceptance: 'unknown' as const,
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    try {
      this.#binding(binding);
      validateExpectedForwardingRoutes(expected, binding.nodes);
      const requests = expected.interfaces.map((v) => ({
        identity: v,
        request: this.contract.forwardingRouteRequest(binding.siteName, v.node, v.role),
      }));
      const site = async () => {
        const value = await readCeObservation(deadline, () => this.observeOwnedSite(binding, deadline));
        if (object(value.system_metadata).uid !== expected.siteUid) throw Error('Forwarding owned site UID differs');
      };
      await site();
      const routes: ReturnType<typeof parseForwardingRoutes> = [];
      for (const { identity, request } of requests) {
        const response = await readCeObservation(deadline, () =>
          this.#request(request.path, { method: request.method, body: JSON.stringify(request.body) }, deadline),
        );
        routes.push(...parseForwardingRoutes(response, expected, identity.node, identity.role));
        await site();
      }
      deadline.throwIfAborted();
      return { ...base, status: 'observed' as const, routes, reads: requests.map((v) => structuredClone(v.request)) };
    } catch (error) {
      if (deadline.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        routes: [],
        reason: error instanceof CeApiError ? error.category : 'forwarding-schema-identity-or-evidence-unverified',
      };
    }
  }
  /** Read-only component readiness. cached=false is a request option, not a publisher heartbeat contract. */
  /** Match scoped Ready observations to a separately obtained, stable managed-service catalog. */
  async observeCataloguedComponentStatus(
    binding: SiteBinding,
    expected: { siteUid: string; vesNamespace: string },
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      nodes: [...binding.nodes],
      contractFingerprint: this.contract.fingerprint,
      scope: 'catalogued-component-readiness' as const,
      statusNamespace: expected.vesNamespace,
      collectedAt: new Date().toISOString(),
      freshness: 'unqualified' as const,
      nodeHealth: 'unknown' as const,
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    let phase = 'catalog';
    try {
      this.#binding(binding);
      this.contract.componentStatusRequest(binding.siteName, expected.vesNamespace);
      const catalog = await readCeObservation(deadline, () =>
        this.observeComponentCatalog(binding, { siteUid: expected.siteUid }, deadline),
      );
      if (catalog.status !== 'observed') throw Error('Managed-service catalog is unverified');
      phase = 'status';
      const status = await readCeObservation(deadline, () =>
        this.observeComponentStatus(
          binding,
          {
            siteUid: expected.siteUid,
            vesNamespace: expected.vesNamespace,
            services: catalog.services.map(({ node, value }) => ({ node, name: value })),
          },
          deadline,
        ),
      );
      if (status.status !== 'observed' || status.readiness !== 'ready')
        throw Error('Catalogued readiness is unverified');
      phase = 'final-catalog';
      const final = await readCeObservation(deadline, () =>
        this.observeComponentCatalog(binding, { siteUid: expected.siteUid }, deadline),
      );
      if (final.status !== 'observed' || JSON.stringify(catalog.services) !== JSON.stringify(final.services))
        throw Error('Managed-service catalog changed during readiness observation');
      deadline.throwIfAborted();
      return {
        ...base,
        status: 'observed' as const,
        readiness: 'ready' as const,
        catalog: catalog.services,
        components: status.components,
        sources: { catalog: catalog.source, status: status.source },
      };
    } catch (error) {
      if (deadline.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        readiness: 'unknown' as const,
        catalog: [],
        components: [],
        reason: `${phase}-readiness-unverified`,
      };
    }
  }
  /** Independent managed-service inventory. Catalog values are not namespace identifiers. */
  async observeComponentCatalog(binding: SiteBinding, expected: { siteUid: string }, signal?: AbortSignal) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      nodes: [...binding.nodes],
      contractFingerprint: this.contract.fingerprint,
      scope: 'component-catalog' as const,
      collectedAt: new Date().toISOString(),
      freshness: 'unqualified' as const,
      nodeHealth: 'unknown' as const,
      statusNamespace: 'unqualified' as const,
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    try {
      this.#binding(binding);
      if (
        typeof expected.siteUid !== 'string' ||
        !expected.siteUid ||
        expected.siteUid.length > 1024 ||
        expected.siteUid.trim() !== expected.siteUid
      )
        throw Error('Exact expected site UID required');
      const request = this.contract.componentCatalogRequest(binding.siteName);
      const owned = async () => {
        const site = await readCeObservation(deadline, () => this.observeOwnedSite(binding, deadline));
        if (object(site.system_metadata).uid !== expected.siteUid) throw Error('Owned site UID differs');
      };
      const catalog = async () =>
        parseComponentCatalog(
          await readCeObservation(deadline, () => this.#request(request.path, { method: request.method }, deadline)),
          binding.nodes,
        );
      await owned();
      const services = await catalog(),
        finalServices = await catalog();
      if (JSON.stringify(services) !== JSON.stringify(finalServices)) throw Error('Managed service inventory changed');
      await owned();
      deadline.throwIfAborted();
      return { ...base, source: request.path, status: 'observed' as const, services };
    } catch (error) {
      if (deadline.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        services: [],
        reason:
          error instanceof CeApiError ? error.category : 'component-catalog-schema-identity-or-evidence-unverified',
      };
    }
  }
  async observeComponentStatus(binding: SiteBinding, expected: ExpectedCeComponentStatus, signal?: AbortSignal) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      nodes: [...binding.nodes],
      contractFingerprint: this.contract.fingerprint,
      scope: 'component-readiness' as const,
      collectedAt: new Date().toISOString(),
      freshness: 'unqualified' as const,
      nodeHealth: 'unknown' as const,
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    try {
      this.#binding(binding);
      validateExpectedComponentStatus(expected, binding.nodes);
      const request = this.contract.componentStatusRequest(binding.siteName, expected.vesNamespace);
      const owned = async () => {
        const site = await readCeObservation(deadline, () => this.observeOwnedSite(binding, deadline));
        if (object(site.system_metadata).uid !== expected.siteUid) throw Error('Owned site UID differs');
      };
      await owned();
      const response = await readCeObservation(deadline, () =>
        this.#request(request.path, { method: request.method }, deadline),
      );
      const components = parseComponentStatus(response, expected);
      await owned();
      deadline.throwIfAborted();
      return { ...base, source: request.path, status: 'observed' as const, readiness: 'ready' as const, components };
    } catch (error) {
      if (deadline.aborted) throw error;
      return {
        ...base,
        status: 'unknown' as const,
        readiness: 'unknown' as const,
        components: [],
        reason: error instanceof CeApiError ? error.category : 'component-schema-identity-or-evidence-unverified',
      };
    }
  }
  async observeHealth(binding: SiteBinding, signal?: AbortSignal, readOnly = false): Promise<Json> {
    this.#binding(binding);
    const source = `/api/operate/namespaces/system/sites/${binding.siteName}/vpm/debug/global/health`;
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      nodes: binding.nodes,
      contractFingerprint: this.contract.fingerprint,
      source,
      observedAt: new Date().toISOString(),
    };
    const profile = this.contract.provider(binding.owner.provider);
    const healthContract = profile.runtime && object(profile.runtime).health;
    if (
      !healthContract ||
      typeof healthContract !== 'object' ||
      Array.isArray(healthContract) ||
      object(healthContract).path !== '/api/operate/namespaces/system/sites/{site}/vpm/debug/global/health' ||
      object(healthContract).method !== 'GET' ||
      object(healthContract).operation_id !== 'ves.io.schema.operate.debug.CustomPublicAPI.HealthPublic' ||
      object(healthContract).response_schema !== 'debugHealthResponse' ||
      object(healthContract).authority !== 'f5xc' ||
      object(healthContract).semantics !== 'observational_read_only'
    )
      return { ...base, status: 'unknown', reason: 'provider-health-contract-unavailable' };
    try {
      const site = await this.observeSite(binding, signal);
      if (!readOnly) this.#owned(site, binding);
      else if (
        object(site.metadata).name !== binding.siteName ||
        object(site.metadata).namespace !== 'system' ||
        typeof object(site.system_metadata).uid !== 'string'
      )
        throw new Error('Read-only site identity differs');
      const health = await this.#request(source, {}, signal);
      const matches = binding.nodes.filter(
        (node) =>
          health.hostname === node || (typeof health.hostname === 'string' && health.hostname.startsWith(`${node}.`)),
      );
      if (
        matches.length !== 1 ||
        typeof health.state !== 'string' ||
        !['WAITING_FOR_CONFIG', 'WAITING_FOR_APPROVAL', 'PROVISIONING', 'PROVISIONED', 'FAILED', 'RESETTING'].includes(
          health.state,
        )
      )
        return { ...base, status: 'unknown', reason: 'health-identity-or-state-missing' };
      return {
        ...base,
        status: health.state === 'PROVISIONED' ? 'healthy' : 'degraded',
        representativeNode: matches[0],
        state: health.state,
        scope: 'site-global-only',
        nodeHealth: 'unknown',
        siteUid: object(site.system_metadata).uid,
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        ...base,
        status: 'unknown',
        reason: error instanceof CeApiError ? error.category : 'ownership-or-response-invalid',
      };
    }
  }
  /** Selected-node built-in VPM readiness, under lower-privilege ExecUser. The FQDN and
   * complete instance map come from a separately acquired trusted deployment binding.
   * A successful command is neither original interface freshness nor all-node acceptance.
   */
  async #readNodeHealthCommand(binding: SiteBinding, expected: ExpectedCeNodeHealthIdentity, deadline: AbortSignal) {
    this.#binding(binding);
    if (binding.owner.engine !== this.engine) throw Error('Node health owning engine differs');
    validateExpectedNodeHealthIdentity(expected, binding.nodes);
    const observeSite = this.observeOwnedSite,
      observeRegistrations = this.observeRegistrations;
    const request = this.contract.nodeHealthRequest(binding.siteName, expected.node);
    const boundary = async () => {
      if (this.observeOwnedSite !== observeSite || this.observeRegistrations !== observeRegistrations)
        throw Error('Node health observer changed');
      const site = await readCeObservation(deadline, () => observeSite.call(this, binding, deadline));
      if (object(site.system_metadata).uid !== expected.siteUid) throw Error('Node health site UID differs');
      const registration = await readCeObservation(deadline, () =>
        observeRegistrations.call(this, binding, expected.instances, deadline),
      );
      if (
        registration.status !== 'healthy' ||
        !Array.isArray(registration.nodes) ||
        registration.nodes.length !== binding.nodes.length
      )
        throw Error('Node health registrations unavailable');
      const selected = registration.nodes.filter((row) => row.node === expected.node);
      if (
        selected.length !== 1 ||
        selected[0].instanceId !== expected.instances[expected.node] ||
        selected[0].state !== 'ONLINE' ||
        typeof selected[0].registration !== 'string'
      )
        throw Error('Node health selected registration differs');
      if (this.observeOwnedSite !== observeSite || this.observeRegistrations !== observeRegistrations)
        throw Error('Node health observer changed');
      return { siteUid: expected.siteUid, nodes: registration.nodes, selected: selected[0] };
    };
    const before = await boundary();
    const commandDeadline = AbortSignal.any([deadline, AbortSignal.timeout(request.timeoutMs)]);
    const response = await readCeObservation(commandDeadline, () =>
      this.#request(
        request.path,
        { method: request.method, body: JSON.stringify(request.body) },
        commandDeadline,
        parseNodeHealthJson,
      ),
    );

    const after = await boundary();
    if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Node health registration changed');
    deadline.throwIfAborted();
    return { response, request, before };
  }
  async observeNodeHealth(binding: SiteBinding, expected: ExpectedCeNodeHealth, signal?: AbortSignal) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      node: expected.node,
      contractFingerprint: this.contract.fingerprint,
      scope: 'selected-node-vpm-readiness' as const,
      originalSampleFreshness: 'unqualified' as const,
      canSatisfyInterfaceMutationGate: false as const,
      allNodeHealthQualified: false as const,
      routingTrafficQualified: false as const,
      startedAt: new Date().toISOString(),
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    try {
      validateExpectedNodeHealth(expected, binding.nodes);
      const { response, request, before } = await this.#readNodeHealthCommand(binding, expected, deadline);
      const reading = this.contract.parseNodeHealthResponse(response, expected);
      deadline.throwIfAborted();
      return {
        ...base,
        ...reading,
        instanceId: before.selected.instanceId,
        registration: before.selected.registration,
        registrationIdentitySha256: createHash('sha256').update(JSON.stringify(before.nodes)).digest('hex'),
        source: request.path,
        outputSha256: createHash('sha256').update(String(response.output)).digest('hex'),
        completedAt: new Date().toISOString(),
      };
    } catch (error) {
      signal?.throwIfAborted();
      return {
        ...base,
        status: 'unknown' as const,
        readiness: 'unknown' as const,
        reason: error instanceof CeApiError ? error.category : 'node-health-schema-identity-or-evidence-unverified',
        completedAt: new Date().toISOString(),
      };
    }
  }
  /** Acquire the selected node's registration FQDN from its current authenticated command,
   * then verify readiness in a separate request. The route, complete registrations and site
   * UID authorize discovery; the acquired FQDN is never fabricated from cloud-provider domain.
   * The two collection intervals do not establish original interface heartbeat freshness.
   */
  async observeNodeReadiness(binding: SiteBinding, expected: ExpectedCeNodeHealthIdentity, signal?: AbortSignal) {
    signal?.throwIfAborted();
    binding = structuredClone(binding);
    expected = structuredClone(expected);
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      siteUid: expected.siteUid,
      node: expected.node,
      scope: 'selected-node-vpm-readiness' as const,
      originalSampleFreshness: 'unqualified' as const,
      canSatisfyInterfaceMutationGate: false as const,
      allNodeHealthQualified: false as const,
      routingTrafficQualified: false as const,
      startedAt: new Date().toISOString(),
    };
    const deadline = AbortSignal.any([AbortSignal.timeout(180000), ...(signal ? [signal] : [])]);
    const observer = this.observeNodeHealth,
      ownedSite = this.observeOwnedSite,
      registrations = this.observeRegistrations;
    try {
      const first = await this.#readNodeHealthCommand(binding, expected, deadline);
      const resolved = this.contract.parseNodeHealthBindingResponse(first.response, expected, binding.nodes);
      const bindingObservedAt = new Date().toISOString();
      if (
        this.observeNodeHealth !== observer ||
        this.observeOwnedSite !== ownedSite ||
        this.observeRegistrations !== registrations
      )
        throw Error('Node readiness acquisition observer changed');
      const value = await readCeObservation(deadline, () => observer.call(this, binding, resolved, deadline));
      if (
        this.observeNodeHealth !== observer ||
        this.observeOwnedSite !== ownedSite ||
        this.observeRegistrations !== registrations ||
        value.status !== 'observed' ||
        value.fqdn !== resolved.expectedFqdn ||
        value.registrationIdentitySha256 !==
          createHash('sha256').update(JSON.stringify(first.before.nodes)).digest('hex')
      )
        throw Error('Node readiness acquisition or verification identity changed');
      deadline.throwIfAborted();
      return {
        ...value,
        startedAt: base.startedAt,
        bindingObservedAt,
        bindingOutputSha256: createHash('sha256').update(String(first.response.output)).digest('hex'),
      };
    } catch (error) {
      signal?.throwIfAborted();
      return {
        ...base,
        status: 'unknown' as const,
        readiness: 'unknown' as const,
        reason: error instanceof CeApiError ? error.category : 'node-readiness-binding-or-evidence-unverified',
        completedAt: new Date().toISOString(),
      };
    }
  }
  async observeRegistrations(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    signal?: AbortSignal,
    admittedNodes: string[] = binding.nodes,
  ): Promise<Json> {
    this.#binding(binding);
    const source = `/api/register/namespaces/system/registrations_by_site/${binding.siteName}`;
    const base = {
      owner: binding.owner,
      siteName: binding.siteName,
      contractFingerprint: this.contract.fingerprint,
      source,
      observedAt: new Date().toISOString(),
    };
    try {
      if (
        !Array.isArray(admittedNodes) ||
        !admittedNodes.length ||
        admittedNodes.some((node) => !binding.nodes.includes(node) || !expectedInstances[node]) ||
        new Set(admittedNodes).size !== admittedNodes.length
      )
        throw new Error('Registration admission scope differs');
      this.#owned(await this.observeSite(binding, signal), binding);
      const response = await this.#request(source, {}, signal);
      return {
        ...base,
        ...parseRegistrationObservation(
          response,
          binding.siteName,
          admittedNodes,
          binding.nodes.length,
          expectedInstances,
        ),
      };
    } catch (error) {
      if (signal?.aborted) throw error;
      return {
        ...base,
        status: 'unknown',
        reason: error instanceof CeApiError ? error.category : 'ownership-or-response-invalid',
      };
    }
  }
  async observeReadOnlySite(siteName: string, cloudInstanceIds: string[], signal?: AbortSignal): Promise<Json> {
    if (
      !safeName.test(siteName) ||
      !Array.isArray(cloudInstanceIds) ||
      cloudInstanceIds.some((id) => !/^i-[0-9a-f]{8,21}$/.test(id)) ||
      new Set(cloudInstanceIds).size !== cloudInstanceIds.length
    )
      throw new Error('Invalid read-only site scope');
    const source = this.contract.configurationPath('aws', siteName);
    const observedAt = new Date().toISOString();
    const configuration = await this.#request(source, {}, signal);
    if (
      object(configuration.metadata).name !== siteName ||
      object(configuration.metadata).namespace !== 'system' ||
      typeof object(configuration.system_metadata).uid !== 'string'
    )
      throw new Error('Read-only site identity is unverified');
    const rawNodes = object(object(object(configuration.spec).aws).not_managed).node_list;
    if (!Array.isArray(rawNodes) || !rawNodes.length)
      return { status: 'unknown', siteName, source, observedAt, reason: 'configured-node-identities-unavailable' };
    const nodes = rawNodes.map((node) => String(object(node).hostname));
    if (nodes.some((node) => !safeName.test(node)) || new Set(nodes).size !== nodes.length)
      throw new Error('Ambiguous configured node identity');
    const binding: SiteBinding = {
      siteName,
      nodes,
      owner: {
        deploymentId: 'ce-inventory',
        engine: 'native',
        provider: 'aws',
        account: 'unknown',
        region: 'inventory',
      },
    };
    const unknown = (reason: string) => ({ status: 'unknown', reason, observedAt, siteName });
    const observation = async (path: string, parse: (value: Json) => unknown) => {
      try {
        return {
          siteName,
          siteUid: object(configuration.system_metadata).uid,
          source: path,
          observedAt: new Date().toISOString(),
          observation: parse(await this.#request(path, {}, signal)),
        };
      } catch {
        signal?.throwIfAborted();
        return { ...unknown('read-only-evidence-unavailable-or-malformed'), source: path };
      }
    };
    const health = await this.observeHealth(binding, signal, true);
    delete health.owner;
    const registrations = await observation(
      `/api/register/namespaces/system/registrations_by_site/${siteName}`,
      (response) =>
        parseRegistrationObservation(
          response,
          siteName,
          nodes,
          nodes.length,
          registrationInstanceBindings(response, siteName, nodes, cloudInstanceIds),
        ),
    );
    const routes = await observation(this.contract.bgpRoutesPath('aws', siteName), (response) =>
      parseBgpRoutes(response, nodes),
    );
    const versions = await observation(`/api/config/namespaces/system/sites/${siteName}`, (response) =>
      parseSiteUpgradeState(response, binding),
    );
    return {
      status: 'observed',
      siteName,
      siteUid: object(configuration.system_metadata).uid,
      source,
      observedAt,
      ownership: 'read-only',
      canSatisfyMutationGate: false,
      nodes,
      health,
      registrations,
      routes,
      versions,
    };
  }
  /** Idempotent DELETE of an exact initial request after its owning cloud node is retired. */
  async deleteInitialRegistration(
    binding: SiteBinding,
    identity: InitialRegistrationRetirement,
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
    expectedSiteUid?: string,
  ): Promise<{ status: 'absent' | 'pending' }> {
    binding = structuredClone(binding);
    identity = structuredClone(identity);
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'lifecycle');
    validateInitialRegistrationRetirement(binding, identity);
    const path = `/api/register/namespaces/system/registrations/${identity.name}`;
    const instances = { [identity.node]: identity.instanceId };
    const listed = () =>
      this.#request(`/api/register/namespaces/system/registrations_by_site/${binding.siteName}`, {}, signal);
    let source: Json;
    try {
      source = await this.#request(path, {}, signal);
    } catch (error) {
      if (!(error instanceof CeApiError) || error.category !== 'not-found') throw error;
      return { status: initialRegistrationLocators(await listed(), binding, instances).length ? 'pending' : 'absent' };
    }
    const ownedSite = await this.observeOwnedSite(binding, signal);
    if (!expectedSiteUid || object(ownedSite.system_metadata).uid !== expectedSiteUid)
      throw new Error('Initial registration logical site UID changed before deletion');
    const locators = initialRegistrationLocators(await listed(), binding, instances);
    if (locators.length !== 1 || locators[0].uid !== identity.uid)
      throw new Error('Initial registration deletion list and object disagree');
    const current = parseInitialRegistrationRetirement(source, binding, identity);
    if (JSON.stringify(current) !== JSON.stringify(identity))
      throw new Error('Initial registration passport changed before deletion');
    const record = { action: 'delete-initial-registration', ...identity };
    await checkpoint({ ...record, state: 'requested' });
    try {
      const deletion = this.contract.registrationDeletionRequest(identity.name);
      await this.#request(deletion.path, { method: deletion.method }, signal);
    } catch (error) {
      if (!(error instanceof CeApiError) || error.category !== 'not-found') throw error;
    }
    await checkpoint({ ...record, state: 'submitted' });
    try {
      await this.#request(path, {}, signal);
      return { status: 'pending' };
    } catch (error) {
      if (!(error instanceof CeApiError) || error.category !== 'not-found') throw error;
    }
    return { status: initialRegistrationLocators(await listed(), binding, instances).length ? 'pending' : 'absent' };
  }
  async approveRegistrations(
    binding: SiteBinding,
    expectedInstances: Record<string, string>,
    checkpoint: (record: Json) => Promise<void>,
    signal?: AbortSignal,
    admittedNodes: string[] = binding.nodes,
  ): Promise<Json> {
    binding = structuredClone(binding);
    expectedInstances = structuredClone(expectedInstances);
    admittedNodes = [...admittedNodes];
    this.#binding(binding, true);
    this.requireAwsHaBinding(binding, 'creation');
    this.requireAwsHaBinding(binding, 'lifecycle');
    const observation = await this.observeRegistrations(binding, expectedInstances, signal, admittedNodes);
    if (!Array.isArray(observation.nodes)) return observation;
    for (const value of observation.nodes) {
      const node = object(value);
      if (
        !['NEW', 'PENDING'].includes(String(node.state)) ||
        typeof node.registration !== 'string' ||
        typeof node.node !== 'string'
      )
        continue;
      this.#owned(await this.observeSite(binding, signal), binding);
      const path = `/api/register/namespaces/system/registrations/${node.registration}`;
      const source = await this.#request(path, {}, signal);
      const nested = (...paths: string[]): unknown => {
        for (const candidate of paths) {
          let current: unknown = source;
          for (const segment of candidate.split('.'))
            current = current && typeof current === 'object' ? (current as Json)[segment] : undefined;
          if (current !== undefined) return current;
        }
        return undefined;
      };
      const passport = object(nested('object.spec.gc_spec.passport', 'spec.gc_spec.passport', 'spec.passport'));
      const state = nested(
        'object.status.current_state',
        'object.status.state',
        'status.current_state',
        'status.state',
        'state',
      );
      if (passport.cluster_name !== binding.siteName) throw new Error('Registration passport belongs to another site');
      if (state !== node.state) continue;
      let registrationUid: string | undefined;
      if (state === 'PENDING') {
        const metadata = object(nested('object.metadata', 'metadata'));
        const system = object(nested('object.system_metadata', 'system_metadata'));
        const infra = object(nested('object.spec.gc_spec.infra', 'spec.gc_spec.infra', 'spec.infra'));
        const parent = nested('object.status.parent_current_state', 'status.parent_current_state');
        registrationUid = String(system.uid ?? '');
        if (
          !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(registrationUid) ||
          node.registration !== `r-${registrationUid}` ||
          node.registrationUid !== registrationUid ||
          metadata.name !== node.registration ||
          metadata.namespace !== 'system' ||
          system.creator_class !== 'prism' ||
          parent !== 'WAITING_FOR_REGISTRATION' ||
          infra.hostname !== node.node ||
          infra.instance_id !== expectedInstances[node.node] ||
          infra.instance_id !== node.instanceId ||
          infra.provider !== binding.owner.provider.toUpperCase() ||
          passport.cluster_size !== binding.nodes.length
        )
          throw new Error('Initial pending registration identity is incomplete or foreign');
        if (!this.reserveRegistrationApproval)
          return { ...observation, status: 'unknown', reason: 'registration-request-provenance-unavailable' };
      }
      const record = {
        siteName: binding.siteName,
        node: node.node,
        registration: node.registration,
        instanceId: node.instanceId,
        action: 'approve-registration',
      };
      if (this.reserveRegistrationApproval) {
        const reserved = await this.reserveRegistrationApproval(binding, {
          ...record,
          ...(registrationUid ? { registrationUid } : {}),
          initialState: state,
          passportSha256: createHash('sha256').update(JSON.stringify(passport)).digest('hex'),
        });
        if (!reserved) continue;
      }
      await checkpoint({ ...record, state: 'requested' });
      await this.#request(
        `/api/register/namespaces/system/registration/${node.registration}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({
            namespace: 'system',
            name: node.registration,
            state: 'APPROVED',
            passport: { ...passport, cluster_size: binding.nodes.length },
          }),
        },
        signal,
      );
      await checkpoint({ ...record, state: 'submitted' });
    }
    return this.observeRegistrations(binding, expectedInstances, signal, admittedNodes);
  }
}
