import { prepareInstalledGcpCaptureAccess } from './installed-access-preparation';

// Read-only installed admission uses the same bundled implementation as registered setup.

export { collectOriginalBootstrapPublisherSource } from './bootstrap-grant-publication';
export {
  collectOriginalGcpTerraformBootstrap,
  type OriginalGcpTerraformBootstrapEvidence,
  readOriginalGcpTerraformBootstrapJwt,
} from './gcp-bootstrap-evidence';
export { joinOriginalGcpBootstrapVm } from './gcp-bootstrap-vm-binding';
export { assertOriginalInstalledGcpCloudReader, openGcpCloudSerialReader } from './gcp-cloud-serial-reader';
export {
  assertOriginalGcpPreapplyBootstrapContext,
  collectOriginalGcpPreapplyBootstrap,
  type OriginalGcpPreapplyBootstrapEvidence,
  readOriginalGcpPreapplyBootstrapJwt,
} from './gcp-preapply-bootstrap';
export { checkoutOriginalGcpPreapplyBootstrap } from './gcp-preapply-checkout';
export {
  collectInstalledOriginalBootstrapReaderSources,
  openInstalledBootstrapCapture,
} from './installed-bootstrap-capture';
export { openInstalledGcpGuestBinding } from './installed-guest-binding';
export {
  collectInstalledOriginalGuestReaderClosures,
  collectInstalledOriginalGuestRound,
  openInstalledFinalGuestWorker,
  openInstalledGuestWorker,
} from './installed-guest-worker';
export { assertInstalledRuntime, readOwnedInstalledInput } from './installed-runtime';
export { openInstalledXcshCreationReader, readOriginalInstalledXcshCreation } from './installed-xcsh-creation-reader';
export {
  assertOriginalGcpInventoryInputs,
  assertOriginalGcpInventoryScope,
  closeOriginalGcpInventoryScope,
  inspectOriginalGcpInventoryScope,
  prepareOriginalGcpInventoryScope,
} from './original-gcp-inventory-scope';
export { monitorOriginalInputs } from './original-input-monitor';
export {
  collectOriginalPreparedBootstrapPublisherSource,
  publishOriginalGcpBootstrapGrant,
} from './prepared-creation-scope';
export { collectOriginalSignalFreeUnspawnedExecutions } from './signal-free-executor';
export {
  joinOriginalXcshCreationBody,
  readOriginalXcshCreationBody,
  readOriginalXcshCreationBodyProviderProfile,
} from './xcsh-creation-body';

import type { CeEventBus } from '../../platform/src/ce/service';
import { bindOriginalGcpCampaignAccess, prepareOriginalGcpCampaignAccess } from './gcp-campaign-access';
import { createInstalledGcpCaptureFactory } from './installed-capture-factory';
import { assertInstalledRuntime, createInstalledRuntimeResolver } from './installed-runtime';
import { assertInstalledGcpSshClientSetup } from './installed-ssh-clients';
import { createCeTerraformService, registerCeTerraformService, requestPlatform } from './service';

