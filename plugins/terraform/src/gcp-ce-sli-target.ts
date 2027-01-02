import { isIP } from 'node:net';
import { dirname, join } from 'node:path';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import { assertGcpTerraformObserverScope, gcpTerraformObserverIdentity } from '../../gcloud/src/ce/observer-scope';
import type { GcpCeIntent } from '../../gcloud/src/ce/types';
import { decodeEvidenceObject } from './evidence-json';
import {
  assertOriginalQualifiedGcpObserverClientsContext,
  type QualifiedOriginalGcpObserverClients,
} from './gcp-observer-qualified-clients';
import { assertOriginalVerifiedGcpObserverPeerContext } from './gcp-observer-ssh-peer';
import {
  assertOriginalGcpVmCaptureCallback,
  type OriginalGcpSerialSource,
  readOriginalEarlyGcpSerialSource,
  readOriginalEarlyGcpVmEvidence,
  readOriginalFinalGcpSerialSourceWithVmCheck,
  readOriginalFinalGcpVmEvidence,
} from './gcp-vm-evidence';
import {
  assertOriginalApplyCallback,
  assertOriginalApplyLifetime,
  type OriginalApplyCallbackContext,
} from './installed-apply-controller';
import { readOwnedInstalledInput } from './installed-runtime';
import { assertSameOriginalInput } from './original-input-monitor';
import { prepareOriginalInputs, sharePendingOriginalRead } from './original-input-pair';

export interface OriginalGcpCeSliTarget {
  readonly schemaVersion: 1;
  readonly kind: 'original-gcp-ce-sli-target-reference';
}
interface TargetView {
  readonly callback: OriginalApplyCallbackContext;
  readonly project: string;
  readonly zone: string;
  readonly nodeName: string;
  readonly instanceId: string;
  readonly interfaceIndex: 1;
  readonly role: 'sli';
  readonly address: string;
  readonly network: string;
  readonly subnet: string;
  readonly sshTrustQualified: false;
}
type VmView = Awaited<ReturnType<typeof readOriginalEarlyGcpVmEvidence | typeof readOriginalFinalGcpVmEvidence>>;
interface TargetSerialView {
  readonly target: Readonly<TargetView>;
  readonly serial: OriginalGcpSerialSource;
}
const origins = new WeakMap<
  OriginalGcpCeSliTarget,
  {
    readonly callback: OriginalApplyCallbackContext;
    read(): Promise<Readonly<TargetView>>;
    readWithSerial(serial: unknown): Promise<TargetSerialView>;
  }
>();
export async function readOriginalGcpCeSliTarget(value: unknown) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpCeSliTarget) : undefined;
  if (!origin) throw new Error('Original CE SLI target required');
  return origin.read();
}
export async function assertOriginalGcpCeSliTargetContext(value: unknown, callback: OriginalApplyCallbackContext) {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpCeSliTarget) : undefined;
  if (!origin || origin.callback !== callback) throw new Error('Original CE SLI target and actual callback required');
  return origin.read();
}
/** Read the paired target and serial within their exact original VM and callback. */
export async function readOriginalGcpCeSliTargetAndSerial(
  value: unknown,
  serial: unknown,
  callback: OriginalApplyCallbackContext,
): Promise<TargetSerialView> {
  const origin = value && typeof value === 'object' ? origins.get(value as OriginalGcpCeSliTarget) : undefined;
  if (!origin || origin.callback !== callback) throw new Error('Original CE SLI target serial context required');
  return origin.readWithSerial(serial);
}
export async function readOriginalGcpCeSliSerialSource(
  value: unknown,
  serial: unknown,
  callback: OriginalApplyCallbackContext,
) {
  return (await readOriginalGcpCeSliTargetAndSerial(value, serial, callback)).serial;
}
/** Resolve the supported reviewed SLI mapping against the original VM/NIC
 * issuer. An address or receipt supplied by a caller cannot mint this target.
 * This binding grants neither SSH trust nor execution authorization. */
