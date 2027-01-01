import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { fingerprint } from '../../gcloud/src/ce/discovery';
import { translateGcpTerraformObserverSiteCompute } from '../../gcloud/src/ce/observer-plan';
import { gcpTerraformObserverIdentity } from '../../gcloud/src/ce/observer-scope';
import type { GcpCeIntent } from '../../gcloud/src/ce/types';
import { validateIntent } from '../../gcloud/src/ce/validation';
import { decodeEvidenceObject } from './evidence-json';
import { isEvidenceRfc3339 } from './evidence-rfc3339';
import {
  assertOriginalInstalledGcpCloudReader,
  assertOriginalInstalledGcpFinalCloudReader,
  type openGcpCloudSerialReader,
} from './gcp-cloud-serial-reader';
import { type OriginalGoogleHttpResponseObservation, readOriginalGoogleHttpResponseSource } from './gcp-http-rpc-trace';
import { assertGcpInsertCreationInterval } from './gcp-insert-interval';
import type { OriginalGcpObserverImageEvidence, openGcpObserverImageReader } from './gcp-observer-image';
import {
  assertOriginalInstalledGcpFinalImageReader,
  captureOriginalGcpObserverImage,
  readOriginalGcpObserverImageEvidence,
} from './gcp-observer-image';
import { GCP_OBSERVER_IMAGE_PIN } from './gcp-observer-image-pin';
import { inspectGcpSerialTextFidelity } from './gcp-serial-text-fidelity';
import type { OriginalGcpSerialSource } from './gcp-vm-evidence';
import type { OriginalApplyCallbackContext } from './installed-apply-controller';
import { isOriginalApplyLifetimeEndCause, isOriginalApplyLifetimeExpiry } from './installed-apply-controller';
import {
  assertOriginalApplyGcpInventoryCallback,
  type OriginalApplyGcpInventory,
  readOriginalApplyGcpInventory,
} from './installed-initial-inventory';
import { readOwnedInstalledInput } from './installed-runtime';
import {
  type InstalledGcpVersionBinding,
  isOriginalCreationScopeProfile,
  resolveInstalledGcpVersionProfile,
} from './installed-version-profile';
import { assertSameOriginalInput } from './original-input-monitor';
import { prepareOriginalInputs } from './original-input-pair';
import { assertOriginalTerraformPlanProjection } from './runner';

type Json = Record<string, unknown>;
type CloudReader = Awaited<ReturnType<typeof openGcpCloudSerialReader>>;
type ImageReader = Awaited<ReturnType<typeof openGcpObserverImageReader>>;
const hash = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const object = (value: unknown): Json => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Original observer object required');
  return value as Json;
};
const uint64 = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;
const link = (value: unknown, path: string) =>
  typeof value === 'string' &&
  [path, `https://www.googleapis.com/compute/v1/${path}`, `https://compute.googleapis.com/compute/v1/${path}`].includes(
    value,
  );
function metadata(value: unknown, allowReadFields = false) {
  const raw = object(value),
    entries: Record<string, string> = Object.create(null);
  if (
    !Array.isArray(raw.items) ||
    Object.keys(raw).some((key) => !['items', 'fingerprint', ...(allowReadFields ? ['kind'] : [])].includes(key)) ||
    (raw.kind !== undefined && raw.kind !== 'compute#metadata') ||
    (raw.fingerprint !== undefined &&
      (typeof raw.fingerprint !== 'string' || (!allowReadFields && raw.fingerprint !== '')))
  )
    throw new Error('Original observer insertion metadata required');
  for (const item of raw.items) {
    const row = object(item);
    if (
      Object.keys(row).sort().join(',') !== 'key,value' ||
      typeof row.key !== 'string' ||
      typeof row.value !== 'string' ||
      Object.hasOwn(entries, row.key) ||
      Buffer.byteLength(row.value) > 262144
    )
      throw new Error('Original unique observer metadata required');
    entries[row.key] = row.value;
  }
  return entries;
}
export interface OriginalGcpObserverInsertIdentity {
  readonly schemaVersion: 1;
  readonly kind: 'original-gcp-observer-insert-reference';
}
export interface OriginalGcpObserverInsertInput {
  readonly callback: OriginalApplyCallbackContext;
  readonly baseline: OriginalApplyGcpInventory;
  readonly response: OriginalGoogleHttpResponseObservation;
  readonly binding: InstalledGcpVersionBinding;
  readonly imageReader: ImageReader;
  readonly image: OriginalGcpObserverImageEvidence;
}
interface ObserverView {
  readonly httpRequestStartedAt: number;
  readonly httpResponseFinishedAt: number;
  readonly schemaVersion: 1 | 2;
  readonly priorBeforeExpiryRetained?: true;
  readonly finalImageSourceBound?: true;
  readonly kind: 'original-gcp-observer-insert-identity';
  readonly role: 'observer';
  readonly project: string;
  readonly zone: string;
  readonly name: string;
  readonly address: string;
  readonly diskAddress: string;
  readonly firewallAddress: string;
  readonly operationId: string;
  readonly operationName: string;
  readonly targetId: string | null;
  readonly status: string;
  readonly planSha256: string;
  readonly imageId: string;
  readonly imageName: string;
  readonly requestBodySha256: string;
  readonly responseBodySha256: string;
  readonly metadataSha256: string;
  readonly publicKeySha256: string;
  readonly observerExecutionAuthorized: false;
  readonly originalInsertQualified: false;
}
const origins = new WeakMap<
  OriginalGcpObserverInsertIdentity,
  {
    read(final?: OriginalApplyCallbackContext): Promise<Readonly<ObserverView>>;
    bindFinalImage(callback: OriginalApplyCallbackContext, reader: unknown): Promise<void>;
    context: OriginalApplyCallbackContext['original'];
    baseline: OriginalApplyGcpInventory;
    requestBody: string;
  }
