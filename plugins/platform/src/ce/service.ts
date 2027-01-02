import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveGcpContract } from '../../../gcloud/src/ce/contract';
import { fingerprint } from '../../../gcloud/src/ce/discovery';
import type { GcpCeIntent } from '../../../gcloud/src/ce/types';
import type { CeDeploymentStore } from './deployment-store';
import { openCeDeploymentStore } from './deployment-store-root';
import { type GcpBootstrapEvidenceSource, originalGcpBootstrapSource } from './gcp-bootstrap-evidence';
import { type GcpBootstrapObservationOpener, openOriginalGcpBootstrapObservation } from './gcp-bootstrap-observation';
import { createGcpLifecycleHttpPort } from './gcp-http';
import { GcpPlatformLifecycle } from './gcp-lifecycle';
import { createGcpPlatformObservations, type GcpPlatformObservations } from './gcp-observation';
import { acquireProcessLock } from './process-lock';
import { type CeOwner, CeRuntime } from './runtime';
import { type AzureRouteServerEbgpMultihopCapability, VerifiedCeContract } from './verified-contract';

export const CE_SERVICE_CHANNEL = 'xcsh:ce-platform:v2:service';
export interface CeEventBus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => void): () => void;
}
export interface CeCapabilityEvidence {
  contractIdentity: string;
  smsv2ContractVersion: 'v2';
  supportedProviders: Array<'aws' | 'azure' | 'gcp'>;
  bootstrapDrivers: Array<'api'>;
  providerNetworkingProfiles: Partial<Record<'aws' | 'azure' | 'gcp', string[]>>;
  gcpCe: { availability: 'unavailable'; reason: 'gcp_runtime_not_qualified' };
  awsSmsv2TgwConnect: { supported: boolean; schemaVersion: string | null };
  azureRouteServerEbgpMultihop: AzureRouteServerEbgpMultihopCapability;
  source: 'verified-api-contract';
  contractFingerprint: string;
  contractCommit: string;
  publication: 'published-release';
  tenantOrigin: string;
  platformContext?: string;
  liveAcceptance: 'not-established';
}
export interface CePlatformService {
  /** Optional for historical services; new consumers require the issuing module verifier. */
  gcpBootstrapSource?(): GcpBootstrapEvidenceSource;
  /** Original GET body issuance remains inside the owning Platform module. */
  gcpBootstrapObservation?: GcpBootstrapObservationOpener;
  storage(owner: CeOwner): Promise<CeDeploymentStore>;
  capabilities(contextName?: string): Promise<CeCapabilityEvidence>;
  runtime(engine: 'native' | 'terraform', contextName?: string): Promise<CeRuntime>;
  gcpObservations?(owner: CeOwner, contextName: string, signal?: AbortSignal): Promise<GcpPlatformObservations>;
  gcpLifecycle?(owner: CeOwner, contextName: string, signal?: AbortSignal): Promise<GcpPlatformLifecycle>;
}
export type PublishedCeContractLoader = () => Promise<VerifiedCeContract>;
async function context(
  env: Record<string, string | undefined>,
  contextName?: string,
): Promise<{ url: string; credential: string }> {
  if (contextName && env.XCSH_LOGIN_PROFILE !== undefined) {
    if (env.XCSH_LOGIN_PROFILE !== contextName) throw new Error('Requested F5 login profile is not active');
    const { XCSH_API_URL: url, XCSH_API_TOKEN: credential } = env;
    if (!url || !credential) throw new Error('Active F5 login profile has no supported API credential');
    const endpoint = new URL(url);
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.pathname !== '/'
    ) {
      throw new Error('Named CE operations require a direct F5 tenant origin');
    }
    return { url, credential };
  }
  if (contextName) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(contextName)) throw new Error('Invalid F5 context name');
    const directory = join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'xcsh', 'contexts');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(await readFile(join(directory, `${contextName}.json`), 'utf8'));
    } catch {
      throw new Error('F5 context is unavailable');
    }
    if (typeof parsed.apiUrl !== 'string' || typeof parsed.apiToken !== 'string' || !parsed.apiToken)
      throw new Error('F5 context has no supported API credential');
    return { url: parsed.apiUrl, credential: parsed.apiToken };
  }
  const url = env.XCSH_API_URL;
  const credential = env.XCSH_API_TOKEN;
  if (!url || !credential) throw new Error('Select an F5 context or provide its scoped API environment');
  return { url, credential };
}
export function createCePlatformService(
  env: Record<string, string | undefined> = process.env,
  loadPublishedContract: PublishedCeContractLoader = () => VerifiedCeContract.published(),
): CePlatformService {
  let loaded: Promise<VerifiedCeContract> | undefined;
  const contract = () => {
    if (!loaded) loaded = loadPublishedContract();
    return loaded;
  };
  return {
    gcpBootstrapSource: () => originalGcpBootstrapSource,
    async gcpBootstrapObservation(originalOwner, contextName, input) {
      const owner = Object.freeze(structuredClone(originalOwner)),
        expected = Object.freeze({ origin: input.origin, credentialSha256: input.credentialSha256 }),
        targets = Object.freeze(input.targets.map((target) => Object.freeze({ ...target }))),
        assertOriginal = input.assertOriginal;
      if (
        owner.provider !== 'gcp' ||
        owner.engine !== 'terraform' ||
        !/^[a-f0-9]{64}$/.test(expected.credentialSha256) ||
        typeof assertOriginal !== 'function'
      )
        throw new Error('Original Terraform bootstrap observation scope required');
      await assertOriginal();
      const store = await openCeDeploymentStore(env, owner);
      const saved = (await store.read('gcp-terraform-input-identity.json')) as {
        intent: { project: string; region: string; deploymentName: string; engine: string; platformContext: string };
        intentFingerprint: string;
        platformContext: string;
      };
      if (
        !saved.intent ||
        saved.intentFingerprint !== fingerprint(saved.intent) ||
        saved.platformContext !== contextName ||
        saved.intent.platformContext !== contextName ||
        saved.intent.project !== owner.account ||
        saved.intent.region !== owner.region ||
        saved.intent.deploymentName !== owner.deploymentId ||
        saved.intent.engine !== owner.engine
      )
        throw new Error('Original persisted bootstrap observation intent differs');
      const savedHash = fingerprint(saved);
      const credentials = await context(env, contextName);
      const guard = async () => {
        await assertOriginal();
        await store.verify();
        if (fingerprint(await store.read('gcp-terraform-input-identity.json')) !== savedHash)
          throw new Error('Original bootstrap observation intent changed');
        const current = await context(env, contextName);
        if (
          new URL(current.url).origin !== expected.origin ||
          createHash('sha256').update(current.credential).digest('hex') !== expected.credentialSha256
        )
          throw new Error('Original selected bootstrap observation credential differs');
        await assertOriginal();
      };
      await guard();
      return openOriginalGcpBootstrapObservation({
        store,
        origin: expected.origin,
        credential: credentials.credential,
        targets,
        assertOriginal: guard,
      });
    },

    async gcpLifecycle(owner, contextName, signal) {
      if (owner.provider !== 'gcp' || owner.engine !== 'native')
        throw new Error('Native GCP lifecycle ownership required');
      const store = await openCeDeploymentStore(env, owner);
      const saved = (await store.read('gcp-deployment-intent.json')) as {
        intent?: GcpCeIntent;
        intentFingerprint?: string;
        platformContext?: string;
      };
      if (
        !saved.intent ||
        saved.intentFingerprint !== fingerprint(saved.intent) ||
        saved.platformContext !== contextName ||
        saved.intent.platformContext !== contextName ||
        saved.intent.project !== owner.account ||
        saved.intent.region !== owner.region ||
        saved.intent.deploymentName !== owner.deploymentId ||
        saved.intent.engine !== 'native'
      )
        throw new Error('Persisted GCP lifecycle intent differs');
      const credentials = await context(env, contextName),
        artifact = await resolveGcpContract(undefined, signal);
      const privateStore = {
        read: (name: string) => store.read(name),
        write: (name: string, value: unknown) => store.write(name, value),
        exclusive: async <T>(fn: () => Promise<T>) => {
          const release = await acquireProcessLock(join(store.directory, '.gcp-lifecycle-lock'));
          try {
            return await fn();
          } finally {
            await release();
          }
        },
      };
      return new GcpPlatformLifecycle(
        privateStore,
        saved.intent,
        artifact,
        createGcpLifecycleHttpPort(credentials.url, credentials.credential),
      );
    },
    async gcpObservations(owner, contextName, signal) {
      const credentials = await context(env, contextName);
      const artifact = await resolveGcpContract(undefined, signal);
      const store = await openCeDeploymentStore(env, owner);
      return createGcpPlatformObservations(
        store,
        contextName,
        credentials.url,
        credentials.credential,
        artifact,
        undefined,
        () => context(env, contextName),
      );
    },
    storage(owner) {
      return openCeDeploymentStore(env, owner);
    },
    async capabilities(contextName) {
      const credentials = await context(env, contextName);
      const artifact = await contract();
      const origin = new URL(credentials.url).origin;
      if (!origin.startsWith('https://')) throw new Error('F5 context must use HTTPS');
      const aws = artifact.provider('aws');
      const capabilities = aws.capabilities as Record<string, unknown>;
      const azureRouteServerEbgpMultihop = artifact.azureRouteServerEbgpMultihop();
      return {
        contractIdentity: 'f5xc-smsv2-api/v1@7.0.1',
        smsv2ContractVersion: 'v2',
        supportedProviders: ['aws', 'azure'],
        bootstrapDrivers: ['api'],
        gcpCe: { availability: 'unavailable', reason: 'gcp_runtime_not_qualified' },
        providerNetworkingProfiles: {
          aws: ['direct-eni', 'nlb-ingress', 'tgw-static', 'tgw-connect'],
          azure: ['direct-nic', 'load-balancer-ingress', 'route-server-bgp'],
        },
        awsSmsv2TgwConnect: {
          supported: capabilities.tgw_connect === 'available',
          schemaVersion: 'f5xc-smsv2-aws-tgw-telemetry/v2',
        },
        azureRouteServerEbgpMultihop,
        source: 'verified-api-contract',
        contractFingerprint: artifact.fingerprint,
        contractCommit: artifact.commit,
        publication: artifact.publication,
        tenantOrigin: origin,
        ...(contextName ? { platformContext: contextName } : {}),
        liveAcceptance: 'not-established',
      };
    },
    async runtime(engine, contextName) {
      const credentials = await context(env, contextName);
      const artifact = await contract();
      return new CeRuntime(artifact, engine, credentials.url, credentials.credential);
    },
  };
}
export function registerCePlatformService(bus: CeEventBus, service: CePlatformService): () => void {
  return bus.on(CE_SERVICE_CHANNEL, (data) => {
    if (!data || typeof data !== 'object') return;
    const request = data as { version?: unknown; resolve?: unknown };
    if (request.version === 2 && typeof request.resolve === 'function') request.resolve(service);
  });
}