export async function openOriginalGcpCeSliTarget(vm: unknown, callback: OriginalApplyCallbackContext) {
  const readIntent = async () => {
    const binding = callback.original.inputs['workspace:gcp-terraform-input-identity.json'];
    if (
      !binding ||
      binding.path !== join(dirname(callback.original.executionDirectory), 'gcp-terraform-input-identity.json')
    )
      throw new Error('Original reviewed CE intent binding required');
    const input = await readOwnedInstalledInput(binding.path);
    assertSameOriginalInput(binding, input.binding);
    return input.bytes;
  };
  const project = async (original: VmView): Promise<Readonly<TargetView>> => {
    const saved = decodeEvidenceObject(await readIntent()),
      intent = saved.intent as GcpCeIntent;
    const owner = callback.original.owner;
    if (
      intent?.schemaVersion !== 2 ||
      !intent.observer ||
      !intent.initialAccess ||
      saved.intentFingerprint !== fingerprint(intent) ||
      saved.platformContext !== intent.platformContext ||
      intent.engine !== 'terraform' ||
      intent.operation !== 'deploy' ||
      intent.project !== owner.account ||
      intent.region !== owner.region ||
      intent.deploymentName !== owner.deploymentId ||
      original.project !== owner.account
    )
      throw new Error('Original reviewed observer/CE deployment scope differs');
    assertGcpTerraformObserverScope(intent.observer, intent);
    const declared = intent.sites
      .flatMap((site) => site.nodes)
      .filter((node) => node.name === original.nodeName && node.zone === original.zone);
    const observer = gcpTerraformObserverIdentity(intent);
    if (declared.length !== 1 || original.interfaces.length !== 2)
      throw new Error('Original CE node and two-interface mapping required');
    const inside = declared[0].interfaces[1],
      nic = original.interfaces[1];
    const network = `projects/${intent.project}/global/networks/${inside.network}`;
    const subnet = `projects/${intent.project}/regions/${intent.region}/subnetworks/${inside.subnet}`;
    if (
      inside.index !== 1 ||
      inside.role !== 'sli' ||
      nic.index !== 1 ||
      nic.name !== 'nic1' ||
      nic.network !== network ||
      nic.subnetwork !== subnet ||
      isIP(nic.address) !== 4 ||
      observer.network !== inside.network ||
      observer.subnet !== inside.subnet
    )
      throw new Error('Original reviewed CE SLI/observer network join differs');
    return Object.freeze({
      callback,
      project: original.project,
      zone: original.zone,
      nodeName: original.nodeName,
      instanceId: original.instanceId,
      interfaceIndex: 1,
      role: 'sli',
      address: nic.address,
      network,
      subnet,
      sshTrustQualified: false,
    });
  };
  const readTarget = async () => {
    const current = await project(
      callback.phase === 'after'
        ? await readOriginalFinalGcpVmEvidence(vm, callback)
        : await readOriginalEarlyGcpVmEvidence(vm, callback),
    );
    await assertOriginalGcpVmCaptureCallback(vm, callback);
    await readIntent();
    return current;
  };
  const original = await readTarget();
  let retired = false;
  const verify = async (readCurrent: () => Promise<Readonly<TargetView>>) => {
    if (retired) throw new Error('Original CE SLI target retired');
    try {
      const current = await readCurrent();
      for (const name of ['project', 'zone', 'nodeName', 'instanceId', 'address', 'network', 'subnet'] as const)
        if (current[name] !== original[name]) throw new Error('Original CE SLI target identity changed');
      return original;
    } catch (error) {
      retired = true;
      throw error;
    }
  };
  const read = sharePendingOriginalRead(() => verify(readTarget));
  const verifySerial = async (serial: unknown): Promise<TargetSerialView> => {
    if (callback.phase === 'before') {
      const target = await read();
      const source = await readOriginalEarlyGcpSerialSource(vm, serial);
      await read();
      return Object.freeze({ target, serial: source });
    }
    const source = await readOriginalFinalGcpSerialSourceWithVmCheck(vm, serial, callback, async (current) => {
      await verify(async () => {
        const target = await project(current);
        await readIntent();
        return target;
      });
    });
    return Object.freeze({ target: original, serial: source });
  };
  const pendingSerials = new WeakMap<object, Promise<TargetSerialView>>();
  const ref: OriginalGcpCeSliTarget = Object.freeze({ schemaVersion: 1, kind: 'original-gcp-ce-sli-target-reference' });
  origins.set(ref, {
    callback,
    read,
    async readWithSerial(serial) {
      if (retired) throw new Error('Original CE SLI target retired');
      if (!serial || typeof serial !== 'object') return verifySerial(serial);
      let pending = pendingSerials.get(serial);
      if (!pending) {
        pending = verifySerial(serial).finally(() => pendingSerials.delete(serial));
        pendingSerials.set(serial, pending);
      }
      return pending;
    },
  });
  await read();
  return ref;
}

