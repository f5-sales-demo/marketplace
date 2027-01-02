// @bun

import {
  assertInstalledGcpSshClientSetup,
  collectInstalledCeInsertWitnesses2,
  collectInstalledObserverInsertWitnesses2,
  collectInstalledOriginalBootstrapReaderSources2,
  collectInstalledOriginalCeAudit2,
  collectInstalledOriginalGuestReaderClosures2,
  collectInstalledOriginalGuestRound2,
  collectInstalledOriginalObserverAudit2,
  createInstalledGcpCaptureFactory2,
  joinOriginalGcpBootstrapVm2,
  joinOriginalGcpInsertAuditEvidence2,
  openInstalledApplyTraceStage2,
  openInstalledBootstrapCapture2,
  openInstalledDeleteCapture2,
  openInstalledFinalGuestWorker2,
  openInstalledGcpGuestBinding2,
  openInstalledGuestWorker2,
  openInstalledVmCapture2,
  scheduleInstalledBeforeGuestRound2,
} from './chunk-6r66pgf1.js';
import {
  acknowledgeOriginalApplyGroupClosure2,
  assertInstalledRuntime2,
  assertOriginalApplyGcpInventoryCallback2,
  assertOriginalApplyGroupClosed2,
  assertOriginalGcpCeHostTrustContext2,
  assertOriginalGcpCeWireKeysContext2,
  assertOriginalGcpInventoryInputs2,
  assertOriginalGcpInventoryScope2,
  assertOriginalGcpObserverClientAbiContext2,
  assertOriginalGcpObserverClientAbiRenewalContext2,
  assertOriginalGcpObserverClientInstallationContext2,
  assertOriginalGcpObserverInsertContext2,
  assertOriginalGcpPreapplyBootstrapContext2,
  assertOriginalInstalledGcpCloudReader2,
  assertOriginalInstalledGcpFinalImageReader2,
  assertOriginalQualifiedGcpObserverClientsContext2,
  assertOriginalReaderGroupClosure2,
  assertOriginalReaderGroupInputs2,
  bindOriginalGcpCampaignAccess,
  bindOriginalGcpObserverFinalImage2,
  bindOriginalQualifiedGcpCeObserverScanContext2,
  captureOriginalGcpObserverImage2,
  checkoutOriginalGcpPreapplyBootstrap2,
  closeOriginalGcpCeKeyScanCommand2,
  closeOriginalGcpInventoryScope2,
  closeOriginalGcpObserverClientAbiCommand2,
  closeOriginalGcpObserverClientAbiRenewalCommand2,
  closeOriginalGcpObserverClientInstallation2,
  collectInstalledOriginalAccessReaderSource2,
  collectInstalledOriginalAccessReaderSources2,
  collectInstalledOriginalXcshReaderClosures2,
  collectOriginalBootstrapPublisherSource2,
  collectOriginalEarlyGcpInsertIdentity2,
  collectOriginalEarlyGcpSerialEvidence2,
  collectOriginalEarlyGcpVmEvidence2,
  collectOriginalFinalGcpSerialEvidence2,
  collectOriginalGcpInsertWitnesses2,
  collectOriginalGcpObserverInsertIdentity2,
  collectOriginalGcpObserverSerialEvidence2,
  collectOriginalGcpObserverVmEvidence2,
  collectOriginalGcpPreapplyBootstrap2,
  collectOriginalPreparedBootstrapPublisherSource2,
  collectOriginalReaderGroupClosure2,
  collectOriginalSignalFreeUnspawnedExecutions2,
  compileOriginalGcpCeTrustMaterial2,
  compileOriginalGcpObserverTrustMaterial2,
  createCeTerraformService,
  createInstalledCleanupExecutor2,
  createInstalledRuntimeResolver,
  decodeEvidenceObject,
  GoogleHttpRpcTraceParser2,
  handoffOriginalEarlyGcpVmEvidence2,
  inspectOriginalGcpInsertBodies2,
  inspectOriginalGcpInventoryScope2,
  joinOriginalGcpVmEvidence2,
  joinOriginalXcshCreationBody2,
  monitorOriginalInputs2,
  openGcpCeHostTrustReader2,
  openGcpCeWireKeyReader2,
  openGcpCloudSerialReader2,
  openGcpObserverClientAbi2,
  openGcpObserverClientAbiRenewal2,
  openGcpObserverHostTrustReader2,
  openGcpObserverImageReader2,
  openGcpObserverWireKeyReader2,
  openInstalledGcpObserverImageReader2,
  openInstalledInitialInventory2,
  openInstalledProviderReader2,
  openInstalledXcshCreationReader2,
  openOriginalGcpCeKeyScanCommand2,
  openOriginalGcpCeSliTarget2,
  openOriginalGcpObserverClientAbiCommand2,
  openOriginalGcpObserverClientAbiRenewalCommand2,
  openOriginalGcpObserverClientInstallation2,
  owned,
  persistOriginalReaderGroupSet2,
  prepareOriginalGcpCampaignAccess,
  prepareOriginalGcpInventoryScope2,
  publishOriginalGcpBootstrapGrant2,
  readCaptureCleanupAttemptResourceFields2,
  readOriginalApplyGcpInventory2,
  readOriginalEarlyGcpInsertBodies2,
  readOriginalEarlyGcpInsertIdentity2,
  readOriginalEarlyGcpSerialSource2,
  readOriginalEarlyGcpVmEvidence2,
  readOriginalExecutionPrefix2,
  readOriginalFinalGcpSerialSource2,
  readOriginalFinalGcpVmEvidence2,
  readOriginalGcpCeHostTrust2,
  readOriginalGcpCeKeyScanCommand2,
  readOriginalGcpCeSliSerialSource2,
  readOriginalGcpCeSliTarget2,
  readOriginalGcpCeTrustMaterial2,
  readOriginalGcpCeWireKeys2,
  readOriginalGcpInsertWitnesses2,
  readOriginalGcpObserverClientAbi2,
  readOriginalGcpObserverClientAbiRenewal2,
  readOriginalGcpObserverClientAbiRenewalCommand2,
  readOriginalGcpObserverClientInstallation2,
  readOriginalGcpObserverHostTrust2,
  readOriginalGcpObserverImageEvidence2,
  readOriginalGcpObserverInsertIdentity2,
  readOriginalGcpObserverSerialSource2,
  readOriginalGcpObserverTrustMaterial2,
  readOriginalGcpObserverVmEvidence2,
  readOriginalGcpObserverWireKeys2,
  readOriginalGcpPreapplyBootstrapJwt2,
  readOriginalGoogleHttpResponseSource2,
  readOriginalGoogleHttpRpcSource2,
  readOriginalInstalledProviderWindow2,
  readOriginalInstalledProviderWindowClock2,
  readOriginalInstalledXcshCreation2,
  readOriginalQualifiedGcpCeObserverScanContext2,
  readOriginalTerraformApplyHookSource2,
  readOriginalXcshCreationBody2,
  readOriginalXcshCreationBodyProviderProfile2,
  registerCeTerraformService,
  requestPlatform,
  resolveInstalledGcpVersionProfile,
  TerraformApplyHookParser2,
} from './chunk-ss9hz0n5.js';