export default function factory(pi: {
  events: CeEventBus;
  setLabel(label: string): void;
  settings?: { get(key: string): unknown };
}): void {
  pi.setLabel('Terraform CE lifecycle execution');
  let contextStore: 'contexts' | 'login-profiles' | undefined;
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
      capture: createInstalledGcpCaptureFactory(),
      contextStore,
    }),
  });
  registerCeTerraformService(pi.events, {
    ...service,
    prepareGcpCaptureAccess: (owner, request) =>
      prepareInstalledGcpCaptureAccess(owner, request, {
        assertRuntime: assertInstalledRuntime,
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
    assertNewRuntime: async (provider: string) => {
      if (provider === 'gcp') {
        await assertInstalledRuntime();
        await assertInstalledGcpSshClientSetup();
      }
    },
  });
}

export {
  closeOriginalGcpCeKeyScanCommand,
  openOriginalGcpCeKeyScanCommand,
  readOriginalGcpCeKeyScanCommand,
} from './gcp-ce-keyscan-command';
export {
  bindOriginalQualifiedGcpCeObserverScanContext,
  openOriginalGcpCeSliTarget,
  readOriginalGcpCeSliSerialSource,
  readOriginalGcpCeSliTarget,
  readOriginalQualifiedGcpCeObserverScanContext,
} from './gcp-ce-sli-target';
export {
  assertOriginalGcpCeWireKeysContext,
  type OriginalGcpCeWireKeys,
  openGcpCeWireKeyReader,
  readOriginalGcpCeWireKeys,
} from './gcp-ce-wire-key-reader';
export {
  GoogleHttpRpcTraceParser,
  readOriginalGoogleHttpResponseSource,
  readOriginalGoogleHttpRpcSource,
} from './gcp-http-rpc-trace';
export {
  collectInstalledOriginalCeAudit,
  collectInstalledOriginalObserverAudit,
  joinOriginalGcpInsertAuditEvidence,
  type OriginalGcpInsertAuditJoinInput,
} from './gcp-insert-audit-evidence';
export {
  collectOriginalEarlyGcpInsertIdentity,
  collectOriginalGcpInsertWitnesses,
  inspectOriginalGcpInsertBodies,
  readOriginalEarlyGcpInsertBodies,
  readOriginalEarlyGcpInsertIdentity,
  readOriginalGcpInsertWitnesses,
} from './gcp-insert-evidence';
export {
  assertOriginalGcpObserverClientAbiContext,
  openGcpObserverClientAbi,
  readOriginalGcpObserverClientAbi,
} from './gcp-observer-client-abi';
export {
  closeOriginalGcpObserverClientAbiCommand,
  openOriginalGcpObserverClientAbiCommand,
} from './gcp-observer-client-abi-command';
export {
  assertOriginalGcpObserverClientAbiRenewalContext,
  type OriginalGcpObserverClientAbiRenewal,
  openGcpObserverClientAbiRenewal,
  readOriginalGcpObserverClientAbiRenewal,
} from './gcp-observer-client-abi-renewal';
export {
  closeOriginalGcpObserverClientAbiRenewalCommand,
  openOriginalGcpObserverClientAbiRenewalCommand,
  readOriginalGcpObserverClientAbiRenewalCommand,
} from './gcp-observer-client-abi-renewal-command';
export {
  assertOriginalGcpObserverClientInstallationContext,
  closeOriginalGcpObserverClientInstallation,
  type OriginalGcpObserverClientInstallation,
  openOriginalGcpObserverClientInstallation,
  readOriginalGcpObserverClientInstallation,
} from './gcp-observer-client-delivery';
export {
  assertOriginalGcpCeHostTrustContext,
  openGcpCeHostTrustReader,
  openGcpObserverHostTrustReader,
  readOriginalGcpCeHostTrust,
  readOriginalGcpObserverHostTrust,
} from './gcp-observer-host-trust-reader';
export {
  assertOriginalInstalledGcpFinalImageReader,
  captureOriginalGcpObserverImage,
  openGcpObserverImageReader,
  openInstalledGcpObserverImageReader,
  readOriginalGcpObserverImageEvidence,
} from './gcp-observer-image';
export {
  assertOriginalGcpObserverInsertContext,
  bindOriginalGcpObserverFinalImage,
  collectOriginalGcpObserverInsertIdentity,
  collectOriginalGcpObserverSerialEvidence,
  collectOriginalGcpObserverVmEvidence,
  type OriginalGcpObserverInsertIdentity,
  type OriginalGcpObserverInsertInput,
  type OriginalGcpObserverVmEvidence,
  type OriginalGcpObserverVmInput,
  readOriginalGcpObserverInsertIdentity,
  readOriginalGcpObserverSerialSource,
  readOriginalGcpObserverVmEvidence,
} from './gcp-observer-insert-evidence';
export { assertOriginalQualifiedGcpObserverClientsContext } from './gcp-observer-qualified-clients';
export {
  compileOriginalGcpCeTrustMaterial,
  compileOriginalGcpObserverTrustMaterial,
  readOriginalGcpCeTrustMaterial,
  readOriginalGcpObserverTrustMaterial,
} from './gcp-observer-trust-material';
export {
  type OriginalGcpObserverWireKeys,
  openGcpObserverWireKeyReader,
  readOriginalGcpObserverWireKeys,
} from './gcp-observer-wire-key-reader';
export {
  collectOriginalEarlyGcpSerialEvidence,
  collectOriginalEarlyGcpVmEvidence,
  collectOriginalFinalGcpSerialEvidence,
  handoffOriginalEarlyGcpVmEvidence,
  joinOriginalGcpVmEvidence,
  type OriginalFinalGcpVmEvidence,
  type OriginalFinalGcpVmHandoffInput,
  type OriginalGcpSerialSource,
  type OriginalGcpVmJoinInput,
  readOriginalEarlyGcpSerialSource,
  readOriginalEarlyGcpVmEvidence,
  readOriginalFinalGcpSerialSource,
  readOriginalFinalGcpVmEvidence,
} from './gcp-vm-evidence';
export { acknowledgeOriginalApplyGroupClosure, assertOriginalApplyGroupClosed } from './installed-apply-controller';
export { openInstalledApplyTraceStage } from './installed-apply-trace-stage';
export { scheduleInstalledBeforeGuestRound } from './installed-before-guest-round';
export { collectInstalledCeInsertWitnesses } from './installed-ce-insert-witnesses';
export { createInstalledCleanupExecutor } from './installed-cleanup-executor';
export { openInstalledDeleteCapture } from './installed-delete-capture';
export {
  assertOriginalApplyGcpInventoryCallback,
  openInstalledInitialInventory,
  readOriginalApplyGcpInventory,
} from './installed-initial-inventory';
export { collectInstalledObserverInsertWitnesses } from './installed-observer-insert-witnesses';
export {
  openInstalledProviderReader,
  readOriginalInstalledProviderWindow,
  readOriginalInstalledProviderWindowClock,
} from './installed-provider-reader';
export { type InstalledVmCaptureInput, openInstalledVmCapture } from './installed-vm-capture';
export { collectInstalledOriginalXcshReaderClosures } from './installed-xcsh-creation-reader';
export {
  collectInstalledOriginalAccessReaderSource,
  collectInstalledOriginalAccessReaderSources,
} from './original-access-reader-source';
export { readOriginalExecutionPrefix } from './original-output-stream';
export {
  assertOriginalReaderGroupClosure,
  assertOriginalReaderGroupInputs,
  collectOriginalReaderGroupClosure,
  persistOriginalReaderGroupSet,
} from './original-reader-group-closure';
export { readCaptureCleanupAttemptResourceFields } from './runner';
export { readOriginalTerraformApplyHookSource, TerraformApplyHookParser } from './terraform-apply-hooks';
