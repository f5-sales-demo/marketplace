import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CeDeploymentStore, type CeStorageOptions } from './deployment-store';
import { type ExpectedCeInterface, parseGeneratedInterfaceUid } from './interface-evidence';
import { retireRegistrationApprovalReservations } from './registration-approval-retirement';
import type { Smsv2KvmImageResolution } from './release-contract';
import { type CeOwner, type CeResourceMutation, CeRuntime, type SiteBinding } from './runtime';
import { type AzureRouteServerEbgpMultihopCapability, VerifiedCeContract } from './verified-contract';

export const CE_SERVICE_CHANNEL = 'xcsh:ce-platform:v2:service';
export const CE_TERRAFORM_RESOURCE_CHANNEL = 'xcsh:ce-terraform:v1:resource-mutation';
export interface CeEventBus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => void): () => void;
}
export interface CeCapabilityEvidence {
  kvmImageResolution?: Smsv2KvmImageResolution;
  contractIdentity: string;
  smsv2ContractVersion: 'v2';
  supportedProviders: Array<'aws' | 'azure'>;
  bootstrapDrivers: Array<'api'>;
  providerNetworkingProfiles: Partial<Record<'aws' | 'azure', string[]>>;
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
export interface CeStoredSiteBinding {
  schemaVersion: 2;
  tenantOrigin: string;
  contractFingerprint: string;
  siteUid: string;
  binding: SiteBinding;
  expectedInterfaces: ExpectedCeInterface[];
}
/** Qualify the current stored binding before consuming or retiring its bytes. */
export function verifyCeStoredSiteBinding(value: unknown, expected: SiteBinding): CeStoredSiteBinding {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Stored site binding is malformed');
  const record = value as CeStoredSiteBinding;
  if (
    JSON.stringify(Object.keys(record).sort()) !==
      JSON.stringify([
        'binding',
        'contractFingerprint',
        'expectedInterfaces',
        'schemaVersion',
        'siteUid',
        'tenantOrigin',
      ]) ||
    record.schemaVersion !== 2 ||
    !isDeepStrictEqual(record.binding, expected) ||
    typeof record.siteUid !== 'string' ||
    !record.siteUid ||
    typeof record.contractFingerprint !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/.test(record.contractFingerprint) ||
    !Array.isArray(record.expectedInterfaces)
  )
    throw Error('Stored site binding is malformed or foreign');
  let origin: URL;
  try {
    origin = new URL(record.tenantOrigin);
  } catch {
    throw Error('Stored site binding origin is malformed');
  }
  if (origin.protocol !== 'https:' || origin.origin !== record.tenantOrigin || origin.username || origin.password)
    throw Error('Stored site binding origin is malformed');
  const identities = new Set<string>(),
    uids = new Set<string>(),
    names = new Set<string>();
  for (const row of record.expectedInterfaces) {
    if (
      !row ||
      typeof row !== 'object' ||
      !expected.nodes.includes(row.node) ||
      !['slo', 'sli', 'data'].includes(row.role) ||
      typeof row.mac !== 'string' ||
      !/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(row.mac) ||
      (row.device !== undefined &&
        (typeof row.device !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(row.device)))
    )
      throw Error('Stored interface binding is malformed or foreign');
    const identity = `${row.node}/${row.role}/${row.mac.toLowerCase()}`;
    if (identities.has(identity)) throw Error('Duplicate stored interface binding');
    identities.add(identity);
    if (row.interfaceUid !== undefined) {
      parseGeneratedInterfaceUid(row.interfaceUid);
      if (uids.has(row.interfaceUid.toLowerCase())) throw Error('Duplicate stored interface UID');
      uids.add(row.interfaceUid.toLowerCase());
    }
    if (row.interfaceName !== undefined) {
      if (
        typeof row.interfaceName !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(row.interfaceName) ||
        names.has(row.interfaceName)
      )
        throw Error('Malformed or duplicate stored interface name');
      names.add(row.interfaceName);
    }
  }
  return record;
}
export interface CePlatformService {
  providerEnvironment?(contextName?: string): Promise<Record<string, string>>;
  storage(owner: CeOwner, options?: CeStorageOptions): Promise<CeDeploymentStore>;
  siteBinding?(siteName: string, contextName?: string): Promise<CeStoredSiteBinding>;
  capabilities(contextName?: string): Promise<CeCapabilityEvidence>;
  runtime(engine: 'native' | 'terraform', contextName?: string): Promise<CeRuntime>;
}
export type PublishedCeContractLoader = () => Promise<VerifiedCeContract>;
export class CeContextFailure extends Error {
  readonly category = 'context';
}
function credentials(url: string, credential: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new CeContextFailure('Invalid F5 context URL');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
    throw new CeContextFailure('F5 context must use credential-free HTTPS');
  return { url, credential };
}
async function context(
  env: Record<string, string | undefined>,
  contextName?: string,
): Promise<{ url: string; credential: string }> {
  if (contextName) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(contextName)) throw new CeContextFailure('Invalid F5 context name');
    const directory = join(env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'xcsh', 'contexts');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(await readFile(join(directory, `${contextName}.json`), 'utf8'));
    } catch {
      throw new CeContextFailure('F5 context is unavailable');
    }
    if (typeof parsed.apiUrl !== 'string' || typeof parsed.apiToken !== 'string' || !parsed.apiToken)
      throw new CeContextFailure('F5 context has no supported API credential');
    return credentials(parsed.apiUrl, parsed.apiToken);
  }
  const url = env.XCSH_API_URL;
  const credential = env.XCSH_API_TOKEN;
  if (!url || !credential) throw new CeContextFailure('Select an F5 context or provide its scoped API environment');
  return credentials(url, credential);
}
function mergeInterfaceBindings(
  incoming: ExpectedCeInterface[],
  previous: ExpectedCeInterface[],
): ExpectedCeInterface[] {
  const uids = new Set<string>();
  const names = new Set<string>();
  return incoming.map((row) => {
    const matches = previous.filter(
      (old) => old.node === row.node && old.role === row.role && old.mac.toLowerCase() === row.mac.toLowerCase(),
    );
    if (matches.length > 1) throw Error('Ambiguous stored interface identity');
    const old = matches[0];
    const interfaceUid = row.interfaceUid === undefined ? old?.interfaceUid : row.interfaceUid;
    const interfaceName = row.interfaceName === undefined ? old?.interfaceName : row.interfaceName;
    if (interfaceUid !== undefined) {
      parseGeneratedInterfaceUid(interfaceUid);
      if (old?.interfaceUid !== undefined && interfaceUid !== old.interfaceUid)
        throw Error('Stored generated interface UID changed');
      if (uids.has(interfaceUid.toLowerCase())) throw Error('Duplicate stored generated interface UID');
      uids.add(interfaceUid.toLowerCase());
    }
    if (interfaceName !== undefined) {
      if (
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(interfaceName) ||
        (old?.interfaceName !== undefined && interfaceName !== old.interfaceName) ||
        names.has(interfaceName)
      )
        throw Error('Stored generated interface name changed or is duplicated');
      names.add(interfaceName);
    }
    return {
      ...row,
      ...(interfaceUid !== undefined ? { interfaceUid } : {}),
      ...(interfaceName !== undefined ? { interfaceName } : {}),
    };
  });
}