export interface OriginalQualifiedGcpCeObserverScanContext {
  readonly schemaVersion: 1;
  readonly kind: 'original-qualified-gcp-ce-observer-scan-context-reference';
}
interface QualifiedScanView {
  readonly callback: OriginalApplyCallbackContext;
  readonly target: Readonly<TargetView>;
  readonly targetReference: unknown;
  readonly observerCommand: unknown;
  readonly observerPeer: unknown;
  readonly verifiedPeer: Awaited<ReturnType<typeof assertOriginalVerifiedGcpObserverPeerContext>>;
  readonly observerInstanceId: string;
  readonly clients: Readonly<QualifiedOriginalGcpObserverClients>;
  readonly abiSchemaVersion: 1 | 2;
  readonly guestClientQualified: true;
  readonly sshTrustQualified: false;
}
const qualifiedScans = new WeakMap<
  OriginalQualifiedGcpCeObserverScanContext,
  {
    readonly callback: OriginalApplyCallbackContext;
    inspect(): Readonly<QualifiedScanView>;
    read(): Promise<Readonly<QualifiedScanView>>;
  }
>();
export async function readOriginalQualifiedGcpCeObserverScanContext(value: unknown) {
  const origin =
    value && typeof value === 'object'
      ? qualifiedScans.get(value as OriginalQualifiedGcpCeObserverScanContext)
      : undefined;
  if (!origin) throw new Error('Original qualified CE observer scan context required');
  return origin.read();
}
export async function assertOriginalQualifiedGcpCeObserverScanContext(
  value: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const origin =
    value && typeof value === 'object'
      ? qualifiedScans.get(value as OriginalQualifiedGcpCeObserverScanContext)
      : undefined;
  if (!origin || origin.callback !== callback)
    throw new Error('Original qualified CE observer context and actual callback required');
  return origin.read();
}
/** Setup may inspect immutable issued metadata. Command admission still
 * requires a full current read of both original sources. */
export function inspectOriginalQualifiedGcpCeObserverScanContext(
  value: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const origin =
    value && typeof value === 'object'
      ? qualifiedScans.get(value as OriginalQualifiedGcpCeObserverScanContext)
      : undefined;
  if (!origin || origin.callback !== callback)
    throw new Error('Original qualified CE observer context and actual callback required');
  return origin.inspect();
}
/** Only the same original CE target, authenticated peer and native-qualified
 * client reference may prepare the observer-assisted wire scan. CE host trust
 * remains unqualified until its independent original serial/wire join passes. */