>();
export async function readOriginalGcpObserverInsertIdentity(value: unknown, final?: OriginalApplyCallbackContext) {
  const source =
    value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverInsertIdentity) : undefined;
  if (!source) throw new Error('Original observer insertion reference required');
  return source.read(final);
}
/** Bind the insertion source to the actual original capture and baseline. */
export async function assertOriginalGcpObserverInsertContext(
  value: unknown,
  callback: OriginalApplyCallbackContext,
  baseline: OriginalApplyGcpInventory,
) {
  const source =
    value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverInsertIdentity) : undefined;
  if (!source || source.context !== callback.original || source.baseline !== baseline)
    throw new Error('Original observer insertion context and baseline required');
  await assertOriginalApplyGcpInventoryCallback(baseline, callback);
  return source.read(callback.phase === 'after' ? callback : undefined);
}

export async function bindOriginalGcpObserverFinalImage(
  value: unknown,
  callback: OriginalApplyCallbackContext,
  reader: unknown,
) {
  const source =
    value && typeof value === 'object' ? origins.get(value as OriginalGcpObserverInsertIdentity) : undefined;
  if (!source) throw new Error('Original observer insertion reference required for final image binding');
  await source.bindFinalImage(callback, reader);
}

/** Original source correspondence only; actual VM/disk/NIC/SSH and authorization remain separate gates. */
export async function collectOriginalGcpObserverInsertIdentity(input: OriginalGcpObserverInsertInput) {
  const { callback, baseline, response, imageReader, image } = input;
  await assertOriginalApplyGcpInventoryCallback(baseline, callback);
  const context = callback.original;
  const admittedAfter = callback.phase === 'after' ? callback : undefined;
  if (admittedAfter) await assertOriginalInstalledGcpFinalImageReader(imageReader, context, admittedAfter);
  const profile = resolveInstalledGcpVersionProfile(input.binding);
  if (
    !isOriginalCreationScopeProfile(profile) ||
    context.owner.provider !== 'gcp' ||
    context.owner.engine !== 'terraform'
  )
    throw new Error('Original qualified observer Terraform provider profile required');
  const intentBinding = context.inputs['workspace:gcp-terraform-input-identity.json'];
  const configBinding = context.inputs['workspace:main.tf.json'];
  if (!intentBinding || !configBinding) throw new Error('Original observer intent/configuration inputs required');
  const intentInput = await readOwnedInstalledInput(intentBinding.path, 65536);
  const configInput = await readOwnedInstalledInput(configBinding.path, 64 * 1024 * 1024);
  assertSameOriginalInput(intentBinding, intentInput.binding);
  assertSameOriginalInput(configBinding, configInput.binding);
  const saved = decodeEvidenceObject(intentInput.bytes) as unknown as {
    intent: GcpCeIntent;
    intentFingerprint: string;
    platformContext: string;
  };
  const intent = structuredClone(saved.intent);
  validateIntent(intent);
  if (
    intent.schemaVersion !== 2 ||
    !intent.observer ||
    intent.engine !== 'terraform' ||
    intent.operation !== 'deploy' ||
    intent.project !== context.owner.account ||
    intent.region !== context.owner.region ||
    intent.deploymentName !== context.owner.deploymentId ||
    saved.intentFingerprint !== fingerprint(intent) ||
    saved.platformContext !== intent.platformContext
  )
    throw new Error('Original versioned observer intent differs');
  const plan = await context.readOriginalPlanSource?.();
  if (
    !plan ||
    plan.receipt.configurationSha256 !== configBinding.sha256 ||
    plan.receipt.providerLockSha256 !== input.binding.providerLockSha256 ||
    plan.terraformVersion !== input.binding.terraformVersion ||
    plan.directory !== context.executionDirectory
  )
    throw new Error('Original observer owning plan and configuration differ');
  await assertOriginalTerraformPlanProjection(plan);
  const configuration = decodeEvidenceObject(configInput.bytes);
  const providers = object(configuration.provider).google;
  const provider = object(Array.isArray(providers) && providers.length === 1 ? providers[0] : providers);
  if (
    provider.project !== intent.project ||
    provider.region !== intent.region ||
    typeof provider.request_reason !== 'string' ||
    provider.alias !== undefined ||
    provider.default_labels !== undefined
  )
    throw new Error('Original observer provider scope and request reason required');
  const expected = translateGcpTerraformObserverSiteCompute(
    intent,
    { terraform: profile.terraformVersion, google: profile.googleVersion, xcsh: profile.xcshVersion },
    intent.observer,
    {
      schemaVersion: 1,
      scope: 'gcp-terraform-deployment',
      intentFingerprint: fingerprint(intent),
      reason: provider.request_reason,
    },
  );
  const observer = gcpTerraformObserverIdentity(intent),
    key = observer.key,
    firewallKey = observer.firewallName.replaceAll('-', '_');
  const resource = object(configuration.resource),
    wantedResource = object(expected.configuration.resource);
  for (const [type, id] of [
    ['google_compute_instance', key],
    ['google_compute_disk', key],
    ['google_compute_firewall', firewallKey],
  ] as const)
    if (fingerprint(object(object(resource[type])[id])) !== fingerprint(object(object(wantedResource[type])[id])))
      throw new Error('Original declared observer resource configuration differs');
  if (
    fingerprint(object(object(configuration.data).google_compute_image)[key]) !==
    fingerprint(object(object(expected.configuration.data).google_compute_image)[key])
  )
    throw new Error('Original observer image declaration differs');
  const originalImage = await readOriginalGcpObserverImageEvidence(imageReader, image);
  if (
    image.owningProject !== intent.project ||
    image.imageId !== GCP_OBSERVER_IMAGE_PIN.id ||
    image.accountSha256 !== context.authentication.accountSha256 ||
    image.audienceSha256 !== context.authentication.audienceSha256 ||
    image.snapshotSha256 !== context.authentication.snapshotSha256 ||
    hash(originalImage) !== image.sha256
  )
    throw new Error('Original observer image authentication or scope differs');
  const imageBinding = (await readOwnedInstalledInput(image.path, 4 * 1024 * 1024)).binding;
  const address = `google_compute_instance.${key}`,
    diskAddress = `google_compute_disk.${key}`,
    firewallAddress = `google_compute_firewall.${firewallKey}`;
  const originalImageTimestamp = image.creationTimestamp;
  let refusedCause: unknown;
  let refused = false,
    beforeExpired = false,
    beforeEnded = false;
  let beforeEndCause: unknown;
  let finalImage:
    | {
        callback: OriginalApplyCallbackContext;
        reader: ImageReader;
        evidence?: Promise<OriginalGcpObserverImageEvidence>;
      }
    | undefined = admittedAfter
    ? { callback: admittedAfter, reader: imageReader, evidence: Promise.resolve(image) }
    : undefined;
  const verify = async (final?: OriginalApplyCallbackContext): Promise<Readonly<ObserverView>> => {
    if (refused) throw new Error('Original observer insertion reference retired', { cause: refusedCause });
    if (admittedAfter && final !== admittedAfter)
      throw new Error('Original observer insertion requires its final callback');
    if (!final && beforeEnded) throw beforeEndCause;
    try {
      const current = final ?? callback;
      if (final && (final.phase !== 'after' || final.original !== context || final.nonce !== callback.nonce))
        throw new Error('Original observer final callback differs');
      await assertOriginalApplyGcpInventoryCallback(baseline, current);
      const inventory = await readOriginalApplyGcpInventory(baseline, final);
      if (
        inventory.planSha256 !== plan.receipt.planSha256 ||
        inventory.resources.length !== 21 ||
        [address, diskAddress, firewallAddress].some(
          (id) => inventory.cloud.filter((row) => row.address === id && row.role === 'observer').length !== 1,
        )
      )
        throw new Error('Original complete 21-resource observer baseline required');
      await assertOriginalTerraformPlanProjection(plan);
      const source = await readOriginalGoogleHttpResponseSource(response);
      if (
        source.directory !== plan.directory ||
        source.planSha256 !== plan.receipt.planSha256 ||
        (['pid', 'group', 'start', 'boot'] as const).some(
          (name) => source.executor[name] !== current.execution.identity[name],
        ) ||
        response.googleProviderVersion !== profile.googleVersion ||
        response.rpc !== 'ApplyResourceChange' ||
        response.resourceType !== 'google_compute_instance' ||
        response.method !== 'POST' ||
        response.status !== 200 ||
        response.url !==
          `https://compute.googleapis.com/compute/v1/projects/${intent.project}/zones/${observer.zone}/instances?alt=json` ||
        response.requestReasonSha256 !== hash(provider.request_reason as string) ||
        response.planSha256 !== plan.receipt.planSha256 ||
        hash(response.requestBody) !== response.requestBodySha256 ||
        hash(response.responseBody) !== response.responseBodySha256
      )
        throw new Error('Original observer insertion producer, plan or HTTP scope differs');
      const request = decodeEvidenceObject(Buffer.from(response.requestBody)),
        op = decodeEvidenceObject(Buffer.from(response.responseBody));
      const expectedMetadata = object(object(object(wantedResource.google_compute_instance)[key]).metadata);
      const labels = object(request.labels),
        wantedLabels = object(object(object(wantedResource.google_compute_instance)[key]).labels);
      if (
        request.name !== observer.name ||
        request.canIpForward !== false ||
        request.deletionProtection !== false ||
        !link(request.machineType, `projects/${intent.project}/zones/${observer.zone}/machineTypes/e2-micro`) ||
        Object.entries(wantedLabels).some(([name, value]) => labels[name] !== value) ||
        Object.keys(labels).some(
          (name) =>
            !Object.hasOwn(wantedLabels, name) && !(name === 'goog-terraform-provisioned' && labels[name] === 'true'),
        ) ||
        fingerprint(metadata(request.metadata)) !== fingerprint(expectedMetadata) ||
        fingerprint(object(request.tags).items) !== fingerprint([observer.name]) ||
        (request.serviceAccounts !== undefined &&
          (!Array.isArray(request.serviceAccounts) || request.serviceAccounts.length))
      )
        throw new Error('Original observer request machine, metadata, labels, tags or account differs');
      const disks = request.disks,
        nics = request.networkInterfaces;
      if (!Array.isArray(disks) || disks.length !== 1 || !Array.isArray(nics) || nics.length !== 1)
        throw new Error('Original observer single disk and interface required');
      const disk = object(disks[0]),
        nic = object(nics[0]);
      if (
        disk.boot !== true ||
        (disk.autoDelete !== undefined && disk.autoDelete !== false) ||
        disk.initializeParams !== undefined ||
        !link(disk.source, `projects/${intent.project}/zones/${observer.zone}/disks/${observer.name}`) ||
        !link(nic.network, `projects/${intent.project}/global/networks/${observer.network}`) ||
        !link(nic.subnetwork, `projects/${intent.project}/regions/${intent.region}/subnetworks/${observer.subnet}`) ||
        !Array.isArray(nic.accessConfigs) ||
        nic.accessConfigs.length !== 1 ||
        object(nic.accessConfigs[0]).type !== 'ONE_TO_ONE_NAT' ||
        (object(nic.accessConfigs[0]).networkTier !== undefined &&
          object(nic.accessConfigs[0]).networkTier !== 'PREMIUM') ||
        object(nic.accessConfigs[0]).natIP !== undefined ||
        (nic.networkIP !== undefined && nic.networkIP !== '') ||
        nic.aliasIpRanges !== undefined
      )
        throw new Error('Original observer disk source or network/egress mapping differs');
      const zonePath = `projects/${intent.project}/zones/${observer.zone}`;
      if (
        !uint64(op.id) ||
        typeof op.name !== 'string' ||
        !/^[a-z][a-z0-9-]{0,254}$/.test(op.name) ||
        op.operationType !== 'insert' ||
        !['PENDING', 'RUNNING', 'DONE'].includes(op.status as string) ||
        op.error !== undefined ||
        !link(op.zone, zonePath) ||
        !link(op.selfLink, `${zonePath}/operations/${op.name}`) ||
        !link(op.targetLink, `${zonePath}/instances/${observer.name}`) ||
        !isEvidenceRfc3339(op.insertTime) ||
        (op.targetId !== undefined && !uint64(op.targetId))
      )
        throw new Error('Original exact observer insertion operation required');
      const selectedFinalImage = final && finalImage;
      const selectedImageReader = selectedFinalImage ? selectedFinalImage.reader : imageReader;
      if (selectedFinalImage) {
        if (selectedFinalImage.callback !== final) throw new Error('Original final image callback changed');
        await assertOriginalInstalledGcpFinalImageReader(selectedImageReader, context, selectedFinalImage.callback);
      }
      // A final guard revalidates the same fresh issued response, including its
      // original bytes, reader, owner and expiry. It does not restart the query.
      if (selectedFinalImage) selectedFinalImage.evidence ??= captureOriginalGcpObserverImage(selectedImageReader);
      const currentImage = await (selectedFinalImage?.evidence ?? captureOriginalGcpObserverImage(selectedImageReader));
      await readOriginalGcpObserverImageEvidence(selectedImageReader, currentImage);
      if (
        currentImage.creationTimestamp !== originalImageTimestamp ||
        currentImage.owningProject !== intent.project ||
        currentImage.snapshotSha256 !== image.snapshotSha256 ||
        currentImage.accountSha256 !== image.accountSha256 ||
        currentImage.audienceSha256 !== image.audienceSha256
      )
        throw new Error('Original observer image changed during insertion correlation');
      for (const binding of [intentBinding, configBinding, imageBinding])
        assertSameOriginalInput(binding, (await readOwnedInstalledInput(binding.path, 64 * 1024 * 1024)).binding);
      await context.assertInputs();
      await assertOriginalTerraformPlanProjection(plan);
      await readOriginalGoogleHttpResponseSource(response);
      await assertOriginalApplyGcpInventoryCallback(baseline, current);
      for (const binding of [intentBinding, configBinding, imageBinding])
        assertSameOriginalInput(binding, (await readOwnedInstalledInput(binding.path, 64 * 1024 * 1024)).binding);
      return Object.freeze({
        ...(final && finalImage
          ? {
              schemaVersion: 2 as const,
              finalImageSourceBound: true as const,
              ...(beforeExpired ? { priorBeforeExpiryRetained: true as const } : {}),
            }
          : { schemaVersion: 1 as const }),
        kind: 'original-gcp-observer-insert-identity',
        role: 'observer',
        project: intent.project,
        zone: observer.zone,
        name: observer.name,
        address,
        diskAddress,
        firewallAddress,
        operationId: op.id,
        operationName: op.name,
        httpRequestStartedAt: source.httpRequestStartedAt,
        httpResponseFinishedAt: source.httpResponseFinishedAt,
        targetId: op.targetId === undefined ? null : (op.targetId as string),
        status: op.status as string,
        planSha256: plan.receipt.planSha256,
        imageId: image.imageId,
        imageName: image.imageName,
        requestBodySha256: response.requestBodySha256,
        responseBodySha256: response.responseBodySha256,
        metadataSha256: hash(JSON.stringify(metadata(request.metadata))),
        publicKeySha256: hash(intent.observer?.publicKey ?? ''),
        observerExecutionAuthorized: false,
        originalInsertQualified: false,
      });
    } catch (error) {
      if (!final && isOriginalApplyLifetimeEndCause(error, callback)) {
        beforeEnded = true;
        beforeEndCause ??= error;
        beforeExpired ||= isOriginalApplyLifetimeExpiry(error, callback);
      } else {
        refusedCause = error;
        refused = true;
      }
      throw error;
    }
  };
  const bindFinalImage = async (final: OriginalApplyCallbackContext, reader: unknown) => {
    await assertOriginalApplyGcpInventoryCallback(baseline, final);
    await assertOriginalInstalledGcpFinalImageReader(reader, context, final);
    if (refused) throw new Error('Original observer insertion reference retired', { cause: refusedCause });
    if (final.phase !== 'after' || final.original !== context || final.nonce !== callback.nonce)
      throw new Error('Original observer final image callback differs');
    if (finalImage && (finalImage.callback !== final || finalImage.reader !== reader))
      throw new Error('Original observer final image already bound');
    finalImage ??= { callback: final, reader: reader as ImageReader };
    await verify(final);
  };
  await verify(admittedAfter);
  const result: OriginalGcpObserverInsertIdentity = Object.freeze({
    schemaVersion: 1,
    kind: 'original-gcp-observer-insert-reference',
  });
  origins.set(result, { read: verify, bindFinalImage, context, baseline, requestBody: response.requestBody });
  return result;
}