// plugins/terraform/src/installed-access-preparation.ts
class GcpCapturePreparationUnavailable extends Error {
  stage;
  code = 'gcp_capture_access_preparation_unavailable';
  constructor(stage, original) {
    super(`gcp_capture_access_preparation_unavailable:${stage}`, { cause: original });
    this.stage = stage;
  }
}
async function prepareInstalledGcpCaptureAccess(originalOwner, originalRequest, deps) {
  const owner = structuredClone(originalOwner),
    request = structuredClone(originalRequest);
  if (owner.provider !== 'gcp' || owner.engine !== 'terraform') throw new Error('GCP Terraform access scope required');
  let stage = 'runtime';
  try {
    await deps.assertRuntime();
    stage = 'ssh-clients';
    await deps.assertSshClients();
    stage = 'platform-service';
    const platform = await deps.platform();
    stage = 'storage';
    const store = await platform.storage(owner);
    stage = 'keys';
    return await deps.prepare(store, request);
  } catch (error) {
    throw new GcpCapturePreparationUnavailable(stage, error);
  }
}

// plugins/terraform/src/gcp-bootstrap-evidence.ts
import { createHash } from 'node:crypto';

var hash = (value) => createHash('sha256').update(value).digest('hex');
var sha256 = /^[a-f0-9]{64}$/;
var name = /^[a-z][a-z0-9-]{0,62}$/;
var object = (value, context = 'Terraform bootstrap creation') => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Original ${context} object required`);
  return value;
};
var issued = new WeakMap();
function labels(state, api, expected, site) {
  const declared = object(state.labels),
    actual = object(object(api.metadata).labels);
  if (
    Object.keys(declared).length !== Object.keys(expected).length ||
    Object.entries(expected).some(([key, value]) => declared[key] !== value || actual[key] !== value) ||
    Object.keys(actual).some((key) => !Object.hasOwn(expected, key) && !(site && key === 'ves.io/provider')) ||
    (site && actual['ves.io/provider'] !== 'ves-io-GOOGLE')
  )
    throw new Error('Original Terraform bootstrap owned labels or Google provider marker differ');
}
function creation(state, api, expectedName) {
  const metadata = object(api.metadata),
    uid = object(api.system_metadata).uid;
  if (
    typeof uid !== 'string' ||
    !uid ||
    state.creation_identity_sha256 !== `sha256:${hash(uid)}` ||
    state.name !== expectedName ||
    metadata.name !== expectedName ||
    state.namespace !== 'system' ||
    metadata.namespace !== 'system'
  )
    throw new Error('Original Terraform bootstrap creation identity differs');
  return uid;
}
async function collectOriginalGcpTerraformBootstrap(input) {
  return collectBootstrap(input);
}
async function collectBootstrap(input) {
  input = { ...input, environment: { ...input.environment } };
  const platform = Object.freeze({ ...input.platform });
  if (
    typeof platform.assertBody !== 'function' ||
    typeof platform.inspect !== 'function' ||
    typeof platform.readJwt !== 'function'
  )
    throw new Error('Verified Platform bootstrap source unavailable; update Platform');
  const binding = structuredClone(input.binding),
    receipt = structuredClone(input.receipt);
  if (
    binding.owner.provider !== 'gcp' ||
    binding.owner.engine !== 'terraform' ||
    receipt.engine !== 'terraform' ||
    receipt.deploymentId !== binding.owner.deploymentId ||
    receipt.operation ||
    receipt.actionInvocations?.length ||
    [binding.deploymentName, binding.siteName, binding.nodeName, binding.tokenName].some(
      (value) => !name.test(value),
    ) ||
    !sha256.test(receipt.planSha256) ||
    !sha256.test(receipt.configurationSha256)
  )
    throw new Error('Original Terraform bootstrap owning receipt and scope required');
  const profile = resolveInstalledGcpVersionProfile({
    terraformVersion: input.terraformVersion,
    providerLockSha256: receipt.providerLockSha256,
  });
  if (profile.googleVersion !== '8.12.0' || profile.xcshVersion !== '15.17.16')
    throw new Error('Original qualified Terraform bootstrap provider mapping required');
  await platform.assertBody(input.site);
  await platform.assertBody(input.token);
  input.signal?.throwIfAborted();
  const siteAddress = `xcsh_securemesh_site_v2.${binding.siteName.replaceAll('-', '_')}`,
    tokenAddress = `xcsh_token.${binding.nodeName.replaceAll('-', '_')}`;
  const selections = {
    [siteAddress]: ['name', 'namespace', 'labels', 'creation_identity_sha256'],
    [tokenAddress]: ['name', 'namespace', 'labels', 'creation_identity_sha256', 'site_name', 'type'],
  };
  const readState = async () =>
    structuredClone(
      await input.reader.readAppliedResourceFields(receipt, selections, { ...input.environment }, input.signal),
    );
  const state = await readState();
  if (
    state.schemaVersion !== 1 ||
    state.planSha256 !== receipt.planSha256 ||
    !sha256.test(state.stateSha256) ||
    typeof state.lineage !== 'string' ||
    !state.lineage ||
    !Number.isSafeInteger(state.serial) ||
    state.serial < 1 ||
    Object.keys(state.resources).sort().join(',') !== [siteAddress, tokenAddress].sort().join(',')
  )
    throw new Error('Original Terraform bootstrap applied state snapshot differs');
  const site = decodeEvidenceObject(input.site.bytes),
    token = decodeEvidenceObject(input.token.bytes);
  const siteState = object(state.resources[siteAddress]),
    tokenState = object(state.resources[tokenAddress]);
  const siteUid = creation(siteState, site, binding.siteName),
    tokenUid = creation(tokenState, token, binding.tokenName);
  const declared = { 'xcsh-deployment': binding.deploymentName, 'xcsh-engine': 'terraform' };
  labels(siteState, site, declared, true);
  labels(tokenState, token, { ...declared, 'xcsh-node': binding.nodeName }, false);
  const gcp = object(object(site.spec, 'GCP Site').gcp, 'GCP'),
    notManaged = object(gcp.not_managed, 'GCP not-managed');
  if (
    Object.keys(gcp).join(',') !== 'not_managed' ||
    Object.keys(notManaged).join(',') !== 'node_list' ||
    !Array.isArray(notManaged.node_list)
  )
    throw new Error('Original GCP not-managed Site wire mapping required');
  if (tokenState.site_name !== binding.siteName || tokenState.type !== 1)
    throw new Error('Original Terraform bootstrap token Site binding differs');
  await platform.inspect(input.site, input.token, { ...binding, siteUid, tokenUid });
  input.signal?.throwIfAborted();
  await platform.assertBody(input.site);
  await platform.assertBody(input.token);
  const currentState = await readState();
  input.signal?.throwIfAborted();
  if (JSON.stringify(currentState) !== JSON.stringify(state))
    throw new Error('Original Terraform bootstrap state changed during collection');
  await platform.assertBody(input.site);
  await platform.assertBody(input.token);
  const bootstrap = await platform.inspect(input.site, input.token, { ...binding, siteUid, tokenUid });
  input.signal?.throwIfAborted();
  const common = {
    kind: 'original-gcp-terraform-bootstrap-candidate',
    planSha256: receipt.planSha256,
    stateSha256: state.stateSha256,
    stateLineage: state.lineage,
    stateSerial: state.serial,
    siteAddress,
    tokenAddress,
    bootstrap,
    creationOwnershipCorroborated: true,
    gcpWireCorroborated: true,
    bootstrapOwnershipQualified: false,
  };
  const value = Object.freeze({
    ...common,
    schemaVersion: 6,
    xcshProviderVersion: '15.17.16',
  });
  issued.set(value, { bootstrap, platform });
  return value;
}
async function readOriginalGcpTerraformBootstrapJwt(value) {
  const source = issued.get(value);
  if (!source) throw new Error('Original Terraform bootstrap candidate required');
  return source.platform.readJwt(source.bootstrap);
}
// plugins/terraform/src/index.ts
function factory(pi) {
  pi.setLabel('Terraform CE lifecycle execution');
  let contextStore;
  try {
    const authority = pi.settings?.get('xcsh.loginAuthority');
    if (authority === 'profile' || authority === 'environment') contextStore = 'login-profiles';
  } catch (error) {
    if (!(error instanceof TypeError) || !pi.settings) throw error;
    const legacy = pi.settings.get('xcsh.contextAuthority');
    if (legacy !== 'context' && legacy !== 'environment') throw error;
    contextStore = 'contexts';
  }
  const service = createCeTerraformService(() => requestPlatform(pi.events), {
    resolveRuntime: createInstalledRuntimeResolver(process.env, {
      capture: createInstalledGcpCaptureFactory2(),
      contextStore,
    }),
  });
  registerCeTerraformService(pi.events, {
    ...service,
    prepareGcpCaptureAccess: (owner, request) =>
      prepareInstalledGcpCaptureAccess(owner, request, {
        assertRuntime: assertInstalledRuntime2,
        assertSshClients: assertInstalledGcpSshClientSetup,
        platform: () => requestPlatform(pi.events),
        prepare: prepareOriginalGcpCampaignAccess,
      }),
    bindGcpCaptureAccess: async (owner, binding) => {
      owner = structuredClone(owner);
      binding = structuredClone(binding);
      if (owner.provider !== 'gcp' || owner.engine !== 'terraform')
        throw new Error('GCP Terraform access scope required');
      const platform = await requestPlatform(pi.events);
      await bindOriginalGcpCampaignAccess(await platform.storage(owner), binding);
    },
    assertNewRuntime: async (provider) => {
      if (provider === 'gcp') {
        await assertInstalledRuntime2();
        await assertInstalledGcpSshClientSetup();
      }
    },
  });
}

export {
  acknowledgeOriginalApplyGroupClosure2 as acknowledgeOriginalApplyGroupClosure,
  assertInstalledRuntime2 as assertInstalledRuntime,
  assertOriginalApplyGcpInventoryCallback2 as assertOriginalApplyGcpInventoryCallback,
  assertOriginalApplyGroupClosed2 as assertOriginalApplyGroupClosed,
  assertOriginalGcpCeHostTrustContext2 as assertOriginalGcpCeHostTrustContext,
  assertOriginalGcpCeWireKeysContext2 as assertOriginalGcpCeWireKeysContext,
  assertOriginalGcpInventoryInputs2 as assertOriginalGcpInventoryInputs,
  assertOriginalGcpInventoryScope2 as assertOriginalGcpInventoryScope,
  assertOriginalGcpObserverClientAbiContext2 as assertOriginalGcpObserverClientAbiContext,
  assertOriginalGcpObserverClientAbiRenewalContext2 as assertOriginalGcpObserverClientAbiRenewalContext,
  assertOriginalGcpObserverClientInstallationContext2 as assertOriginalGcpObserverClientInstallationContext,
  assertOriginalGcpObserverInsertContext2 as assertOriginalGcpObserverInsertContext,
  assertOriginalGcpPreapplyBootstrapContext2 as assertOriginalGcpPreapplyBootstrapContext,
  assertOriginalInstalledGcpCloudReader2 as assertOriginalInstalledGcpCloudReader,
  assertOriginalInstalledGcpFinalImageReader2 as assertOriginalInstalledGcpFinalImageReader,
  assertOriginalQualifiedGcpObserverClientsContext2 as assertOriginalQualifiedGcpObserverClientsContext,
  assertOriginalReaderGroupClosure2 as assertOriginalReaderGroupClosure,
  assertOriginalReaderGroupInputs2 as assertOriginalReaderGroupInputs,
  bindOriginalGcpObserverFinalImage2 as bindOriginalGcpObserverFinalImage,
  bindOriginalQualifiedGcpCeObserverScanContext2 as bindOriginalQualifiedGcpCeObserverScanContext,
  captureOriginalGcpObserverImage2 as captureOriginalGcpObserverImage,
  checkoutOriginalGcpPreapplyBootstrap2 as checkoutOriginalGcpPreapplyBootstrap,
  closeOriginalGcpCeKeyScanCommand2 as closeOriginalGcpCeKeyScanCommand,
  closeOriginalGcpInventoryScope2 as closeOriginalGcpInventoryScope,
  closeOriginalGcpObserverClientAbiCommand2 as closeOriginalGcpObserverClientAbiCommand,
  closeOriginalGcpObserverClientAbiRenewalCommand2 as closeOriginalGcpObserverClientAbiRenewalCommand,
  closeOriginalGcpObserverClientInstallation2 as closeOriginalGcpObserverClientInstallation,
  collectInstalledCeInsertWitnesses2 as collectInstalledCeInsertWitnesses,
  collectInstalledObserverInsertWitnesses2 as collectInstalledObserverInsertWitnesses,
  collectInstalledOriginalAccessReaderSource2 as collectInstalledOriginalAccessReaderSource,
  collectInstalledOriginalAccessReaderSources2 as collectInstalledOriginalAccessReaderSources,
  collectInstalledOriginalBootstrapReaderSources2 as collectInstalledOriginalBootstrapReaderSources,
  collectInstalledOriginalCeAudit2 as collectInstalledOriginalCeAudit,
  collectInstalledOriginalGuestReaderClosures2 as collectInstalledOriginalGuestReaderClosures,
  collectInstalledOriginalGuestRound2 as collectInstalledOriginalGuestRound,
  collectInstalledOriginalObserverAudit2 as collectInstalledOriginalObserverAudit,
  collectInstalledOriginalXcshReaderClosures2 as collectInstalledOriginalXcshReaderClosures,
  collectOriginalBootstrapPublisherSource2 as collectOriginalBootstrapPublisherSource,
  collectOriginalEarlyGcpInsertIdentity2 as collectOriginalEarlyGcpInsertIdentity,
  collectOriginalEarlyGcpSerialEvidence2 as collectOriginalEarlyGcpSerialEvidence,
  collectOriginalEarlyGcpVmEvidence2 as collectOriginalEarlyGcpVmEvidence,
  collectOriginalFinalGcpSerialEvidence2 as collectOriginalFinalGcpSerialEvidence,
  collectOriginalGcpInsertWitnesses2 as collectOriginalGcpInsertWitnesses,
  collectOriginalGcpObserverInsertIdentity2 as collectOriginalGcpObserverInsertIdentity,
  collectOriginalGcpObserverSerialEvidence2 as collectOriginalGcpObserverSerialEvidence,
  collectOriginalGcpObserverVmEvidence2 as collectOriginalGcpObserverVmEvidence,
  collectOriginalGcpPreapplyBootstrap2 as collectOriginalGcpPreapplyBootstrap,
  collectOriginalGcpTerraformBootstrap,
  collectOriginalPreparedBootstrapPublisherSource2 as collectOriginalPreparedBootstrapPublisherSource,
  collectOriginalReaderGroupClosure2 as collectOriginalReaderGroupClosure,
  collectOriginalSignalFreeUnspawnedExecutions2 as collectOriginalSignalFreeUnspawnedExecutions,
  compileOriginalGcpCeTrustMaterial2 as compileOriginalGcpCeTrustMaterial,
  compileOriginalGcpObserverTrustMaterial2 as compileOriginalGcpObserverTrustMaterial,
  createInstalledCleanupExecutor2 as createInstalledCleanupExecutor,
  factory as default,
  GoogleHttpRpcTraceParser2 as GoogleHttpRpcTraceParser,
  handoffOriginalEarlyGcpVmEvidence2 as handoffOriginalEarlyGcpVmEvidence,
  inspectOriginalGcpInsertBodies2 as inspectOriginalGcpInsertBodies,
  inspectOriginalGcpInventoryScope2 as inspectOriginalGcpInventoryScope,
  joinOriginalGcpBootstrapVm2 as joinOriginalGcpBootstrapVm,
  joinOriginalGcpInsertAuditEvidence2 as joinOriginalGcpInsertAuditEvidence,
  joinOriginalGcpVmEvidence2 as joinOriginalGcpVmEvidence,
  joinOriginalXcshCreationBody2 as joinOriginalXcshCreationBody,
  monitorOriginalInputs2 as monitorOriginalInputs,
  openGcpCeHostTrustReader2 as openGcpCeHostTrustReader,
  openGcpCeWireKeyReader2 as openGcpCeWireKeyReader,
  openGcpCloudSerialReader2 as openGcpCloudSerialReader,
  openGcpObserverClientAbi2 as openGcpObserverClientAbi,
  openGcpObserverClientAbiRenewal2 as openGcpObserverClientAbiRenewal,
  openGcpObserverHostTrustReader2 as openGcpObserverHostTrustReader,
  openGcpObserverImageReader2 as openGcpObserverImageReader,
  openGcpObserverWireKeyReader2 as openGcpObserverWireKeyReader,
  openInstalledApplyTraceStage2 as openInstalledApplyTraceStage,
  openInstalledBootstrapCapture2 as openInstalledBootstrapCapture,
  openInstalledDeleteCapture2 as openInstalledDeleteCapture,
  openInstalledFinalGuestWorker2 as openInstalledFinalGuestWorker,
  openInstalledGcpGuestBinding2 as openInstalledGcpGuestBinding,
  openInstalledGcpObserverImageReader2 as openInstalledGcpObserverImageReader,
  openInstalledGuestWorker2 as openInstalledGuestWorker,
  openInstalledInitialInventory2 as openInstalledInitialInventory,
  openInstalledProviderReader2 as openInstalledProviderReader,
  openInstalledVmCapture2 as openInstalledVmCapture,
  openInstalledXcshCreationReader2 as openInstalledXcshCreationReader,
  openOriginalGcpCeKeyScanCommand2 as openOriginalGcpCeKeyScanCommand,
  openOriginalGcpCeSliTarget2 as openOriginalGcpCeSliTarget,
  openOriginalGcpObserverClientAbiCommand2 as openOriginalGcpObserverClientAbiCommand,
  openOriginalGcpObserverClientAbiRenewalCommand2 as openOriginalGcpObserverClientAbiRenewalCommand,
  openOriginalGcpObserverClientInstallation2 as openOriginalGcpObserverClientInstallation,
  owned as readOwnedInstalledInput,
  persistOriginalReaderGroupSet2 as persistOriginalReaderGroupSet,
  prepareOriginalGcpInventoryScope2 as prepareOriginalGcpInventoryScope,
  publishOriginalGcpBootstrapGrant2 as publishOriginalGcpBootstrapGrant,
  readCaptureCleanupAttemptResourceFields2 as readCaptureCleanupAttemptResourceFields,
  readOriginalApplyGcpInventory2 as readOriginalApplyGcpInventory,
  readOriginalEarlyGcpInsertBodies2 as readOriginalEarlyGcpInsertBodies,
  readOriginalEarlyGcpInsertIdentity2 as readOriginalEarlyGcpInsertIdentity,
  readOriginalEarlyGcpSerialSource2 as readOriginalEarlyGcpSerialSource,
  readOriginalEarlyGcpVmEvidence2 as readOriginalEarlyGcpVmEvidence,
  readOriginalExecutionPrefix2 as readOriginalExecutionPrefix,
  readOriginalFinalGcpSerialSource2 as readOriginalFinalGcpSerialSource,
  readOriginalFinalGcpVmEvidence2 as readOriginalFinalGcpVmEvidence,
  readOriginalGcpCeHostTrust2 as readOriginalGcpCeHostTrust,
  readOriginalGcpCeKeyScanCommand2 as readOriginalGcpCeKeyScanCommand,
  readOriginalGcpCeSliSerialSource2 as readOriginalGcpCeSliSerialSource,
  readOriginalGcpCeSliTarget2 as readOriginalGcpCeSliTarget,
  readOriginalGcpCeTrustMaterial2 as readOriginalGcpCeTrustMaterial,
  readOriginalGcpCeWireKeys2 as readOriginalGcpCeWireKeys,
  readOriginalGcpInsertWitnesses2 as readOriginalGcpInsertWitnesses,
  readOriginalGcpObserverClientAbi2 as readOriginalGcpObserverClientAbi,
  readOriginalGcpObserverClientAbiRenewal2 as readOriginalGcpObserverClientAbiRenewal,
  readOriginalGcpObserverClientAbiRenewalCommand2 as readOriginalGcpObserverClientAbiRenewalCommand,
  readOriginalGcpObserverClientInstallation2 as readOriginalGcpObserverClientInstallation,
  readOriginalGcpObserverHostTrust2 as readOriginalGcpObserverHostTrust,
  readOriginalGcpObserverImageEvidence2 as readOriginalGcpObserverImageEvidence,
  readOriginalGcpObserverInsertIdentity2 as readOriginalGcpObserverInsertIdentity,
  readOriginalGcpObserverSerialSource2 as readOriginalGcpObserverSerialSource,
  readOriginalGcpObserverTrustMaterial2 as readOriginalGcpObserverTrustMaterial,
  readOriginalGcpObserverVmEvidence2 as readOriginalGcpObserverVmEvidence,
  readOriginalGcpObserverWireKeys2 as readOriginalGcpObserverWireKeys,
  readOriginalGcpPreapplyBootstrapJwt2 as readOriginalGcpPreapplyBootstrapJwt,
  readOriginalGcpTerraformBootstrapJwt,
  readOriginalGoogleHttpResponseSource2 as readOriginalGoogleHttpResponseSource,
  readOriginalGoogleHttpRpcSource2 as readOriginalGoogleHttpRpcSource,
  readOriginalInstalledProviderWindow2 as readOriginalInstalledProviderWindow,
  readOriginalInstalledProviderWindowClock2 as readOriginalInstalledProviderWindowClock,
  readOriginalInstalledXcshCreation2 as readOriginalInstalledXcshCreation,
  readOriginalQualifiedGcpCeObserverScanContext2 as readOriginalQualifiedGcpCeObserverScanContext,
  readOriginalTerraformApplyHookSource2 as readOriginalTerraformApplyHookSource,
  readOriginalXcshCreationBody2 as readOriginalXcshCreationBody,
  readOriginalXcshCreationBodyProviderProfile2 as readOriginalXcshCreationBodyProviderProfile,
  scheduleInstalledBeforeGuestRound2 as scheduleInstalledBeforeGuestRound,
  TerraformApplyHookParser2 as TerraformApplyHookParser,
};