export async function bindOriginalQualifiedGcpCeObserverScanContext(
  target: unknown,
  clients: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const readSources = async () => {
    const sources = await prepareOriginalInputs(
      () => assertOriginalGcpCeSliTargetContext(target, callback),
      () => assertOriginalQualifiedGcpObserverClientsContext(clients, callback),
      'Original CE and qualified observer scan inputs failed',
    );
    if (callback.phase === 'before') await assertOriginalApplyLifetime(callback);
    else await assertOriginalApplyCallback(callback);
    return sources;
  };
  const [originalTarget, originalClients] = await readSources();
  const originalPeer = originalClients.verifiedPeer;
  if (
    originalTarget.instanceId === originalPeer.peer.instanceId ||
    originalClients.clients.instanceId !== originalPeer.peer.instanceId ||
    originalClients.clients.guestClientQualified !== true
  )
    throw new Error('Original qualified observer and distinct CE VM required');
  let retired = false;
  const view = Object.freeze({
    callback,
    target: originalTarget,
    targetReference: target,
    observerCommand: originalPeer.command,
    observerPeer: originalClients.peer,
    verifiedPeer: originalPeer,
    observerInstanceId: originalPeer.peer.instanceId,
    clients: originalClients.clients,
    abiSchemaVersion: originalClients.abiSchemaVersion,
    guestClientQualified: true,
    sshTrustQualified: false,
  } satisfies QualifiedScanView);
  const inspect = () => {
    if (retired) throw new Error('Original qualified CE observer scan context retired');
    return view;
  };
  const read = sharePendingOriginalRead(async (): Promise<Readonly<QualifiedScanView>> => {
    if (retired) throw new Error('Original qualified CE observer scan context retired');
    try {
      const [currentTarget, currentClients] = await readSources();
      const currentPeer = currentClients.verifiedPeer;
      if (
        currentTarget !== originalTarget ||
        currentClients.peer !== originalClients.peer ||
        currentClients.abiSchemaVersion !== originalClients.abiSchemaVersion ||
        currentClients.clients.receiptSha256 !== originalClients.clients.receiptSha256 ||
        currentPeer.command !== originalPeer.command ||
        currentPeer.peer.instanceId !== originalPeer.peer.instanceId
      )
        throw new Error('Original qualified CE/observer/client binding changed');
      return Object.freeze({ ...view, verifiedPeer: currentPeer, clients: currentClients.clients });
    } catch (error) {
      retired = true;
      throw error;
    }
  });
  const ref: OriginalQualifiedGcpCeObserverScanContext = Object.freeze({
    schemaVersion: 1,
    kind: 'original-qualified-gcp-ce-observer-scan-context-reference',
  });
  qualifiedScans.set(ref, { callback, inspect, read });
  return ref;
}
export interface OriginalGcpCeObserverScanContext {
  readonly schemaVersion: 1;
  readonly kind: 'original-gcp-ce-observer-scan-context-reference';
}
type ScanView = Readonly<{
  callback: OriginalApplyCallbackContext;
  target: Readonly<TargetView>;
  observerCommand: unknown;
  observerInstanceId: string;
  guestClientQualified: false;
  sshTrustQualified: false;
}>;
const scans = new WeakMap<OriginalGcpCeObserverScanContext, () => Promise<ScanView>>();
export async function readOriginalGcpCeObserverScanContext(value: unknown) {
  const read = value && typeof value === 'object' ? scans.get(value as OriginalGcpCeObserverScanContext) : undefined;
  if (!read) throw new Error('Original CE observer scan context required');
  return read();
}
/** Bind a verified peer and target for one actual callback. Remote client
 * delivery and CE serial/wire trust must be qualified before execution. */
export async function bindOriginalGcpCeObserverScanContext(
  target: unknown,
  peer: unknown,
  callback: OriginalApplyCallbackContext,
) {
  const originalTarget = await assertOriginalGcpCeSliTargetContext(target, callback);
  const originalPeer = await assertOriginalVerifiedGcpObserverPeerContext(peer, callback);
  if (originalTarget.instanceId === originalPeer.peer.instanceId)
    throw new Error('Original observer and CE must be distinct VMs');
  let retired = false;
  const read = async (): Promise<ScanView> => {
    if (retired) throw new Error('Original CE observer scan context retired');
    try {
      const currentTarget = await assertOriginalGcpCeSliTargetContext(target, callback);
      const currentPeer = await assertOriginalVerifiedGcpObserverPeerContext(peer, callback);
      if (
        currentTarget !== originalTarget ||
        currentPeer.command !== originalPeer.command ||
        currentPeer.peer.instanceId !== originalPeer.peer.instanceId
      )
        throw new Error('Original CE/observer scan context changed');
      return Object.freeze({
        callback,
        target: originalTarget,
        observerCommand: originalPeer.command,
        observerInstanceId: originalPeer.peer.instanceId,
        guestClientQualified: false,
        sshTrustQualified: false,
      });
    } catch (error) {
      retired = true;
      throw error;
    }
  };
  const ref: OriginalGcpCeObserverScanContext = Object.freeze({
    schemaVersion: 1,
    kind: 'original-gcp-ce-observer-scan-context-reference',
  });
  scans.set(ref, read);
  await read();
  return ref;
}