export interface OriginalGcpObserverVmEvidence {
  readonly schemaVersion: 1;
  readonly kind: 'original-gcp-observer-vm-reference';
}
export interface OriginalGcpObserverVmInput {
  readonly identity: OriginalGcpObserverInsertIdentity;
  readonly callback: OriginalApplyCallbackContext;
  readonly reader: CloudReader;
}
interface ObserverVmView {
  readonly kind: 'original-gcp-observer-vm-evidence';
  readonly project: string;
  readonly zone: string;
  readonly name: string;
  readonly instanceId: string;
  readonly diskId: string;
  readonly imageId: string;
  readonly interfaceAddress: string;
  readonly externalAddress: string;
  readonly publicKeySha256: string;
  readonly operationId: string;
  readonly instanceSha256: string;
  readonly diskSha256: string;
  readonly observerExecutionAuthorized: false;
  readonly originalInsertQualified: false;
}
type ObserverSerial = Awaited<ReturnType<CloudReader['serial']>>;
type ObserverVmSerial = Readonly<{ vm: Readonly<ObserverVmView>; serial: OriginalGcpSerialSource }>;
const vmOrigins = new WeakMap<
  OriginalGcpObserverVmEvidence,
  {
    readonly callback: OriginalApplyCallbackContext;
    read(): Promise<Readonly<ObserverVmView>>;
    serial(start: string): Promise<ObserverSerial>;
    captureSerialPacket(
      start: string,
    ): Promise<Readonly<{ evidence: ObserverSerial; source: OriginalGcpSerialSource }>>;
    readSerial<T>(value: unknown, inspect: (source: ObserverVmSerial) => Promise<T>): Promise<T>;
  }
