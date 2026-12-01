import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { CeDeploymentStore, CeImmutableRecord } from '../../../platform/src/ce/deployment-store';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import { fundingBinding, type GcpDeploymentSources } from './deployment-review';
import { fingerprint } from './discovery';
import { initialGcpPlanStage } from './initial-plan-diagnostics';
import {
  assertInitialGcpQualificationScope,
  collectInitialGcpQualificationPrerequisites,
} from './initial-qualification';
import { translateGcpTerraformObserverSiteCompute } from './observer-plan';
import { planGcpCe } from './planner';
import { assertGcpTerraformRequestReason } from './request-reason';
import { assertPublicTerraformContext } from './terraform-context';
import { GCP_OBSERVER_TERRAFORM_ARTIFACTS, resolveGcpTerraformArtifacts } from './terraform-public-artifacts';
import { type PublicTerraformOwnership, publicTerraformAddresses } from './terraform-public-ownership';
import { verifyPublicTerraformLiveOwnership } from './terraform-public-teardown';
import type { GcpTerraformInputs } from './terraform-session';
import { assertGcpTerraformOwnedTransition, type GcpTerraformTeardownRuntime } from './terraform-teardown';
import type { GcpCeIntent } from './types';

export type InitialGcpQualificationRuntime = GcpTerraformTeardownRuntime & {
  store: CeDeploymentStore;
  /** Compiled captured-cleanup provenance; public intent arguments cannot supply this capability. */
  initialCleanupPersistence?: {
    readonly reference: CeImmutableRecord;
    persistReview(record: CeImmutableRecord, approvedPlanHash: string): Promise<CeImmutableRecord>;
  };
  /** Compiled cleanup-only reader over monitored original configuration bytes.
   * It permits partial-outcome inspection without executing the stale runner. */
  readonly readCleanupConfigurationSha256?: () => Promise<string>;
};
const bytesHash = (value: string) => createHash('sha256').update(value).digest('hex');

/** The actual stored inputs and original runner configuration, never conversational receipts. */
export async function readInitialGcpQualificationBinding(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  readCleanupConfiguration?: () => Promise<string>,
) {
  const scope = assertInitialGcpQualificationScope(intent);
  await runtime.store.verify();
  const owner = runtime.store.owner;
  if (
    owner.provider !== 'gcp' ||
    owner.engine !== 'terraform' ||
    owner.account !== intent.project ||
    owner.region !== intent.region ||
    owner.deploymentId !== intent.deploymentName
  )
    throw new Error('Initial qualification storage owner differs');
  const saved = (await runtime.store.read('gcp-terraform-session-inputs.json')) as {
    schemaVersion?: number;
    inputs?: GcpTerraformInputs;
  };
  const identity = (await runtime.store.read('gcp-terraform-input-identity.json')) as {
    schemaVersion?: number;
    engine?: string;
    platformContext?: string;
    intent?: GcpCeIntent;
    intentFingerprint?: string;
    configurationFingerprint?: string;
    providerLockSha256?: string;
    requestReasonFingerprint?: string;
  };
  if (
    saved.schemaVersion !== 1 ||
    !saved.inputs ||
    saved.inputs.configurationVersion !== 3 ||
    identity.schemaVersion !== 1 ||
    identity.engine !== 'terraform' ||
    fingerprint(saved.inputs.intent) !== fingerprint(intent) ||
    fingerprint(identity.intent) !== fingerprint(intent) ||
    identity.intentFingerprint !== fingerprint(intent) ||
    identity.platformContext !== intent.platformContext
  )
    throw new Error('Original initial qualification intent binding differs');
  const artifacts = resolveGcpTerraformArtifacts(saved.inputs);
  if (
    fingerprint(artifacts) !== fingerprint(GCP_OBSERVER_TERRAFORM_ARTIFACTS) ||
    identity.providerLockSha256 !== artifacts.expectedLockSha256 ||
    bytesHash(saved.inputs.providerLock) !== artifacts.expectedLockSha256.slice(7)
  )
    throw new Error('Original initial qualification artifact binding differs');
  assertGcpTerraformRequestReason(saved.inputs.requestReason, intent, artifacts.versions.google);
  if (identity.requestReasonFingerprint !== fingerprint(saved.inputs.requestReason))
    throw new Error('Original initial qualification request reason differs');
  if (!intent.observer) throw new Error('Initial observer required');
  const translated = translateGcpTerraformObserverSiteCompute(
    intent,
    artifacts.versions,
    intent.observer,
    saved.inputs.requestReason,
  );
  if (
    identity.configurationFingerprint !== fingerprint(translated.configuration) ||
    fingerprint(scope.inventory.all) !== fingerprint(publicTerraformAddresses(intent).sort())
  )
    throw new Error('Original initial qualification configuration differs');
  if (!runtime.session.readConfigurationSha256) throw new Error('Original configuration inspection required');
  const configurationSha256 = await (
    readCleanupConfiguration ?? runtime.session.readConfigurationSha256.bind(runtime.session)
  )();
  if (configurationSha256 !== bytesHash(JSON.stringify(translated.configuration)))
    throw new Error('Original initial qualification configuration bytes differ');
  const platformContextHash = await assertPublicTerraformContext(runtime, intent);
  const credential = runtime.environment.XCSH_API_TOKEN;
  if (typeof credential !== 'string' || !credential) throw new Error('Original scoped Platform credential unavailable');
  return {
    inputFingerprint: fingerprint(saved),
    configurationSha256,
    providerLockSha256: artifacts.expectedLockSha256.slice(7),
    platformContextHash,
    platformCredentialSha256: bytesHash(credential),
  };
}