export function createCePlatformService(
  env: Record<string, string | undefined> | (() => Record<string, string | undefined>) = process.env,
  loadPublishedContract: PublishedCeContractLoader = () => VerifiedCeContract.published(),
  resourceMutation?: (contextName: string | undefined, tenantOrigin: string) => CeResourceMutation,
): CePlatformService {
  const environment = () => (typeof env === 'function' ? env() : env);
  let loaded: Promise<VerifiedCeContract> | undefined;
  const contract = () => {
    if (!loaded)
      loaded = loadPublishedContract().catch((error) => {
        loaded = undefined;
        throw error;
      });
    return loaded;
  };
  const root = () =>
    environment().XCSH_CE_DEPLOYMENTS_DIR ??
    join(environment().XDG_STATE_HOME ?? join(homedir(), '.local', 'state'), 'xcsh', 'ce-deployments');
  const storage = (owner: CeOwner, options?: CeStorageOptions) => CeDeploymentStore.open(root(), owner, options);
  return {
    async providerEnvironment(contextName) {
      const credentials = await context(environment(), contextName);
      return { XCSH_API_URL: credentials.url, XCSH_API_TOKEN: credentials.credential };
    },
    storage,
    async siteBinding(siteName, contextName) {
      if (!/^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(siteName)) throw new Error('Invalid site identity');
      const origin = new URL((await context(environment(), contextName)).url).origin;
      const records: CeStoredSiteBinding[] = [];
      for (const item of await readdir(root(), { withFileTypes: true })) {
        if (!item.isDirectory() || !/^[a-f0-9]{64}$/.test(item.name)) continue;
        const manifest = JSON.parse(await readFile(join(root(), item.name, 'owner.json'), 'utf8'));
        const store = await storage(manifest.owner, { readOnly: true });
        if (store.directory !== join(root(), item.name)) throw new Error('Stored owner directory differs');
        let record: CeStoredSiteBinding;
        try {
          record = (await store.read(`site-binding-${siteName}.json`)) as CeStoredSiteBinding;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
          throw error;
        }
        if (
          record.schemaVersion !== 2 ||
          record.binding.siteName !== siteName ||
          JSON.stringify(record.binding.owner) !== JSON.stringify(store.owner) ||
          !record.siteUid ||
          !Array.isArray(record.expectedInterfaces)
        )
          throw new Error('Stored site binding is malformed');
        verifyCeStoredSiteBinding(record, record.binding);
        if (record.tenantOrigin === origin) records.push(record);
      }
      if (records.length !== 1) throw new Error('Site binding is missing or ambiguous');
      return records[0];
    },
    async capabilities(contextName) {
      const credentials = await context(environment(), contextName);
      const artifact = await contract();
      const origin = new URL(credentials.url).origin;
      if (!origin.startsWith('https://')) throw new Error('F5 context must use HTTPS');
      const aws = artifact.provider('aws');
      const capabilities = aws.capabilities as Record<string, unknown>;
      const azureRouteServerEbgpMultihop = artifact.azureRouteServerEbgpMultihop();
      return {
        contractIdentity: 'f5xc-smsv2-api/v1@12.3.0',
        smsv2ContractVersion: 'v2',
        supportedProviders: ['aws', 'azure'],
        bootstrapDrivers: ['api'],
        ...(artifact.kvmImageResolution ? { kvmImageResolution: structuredClone(artifact.kvmImageResolution) } : {}),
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
      const credentials = await context(environment(), contextName);
      const artifact = await contract();
      return new CeRuntime(
        artifact,
        engine,
        credentials.url,
        credentials.credential,
        fetch,
        engine === 'terraform' ? resourceMutation?.(contextName, new URL(credentials.url).origin) : undefined,
        async (binding, siteUid, expected) => {
          const store = await storage(binding.owner);
          const name = `site-binding-${binding.siteName}.json`;
          let prior: CeStoredSiteBinding | undefined;
          try {
            prior = (await store.read(name)) as CeStoredSiteBinding;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          const retained =
            prior?.schemaVersion === 2 &&
            prior.siteUid === siteUid &&
            /^sha256:[a-f0-9]{64}$/.test(prior.contractFingerprint) &&
            prior.tenantOrigin === new URL(credentials.url).origin
              ? prior.expectedInterfaces
              : [];
          await store.write(name, {
            schemaVersion: 2,
            tenantOrigin: new URL(credentials.url).origin,
            contractFingerprint: artifact.fingerprint,
            siteUid,
            binding: structuredClone(binding),
            expectedInterfaces: mergeInterfaceBindings(expected ?? retained, retained),
          } satisfies CeStoredSiteBinding);
        },
        async (binding, identity) => {
          const store = await storage(binding.owner);
          const reservation = {
            schemaVersion: 1,
            owner: structuredClone(binding.owner),
            tenantOrigin: new URL(credentials.url).origin,
            contractFingerprint: artifact.fingerprint,
            identity: structuredClone(identity),
          };
          const key = createHash('sha256').update(String(identity.registration)).digest('hex');
          return store.reserve(`registration-approval-${key}.json`, reservation);
        },
        async (binding, verifyAbsent, signal) => {
          await retireRegistrationApprovalReservations(
            await storage(binding.owner),
            binding,
            { tenantOrigin: new URL(credentials.url).origin, contractFingerprint: artifact.fingerprint },
            verifyAbsent,
            signal,
          );
        },
      );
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

export function requestCePlatformService(
  bus: Pick<CeEventBus, 'emit'> | undefined,
  signal?: AbortSignal,
): Promise<CePlatformService> {
  if (!bus || typeof bus.emit !== 'function')
    return Promise.reject(new Error('Platform CE v2 service is required and not loaded'));
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('CE operation cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      reject(new Error('Platform CE v2 service is required and not loaded'));
    }, 5000);
    signal?.addEventListener('abort', abort, { once: true });
    bus.emit(CE_SERVICE_CHANNEL, {
      version: 2,
      resolve: (service: CePlatformService) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        resolve(service);
      },
    });
  });
}

export function requestTerraformResourceMutation(
  bus: Pick<CeEventBus, 'emit'>,
  contextName?: string,
  tenantOrigin?: string,
): CeResourceMutation {
  return (owner, path, init, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const timeout = AbortSignal.timeout(15 * 60000);
      const operationSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const abort = () => {
        clearTimeout(timer);
        reject(operationSignal.reason ?? new Error('Terraform resource mutation cancelled'));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', abort);
        reject(new Error('Terraform resource mutation outcome is unknown'));
      }, 15 * 60000);
      signal?.addEventListener('abort', abort, { once: true });
      const finish = (result: Record<string, unknown> | Error) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
      bus.emit(CE_TERRAFORM_RESOURCE_CHANNEL, {
        owner,
        path,
        init,
        contextName,
        tenantOrigin,
        signal: operationSignal,
        resolve: finish,
        reject: finish,
      });
    });
}