>();
export async function readOriginalGcpObserverVmEvidence(value: unknown) {
  const read = value && typeof value === 'object' ? vmOrigins.get(value as OriginalGcpObserverVmEvidence) : undefined;
  if (!read) throw new Error('Original observer VM evidence required');
  return read.read();
}
export async function collectOriginalGcpObserverSerialEvidence(value: unknown, start: string) {
  const read = value && typeof value === 'object' ? vmOrigins.get(value as OriginalGcpObserverVmEvidence) : undefined;
  if (!read) throw new Error('Original observer VM evidence required');
  return read.serial(start);
}
/** Issue and verify a serial packet within the same original observer VM observation. */
export async function captureOriginalGcpObserverSerialPacket(vm: unknown, start: string) {
  const source = vm && typeof vm === 'object' ? vmOrigins.get(vm as OriginalGcpObserverVmEvidence) : undefined;
  if (!source) throw new Error('Original observer VM evidence required');
  return source.captureSerialPacket(start);
}
export async function assertOriginalGcpObserverVmCaptureCallback(
  vm: unknown,
  callback: OriginalApplyCallbackContext,
): Promise<Readonly<ObserverVmView>> {
  const source = vm && typeof vm === 'object' ? vmOrigins.get(vm as OriginalGcpObserverVmEvidence) : undefined;
  if (!source || source.callback !== callback)
    throw new Error('Original observer VM and actual capture callback required');
  return source.read();
}
export async function readOriginalGcpObserverSerialSource(vm: unknown, serial: unknown) {
  const source = vm && typeof vm === 'object' ? vmOrigins.get(vm as OriginalGcpObserverVmEvidence) : undefined;
  if (!source) throw new Error('Original observer VM serial source required');
  return source.readSerial(serial, async (source) => source.serial);
}