/** Review only. Applying and cleanup require their own single-use, original-source authorization. */
export async function planInitialGcpQualification(
  runtime: InitialGcpQualificationRuntime,
  intent: GcpCeIntent,
  sources: GcpDeploymentSources,
  signal?: AbortSignal,
) {
  intent = structuredClone(intent);
  const scope = assertInitialGcpQualificationScope(intent);
  const release = await acquireProcessLock(join(runtime.store.directory, '.gcp-initial-qualification-lock'));
  try {
    for (const name of ['immutable-gcp-initial-authorization.json', 'gcp-tf-deploy-original-authorization.json']) {
      try {
        await runtime.store.read(name);
        throw new Error('Original authorization must resume without replanning');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    const current = await initialGcpPlanStage(
      'prerequisites',
      () => collectInitialGcpQualificationPrerequisites(intent, sources, signal),
      signal,
    );
    const binding = await initialGcpPlanStage(
      'original-inputs',
      () => readInitialGcpQualificationBinding(runtime, intent),
      signal,
    );
    const empty: PublicTerraformOwnership = {
      schemaVersion: 3,
      intentFingerprint: fingerprint(intent),
      receiptFingerprint: '',
      state: { sha256: '', lineage: '', serial: 0 },
      projectionHash: '',
      addresses: [],
      resources: [],
      platform: {},
      complete: false,
    };
    const absent = await initialGcpPlanStage(
      'initial-absences',
      () => verifyPublicTerraformLiveOwnership(runtime, intent, empty, signal),
      signal,
    );
    if (fingerprint(absent.sort()) !== fingerprint(scope.inventory.all))
      throw new Error('Complete independent21-resource initial absence inventory required');
    const observedAt = new Date().toISOString();
    const savedPlan = await initialGcpPlanStage(
      'saved-plan',
      () => runtime.session.plan(runtime.environment, signal),
      signal,
    );
    if (savedPlan.schemaVersion !== 1) throw new Error('Current saved-plan schema required');
    if (Date.now() - Date.parse(observedAt) > 300000) throw new Error('Initial absence evidence is stale');
    assertGcpTerraformOwnedTransition(intent, savedPlan, 'deploy', scope.inventory.all);
    if (
      savedPlan.configurationSha256 !== binding.configurationSha256 ||
      savedPlan.providerLockSha256 !== binding.providerLockSha256
    )
      throw new Error('Saved initial plan configuration or lock differs');
    if (fingerprint(binding) !== fingerprint(await readInitialGcpQualificationBinding(runtime, intent)))
      throw new Error('Initial qualification inputs changed during planning');
    const prerequisites = current.prerequisites;
    planGcpCe(
      intent,
      prerequisites.discovery,
      Date.now(),
      prerequisites.policy,
      prerequisites.preflight,
      prerequisites.funding,
    );
    const body = {
      schemaVersion: 1 as const,
      kind: 'initial-gcp-terraform-ha-review' as const,
      operation: 'deploy' as const,
      engine: 'terraform' as const,
      intentFingerprint: fingerprint(intent),
      scope,
      apiRelease: prerequisites.boundary.release,
      contractFingerprint: prerequisites.boundary.fingerprint,
      policyReceipt: prerequisites.policy,
      funding: fundingBinding(prerequisites.funding),
      byolAuthorizationHash: prerequisites.byol.authorizationHash,
      discoveryFingerprint: fingerprint(prerequisites.discovery),
      preflightFingerprint: fingerprint(prerequisites.preflight),
      binding,
      absences: { addresses: absent, observedAt },
      savedPlan,
      createdAt: new Date().toISOString(),
      approval: 'required' as const,
      executionAuthorized: false as const,
      publicationQualified: false as const,
    };
    const review = { ...body, planHash: fingerprint(body) };
    const record = await initialGcpPlanStage(
      'immutable-review',
      () =>
        runtime.store.writeImmutableBytes(
          `immutable-gcp-initial-review-${review.planHash.slice(7)}.json`,
          Buffer.from(JSON.stringify(review)),
        ),
      signal,
    );
    return { review, record };
  } finally {
    await release();
  }
}