/** Recheck the admitted VM on both sides of the issued serial read. */
export async function readOriginalGcpObserverVmAndSerial(
  vm: unknown,
  serial: unknown,
  callback: OriginalApplyCallbackContext,
) {
  return inspectOriginalGcpObserverVmAndSerial(vm, serial, callback, async (source) => source);
}

/** Run read-only validation between the first and final checks of an issued VM and serial pair. */
export async function inspectOriginalGcpObserverVmAndSerial<T>(
  vm: unknown,
  serial: unknown,
  callback: OriginalApplyCallbackContext,
  inspect: (source: ObserverVmSerial) => Promise<T>,
) {
  const source = vm && typeof vm === 'object' ? vmOrigins.get(vm as OriginalGcpObserverVmEvidence) : undefined;
  if (!source || source.callback !== callback)
    throw new Error('Original observer VM and actual capture callback required');
  return source.readSerial(serial, inspect);
}

function fresh(value: { startedAt: number; finishedAt: number }) {
  if (
    !Number.isSafeInteger(value.startedAt) ||
    !Number.isSafeInteger(value.finishedAt) ||
    value.finishedAt < value.startedAt ||
    value.finishedAt - value.startedAt > 60000 ||
    Date.now() < value.finishedAt ||
    Date.now() - value.finishedAt > 300000
  )
    throw new Error('Fresh original observer cloud observation required');
}
export async function collectOriginalGcpObserverVmEvidence(input: OriginalGcpObserverVmInput) {
  const original = origins.get(input.identity);
  if (!original) throw new Error('Original observer insertion source required');
  const { callback, reader } = input;
  const source = await original.read(callback.phase === 'after' ? callback : undefined);
  if (callback.original !== original.context) throw new Error('Original observer VM callback context differs');
  const guard = async () => {
    await prepareOriginalInputs(
      () => assertOriginalApplyGcpInventoryCallback(original.baseline, callback),
      () =>
        callback.phase === 'after'
          ? assertOriginalInstalledGcpFinalCloudReader(reader, callback)
          : assertOriginalInstalledGcpCloudReader(reader, callback.original),
      'Original observer inventory and reader verification failed',
    );
    return original.read(callback.phase === 'after' ? callback : undefined);
  };
  await guard();
  const inventory = await readOriginalApplyGcpInventory(
    original.baseline,
    callback.phase === 'after' ? callback : undefined,
  );
  const diskRow = inventory.cloud.find((row) => row.address === source.diskAddress && row.role === 'observer');
  const vmRow = inventory.cloud.find((row) => row.address === source.address && row.role === 'observer');
  if (diskRow?.target.kind !== 'disk' || !vmRow) throw new Error('Original observer VM and disk absences required');
  const target = diskRow.target;
  const operation = await reader.insertOperation(source.zone, source.operationName, source.name);
  const instance = await reader.instance(source.zone, source.name);
  const disk = await reader.resource(target);
  if (!instance.present || !disk.present) throw new Error('Original observer VM and disk unavailable');
  let refused = false;
  const verify = async (): Promise<Readonly<ObserverVmView>> => {
    if (refused) throw new Error('Original observer VM evidence retired');
    try {
      const [identity, [opRaw, [vmRaw, diskRaw]]] = await prepareOriginalInputs(
        guard,
        () =>
          prepareOriginalInputs(
            () => reader.readEvidence(operation),
            () =>
              prepareOriginalInputs(
                () => reader.readEvidence(instance),
                () => reader.readResourceEvidence(disk),
                'Original observer instance and disk evidence reads failed',
              ),
            'Original observer operation and resource evidence reads failed',
          ),
        'Original observer VM and retained evidence checks failed',
      );
      for (const row of [operation, instance, disk]) fresh(row);
      for (const row of [opRaw, vmRaw])
        if (
          row.scope.project !== identity.project ||
          row.scope.zone !== identity.zone ||
          row.scope.node !== identity.name ||
          row.authentication.accountSha256 !== callback.original.authentication.accountSha256 ||
          row.authentication.audienceSha256 !== callback.original.authentication.audienceSha256 ||
          row.authentication.adcSha256 !== callback.original.authentication.snapshotSha256
        )
          throw new Error('Original observer cloud scope or authentication differs');
      const vm = decodeEvidenceObject(vmRaw.raw),
        d = decodeEvidenceObject(diskRaw.raw),
        op = decodeEvidenceObject(opRaw.raw),
        request = decodeEvidenceObject(Buffer.from(original.requestBody));
      const zonePath = `projects/${identity.project}/zones/${identity.zone}`,
        diskPath = `${zonePath}/disks/${identity.name}`,
        vmPath = `${zonePath}/instances/${identity.name}`;
      const labels = object(request.labels);
      assertGcpInsertCreationInterval(identity, vm.creationTimestamp, op, instance.finishedAt);
      if (
        operation.operationId !== identity.operationId ||
        operation.operationName !== identity.operationName ||
        operation.targetId !== vm.id ||
        (identity.targetId !== null && identity.targetId !== vm.id) ||
        op.id !== identity.operationId ||
        op.name !== identity.operationName ||
        op.error !== undefined ||
        !isEvidenceRfc3339(op.insertTime) ||
        !isEvidenceRfc3339(vm.creationTimestamp) ||
        !isEvidenceRfc3339(d.creationTimestamp) ||
        Date.parse(op.insertTime) < vmRow.evidence.startedAt ||
        Date.parse(d.creationTimestamp) < diskRow.evidence.startedAt ||
        Date.parse(d.creationTimestamp) > Date.parse(vm.creationTimestamp) ||
        Date.parse(vm.creationTimestamp) > instance.finishedAt ||
        vm.canIpForward !== false ||
        vm.deletionProtection !== false ||
        !link(vm.machineType, `${zonePath}/machineTypes/e2-micro`) ||
        (vm.serviceAccounts !== undefined && (!Array.isArray(vm.serviceAccounts) || vm.serviceAccounts.length)) ||
        fingerprint(object(vm.labels)) !== fingerprint(labels) ||
        fingerprint(metadata(vm.metadata, true)) !== fingerprint(metadata(request.metadata)) ||
        fingerprint(object(vm.tags).items) !== fingerprint([identity.name]) ||
        !uint64(d.id) ||
        d.sourceImageId !== GCP_OBSERVER_IMAGE_PIN.id ||
        !link(d.sourceImage, GCP_OBSERVER_IMAGE_PIN.selfLink.replace('https://www.googleapis.com/compute/v1/', '')) ||
        d.sizeGb !== '20' ||
        !link(d.type, `${zonePath}/diskTypes/pd-balanced`) ||
        fingerprint(object(d.labels)) !== fingerprint(labels) ||
        !link(d.zone, zonePath) ||
        !link(d.selfLink, diskPath) ||
        d.sourceSnapshotId !== undefined ||
        !Array.isArray(d.users) ||
        d.users.length !== 1 ||
        !link(d.users[0], vmPath)
      )
        throw new Error('Original observer VM/disk/image/creation ownership differs');
      const nics = vm.networkInterfaces,
        disks = vm.disks;
      if (!Array.isArray(nics) || nics.length !== 1 || !Array.isArray(disks) || disks.length !== 1)
        throw new Error('Original observer single disk and NIC required');
      const nic = object(nics[0]),
        boot = object(disks[0]),
        wanted = object((request.networkInterfaces as unknown[])[0]);
      if (
        nic.name !== 'nic0' ||
        !Array.isArray(nic.accessConfigs) ||
        nic.accessConfigs.length !== 1 ||
        !link(nic.network, String(wanted.network).replace('https://www.googleapis.com/compute/v1/', '')) ||
        !link(nic.subnetwork, String(wanted.subnetwork).replace('https://www.googleapis.com/compute/v1/', '')) ||
        typeof nic.networkIP !== 'string' ||
        isIP(nic.networkIP) !== 4 ||
        boot.boot !== true ||
        boot.autoDelete !== false ||
        !link(boot.source, diskPath)
      )
        throw new Error('Original observer VM disk/NIC mapping differs');
      const external = object(nic.accessConfigs[0]);
      if (
        external.type !== 'ONE_TO_ONE_NAT' ||
        external.networkTier !== 'PREMIUM' ||
        typeof external.natIP !== 'string' ||
        isIP(external.natIP) !== 4
      )
        throw new Error('Original observer external access mapping differs');
      const [vmRead, diskRead] = await Promise.allSettled([
        reader.instance(identity.zone, identity.name),
        reader.resource(target),
      ]);
      // Settle both reads and retain the owning VM check's original refusal.
      if (vmRead.status === 'rejected') throw vmRead.reason;
      if (diskRead.status === 'rejected') throw diskRead.reason;
      const currentVm = vmRead.value,
        currentDisk = diskRead.value;
      if (
        !currentVm.present ||
        !currentDisk.present ||
        currentVm.value.id !== instance.value.id ||
        currentDisk.value.id !== disk.value.id ||
        fingerprint(currentVm.value.disks) !== fingerprint(instance.value.disks) ||
        fingerprint(currentDisk.value.users) !== fingerprint(disk.value.users)
      )
        throw new Error('Original observer VM or disk changed during capture');
      await guard();
      await prepareOriginalInputs(
        () => reader.readEvidence(instance),
        () => reader.readResourceEvidence(disk),
        'Closing original observer instance and disk evidence reads failed',
      );
      if (refused) throw new Error('Original observer VM evidence retired');
      return Object.freeze({
        kind: 'original-gcp-observer-vm-evidence',
        project: identity.project,
        zone: identity.zone,
        name: identity.name,
        instanceId: instance.value.id,
        diskId: disk.value.id,
        imageId: GCP_OBSERVER_IMAGE_PIN.id,
        interfaceAddress: nic.networkIP,
        externalAddress: external.natIP,
        publicKeySha256: identity.publicKeySha256,
        operationId: identity.operationId,
        instanceSha256: instance.sha256,
        diskSha256: disk.sha256,
        observerExecutionAuthorized: false,
        originalInsertQualified: false,
      });
    } catch (error) {
      refused = true;
      throw error;
    }
  };
  // Overlapping checks of this exact source share a refresh. A later check
  // always re-observes the VM and disk, including each side of a serial read.
  let pending: Promise<Readonly<ObserverVmView>> | undefined;
  const read = () =>
    (pending ??= verify().finally(() => {
      pending = undefined;
    }));
  await read();
  const result: OriginalGcpObserverVmEvidence = Object.freeze({
    schemaVersion: 1,
    kind: 'original-gcp-observer-vm-reference',
  });
  const capturedSerials = new WeakSet<ObserverSerial>();
  const readSerialProof = async (serial: ObserverSerial, vm: Readonly<ObserverVmView>) => {
    const evidence = await reader.readEvidence(serial);
    fresh(serial);
    if (
      Date.now() - serial.startedAt > 300000 ||
      serial.instanceId !== vm.instanceId ||
      evidence.scope.project !== vm.project ||
      evidence.scope.zone !== vm.zone ||
      evidence.scope.node !== vm.name
    )
      throw new Error('Original observer serial scope, identity or freshness differs');
    const body = decodeEvidenceObject(evidence.raw);
    if (typeof body.contents !== 'string' || typeof body.start !== 'string' || typeof body.next !== 'string')
      throw new Error('Original complete observer serial body required');
    const source: OriginalGcpSerialSource = Object.freeze({
      schemaVersion: 1,
      kind: 'original-gcp-vm-serial-source',
      project: vm.project,
      zone: vm.zone,
      nodeName: vm.name,
      instanceId: vm.instanceId,
      contents: body.contents,
      start: body.start,
      next: body.next,
      sourceSha256: serial.sha256,
      contentsSha256: hash(body.contents),
      fidelity: inspectGcpSerialTextFidelity(body.start, body.next, body.contents),
      startedAt: serial.startedAt,
      finishedAt: serial.finishedAt,
      sshTrustQualified: false,
    });
    return Object.freeze({ vm, serial: source });
  };
  const recheckSerialProof = async (serial: ObserverSerial) => {
    await read();
    await reader.readEvidence(serial);
    fresh(serial);
    if (Date.now() - serial.startedAt > 300000) throw new Error('Fresh original observer serial source required');
  };
  const retainRefusal = async <T>(check: () => Promise<T>) => {
    try {
      return await check();
    } catch (error) {
      refused = true;
      throw error;
    }
  };
  vmOrigins.set(result, {
    callback,
    read,
    async readSerial(value, inspect) {
      if (!value || typeof value !== 'object' || !capturedSerials.has(value as ObserverSerial))
        throw new Error('Original observer VM and issued serial pairing required');
      const serial = value as ObserverSerial;
      const proof = await retainRefusal(async () => readSerialProof(serial, await read()));
      try {
        return await inspect(proof);
      } finally {
        await retainRefusal(() => recheckSerialProof(serial));
      }
    },
    async captureSerialPacket(start) {
      if (refused) throw new Error('Original observer VM evidence retired');
      try {
        const vm = await read();
        const evidence = await reader.serial(instance, start);
        // Verify the same VM and disk after reading and decoding this packet.
        const { serial: source } = await readSerialProof(evidence, vm);
        await recheckSerialProof(evidence);
        capturedSerials.add(evidence);
        return Object.freeze({ evidence, source });
      } catch (error) {
        refused = true;
        throw error;
      }
    },
    async serial(start) {
      if (refused) throw new Error('Original observer VM evidence retired');
      try {
        await read();
        const capture = await reader.serial(instance, start);
        await read();
        capturedSerials.add(capture);
        return capture;
      } catch (error) {
        refused = true;
        throw error;
      }
    },
  });
  return result;
}

/** Private original request projection for the owning audit correlator. */
export async function readOriginalGcpObserverAuditSource(
  identity: unknown,
  callback: OriginalApplyCallbackContext,
  baseline: OriginalApplyGcpInventory,
) {
  const value = await assertOriginalGcpObserverInsertContext(identity, callback, baseline);
  const original =
    identity && typeof identity === 'object' ? origins.get(identity as OriginalGcpObserverInsertIdentity) : undefined;
  if (!original) throw new Error('Original observer audit insertion source required');
  const binding = callback.original.inputs['workspace:main.tf.json'];
  if (!binding) throw new Error('Original observer audit configuration required');
  const configuration = await readOwnedInstalledInput(binding.path);
  assertSameOriginalInput(binding, configuration.binding);
  const decoded = decodeEvidenceObject(configuration.bytes);
  const providers = object(decoded.provider).google;
  const provider = object(Array.isArray(providers) && providers.length === 1 ? providers[0] : providers);
  if (typeof provider.request_reason !== 'string') throw new Error('Original observer request reason required');
  return Object.freeze({
    value,
    requestBody: original.requestBody,
    requestReasonSha256: hash(provider.request_reason),
  });
}
