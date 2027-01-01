import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sanitizeAzureText } from '../az/evidence';
import { type AzExecApi, withAzCancellation } from '../az/exec';
import type { PluginInterface } from '../az/types';
import {
  assertActionOwnership,
  assertApplyAllowed,
  assertObservationFresh,
  changesBrownfield,
  changesComputeCapacity,
  nonCapacityFingerprint,
  reconcileInterruptedAction,
  resolveActionArgs,
  verifyBrownfieldResult,
} from '../ce/apply';
import {
  type AzureCeToolContext,
  loadBrownfieldBaseline,
  loadCheckpoint,
  loadPlanArtifact,
  saveCheckpoint,
} from '../ce/artifacts';
import { canonicalStringify, fingerprintObservation, sha256Hex } from '../ce/canonical';
import { renderCeCloudInit } from '../ce/cloud-init';
import { discoverAzureCompute } from '../ce/discovery';
import { consumeBootstrapRef } from '../ce/token-consumer';
import type { AzureCeAction, AzureCeCheckpoint, AzureCePlan } from '../ce/types';
import { AZURE_CE_SCHEMA_VERSION } from '../ce/types';
import { makeExecApi } from './shared';

interface ApplyParams {
  planId: string;
  planSha256: string;
  bootstrapRefs?: Array<{ node: number; reference: string }>;
  f5Evidence?: { healthyNodes?: number[]; bgpEstablished?: boolean; trafficHealthy?: boolean };
}

async function privateIp(api: AzExecApi, plan: AzureCePlan, node: number, nicIndex: number): Promise<string> {
  const result = await api.exec('az', [
    'network',
    'nic',
    'show',
    '--resource-group',
    plan.intent.resourceGroup,
    '--name',
    `${plan.deploymentName}-${node}-nic${nicIndex}`,
    '--query',
    'ipConfigurations[0].privateIPAddress',
    '--output',
    'tsv',
    '--subscription',
    plan.subscription.id,
  ]);
  if (result.exitCode !== 0) throw new Error(`Unable to resolve CE node ${node} private IP`);
  const value = result.stdout.trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(value))
    throw new Error(`Azure returned an invalid private IP for CE node ${node}`);
  return value;
}

async function replacementsFor(args: string[], api: AzExecApi, plan: AzureCePlan): Promise<Record<string, string>> {
  const replacements: Record<string, string> = {};
  for (const arg of args) {
    const match = /^__NODE_(\d+)_(SLI|DATA)_PRIVATE_IP__$/.exec(arg);
    if (!match || replacements[arg]) continue;
    const nicIndex = plan.nics.length > 1 ? 1 : 0;
    replacements[arg] = await privateIp(api, plan, Number(match[1]), nicIndex);
  }
  return replacements;
}

const applying = new Set<string>();

class ActionFailure extends Error {
  constructor(
    message: string,
    readonly evidence: NonNullable<AzureCeCheckpoint['failure']>,
  ) {
    super(message);
  }
}

function diagnose(message: string): ActionFailure {
  return new ActionFailure(message, { kind: 'ambiguous', nextStep: 'diagnose' });
}

async function executeApply(params: ApplyParams, ctx: AzureCeToolContext, api: AzExecApi, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { plan, observation } = await loadPlanArtifact(ctx.sessionManager, params.planId, params.planSha256);
  assertApplyAllowed(plan, {
    planId: params.planId,
    planSha256: params.planSha256,
    hasUI: ctx.hasUI,
    env: process.env,
  });
  const existing = await loadCheckpoint(ctx.sessionManager, plan.planId, plan.planSha256);
  const completed = existing?.completedActionIds ?? [];
  const next = plan.actions[completed.length];
  const inFlight =
    existing && Object.hasOwn(existing, 'inFlightActionId')
      ? existing.inFlightActionId
      : next?.mutates
        ? existing?.failedActionId
        : undefined;
  if (existing) {
    const expectedPrefix = plan.actions.slice(0, completed.length).map((action) => action.id);
    if (
      JSON.stringify(completed) !== JSON.stringify(expectedPrefix) ||
      (existing.failedActionId && existing.failedActionId !== next?.id) ||
      (inFlight && inFlight !== next?.id)
    )
      throw new Error('Persisted checkpoint is not an ordered prefix of the immutable plan');
    for (const fingerprint of [existing.observationFingerprint, existing.inFlightNonCapacityFingerprint]) {
      if (fingerprint && !/^[a-f0-9]{64}$/.test(fingerprint))
        throw new Error('Persisted checkpoint has an invalid observation fingerprint');
    }
  }
  const observe = () =>
    discoverAzureCompute(
      {
        subscriptionId: plan.subscription.id,
        publisher: plan.image.publisher,
        offer: plan.image.offer,
        plan: plan.image.plan,
        version: plan.image.version,
        vmSize: plan.vm.size,
        requiredNics: plan.nics.length,
        nodeCount: plan.topology.nodeCount,
        requireRouteServer: plan.routing.mode === 'route-server',
        brownfieldResourceIds: plan.intent.brownfield.resourceIds,
        deploymentName: plan.deploymentName,
        resourceGroup: plan.intent.resourceGroup,
      },
      api,
      fetch,
      signal,
    );
  let current = await observe();
  const baseline = await loadBrownfieldBaseline(ctx.sessionManager, plan.intent, current);
  if (baseline && canonicalStringify(baseline) !== canonicalStringify(plan.rollback.brownfieldRoutes))
    throw new Error('Create a fresh teardown plan from the verified deployment routing baseline');
  const pendingTerms = inFlight && next?.kind === 'marketplace-terms-accept';
  const legacyTerms =
    !existing?.observationFingerprint &&
    completed.includes(plan.actions.find((action) => action.kind === 'marketplace-terms-accept')?.id ?? '');
  const comparison =
    pendingTerms || legacyTerms
      ? { ...current, image: { ...current.image, termsAccepted: observation.image.termsAccepted } }
      : current;
  let capacityChanged = false;
  try {
    assertObservationFresh(plan, comparison, existing?.observationFingerprint);
  } catch (error) {
    if (!inFlight) throw error;
    if (
      !next ||
      !changesComputeCapacity(next) ||
      existing?.inFlightNonCapacityFingerprint !== nonCapacityFingerprint(plan, current)
    )
      throw diagnose(`Azure observations changed while action ${inFlight} was in flight`);
    capacityChanged = true;
  }

  signal?.throwIfAborted();
  if (ctx.hasUI) {
    const confirmed = await ctx.ui.confirm(
      'Apply immutable Azure CE plan',
      `${plan.planId}\n${plan.planSha256}\n${plan.actions.length - completed.length} action(s) remain.`,
    );
    signal?.throwIfAborted();
    if (!confirmed) throw new Error('Apply was not approved');
    if (plan.actions.some((action) => action.kind === 'marketplace-terms-accept' && !completed.includes(action.id))) {
      const terms = await ctx.ui.confirm(
        'Accept Azure Marketplace terms',
        `Accept the legal terms for ${plan.image.urn}?`,
      );
      signal?.throwIfAborted();
      if (!terms) throw new Error('Marketplace terms were not approved');
    }
    if (plan.intent.operation === 'teardown') {
      const destroy = await ctx.ui.confirm(
        'Tear down Customer Edge',
        `Drain routing, restore approved brownfield state, and delete only resources owned by ${plan.deploymentName}?`,
      );
      signal?.throwIfAborted();
      if (!destroy) throw new Error('Teardown was not approved');
    }
  }

  let checkpoint: AzureCeCheckpoint = {
    schemaVersion: AZURE_CE_SCHEMA_VERSION,
    planId: plan.planId,
    planSha256: plan.planSha256,
    completedActionIds: [...completed],
    inFlightActionId: inFlight ?? null,
    inFlightNonCapacityFingerprint: existing?.inFlightNonCapacityFingerprint,
    observationFingerprint: existing?.observationFingerprint,
    state: 'running',
  };
  const persist = async (updated: AzureCeCheckpoint) => {
    await saveCheckpoint(ctx.sessionManager, updated);
    checkpoint = updated;
  };

  for (const action of plan.actions.slice(completed.length)) {
    let launchDir: string | undefined;
    try {
      signal?.throwIfAborted();
      let confirmed = false;
      if (checkpoint.inFlightActionId === action.id) {
        const outcome = await reconcileInterruptedAction(plan, action, current, api);
        if (outcome === 'ambiguous' || (capacityChanged && outcome !== 'confirmed'))
          throw diagnose('Azure could not confirm the interrupted action or establish that it can be replayed safely');
        confirmed = outcome === 'confirmed';
      }
      let args: string[] | undefined;
      if (!confirmed) {
        await assertActionOwnership(plan, action, api);
        assertHealthEvidence(action, params.f5Evidence);
        if (action.command && action.args) {
          const replacements = await replacementsFor(action.args, api, plan);
          if (action.requiresBootstrap && action.node) {
            signal?.throwIfAborted();
            const reference = params.bootstrapRefs?.find((item) => item.node === action.node)?.reference;
            if (!reference) throw new Error(`A just-in-time bootstrap reference is required for node ${action.node}`);
            const token = await consumeBootstrapRef(reference, ctx.sessionManager.getSessionId());
            launchDir = await mkdtemp(join(tmpdir(), 'xcsh-azure-ce-launch-'));
            const bootstrapPath = join(launchDir, 'cloud-init.yaml');
            await writeFile(
              bootstrapPath,
              renderCeCloudInit({ siteName: plan.siteName, nodeName: `${plan.deploymentName}-${action.node}`, token }),
              { mode: 0o600 },
            );
            replacements.__BOOTSTRAP_FILE__ = bootstrapPath;
          }
          args = resolveActionArgs(action.args, plan.planSha256, replacements);
          signal?.throwIfAborted();
          if (action.mutates)
            await persist({
              ...checkpoint,
              inFlightActionId: action.id,
              inFlightNonCapacityFingerprint: changesComputeCapacity(action)
                ? nonCapacityFingerprint(plan, current)
                : undefined,
              failedActionId: undefined,
              failure: undefined,
            });
          const result = await api.exec(action.command, args);
          if (result.exitCode !== 0)
            throw new ActionFailure(`Azure CLI exited with code ${result.exitCode}`, {
              kind: 'command_failed',
              nextStep: 'resume',
              exitCode: result.exitCode,
              evidenceSha256: sha256Hex(JSON.stringify([result.stdout, result.stderr])),
            });
        }
      }
      let observationFingerprint = checkpoint.observationFingerprint;
      if (action.kind === 'marketplace-terms-accept') {
        const updated = confirmed ? current : await observe();
        if (!updated.image.termsAccepted) throw diagnose('Azure did not confirm acceptance of the pinned image terms');
        assertObservationFresh(
          plan,
          { ...updated, image: { ...updated.image, termsAccepted: comparison.image.termsAccepted } },
          observationFingerprint,
        );
        current = updated;
        observationFingerprint = fingerprintObservation(current, plan.intent.brownfield.resourceIds);
      } else if (changesComputeCapacity(action)) {
        const updated = confirmed ? current : await observe();
        if (checkpoint.inFlightNonCapacityFingerprint !== nonCapacityFingerprint(plan, updated))
          throw diagnose('Azure observations outside compute capacity changed during the action');
        current = updated;
        observationFingerprint = fingerprintObservation(current, plan.intent.brownfield.resourceIds);
      } else if (args && changesBrownfield(plan, action)) {
        const updated = await observe();
        verifyBrownfieldResult(plan, action, args, current, updated);
        current = updated;
        observationFingerprint = fingerprintObservation(current, plan.intent.brownfield.resourceIds);
      }
      signal?.throwIfAborted();
      await persist({
        ...checkpoint,
        completedActionIds: [...checkpoint.completedActionIds, action.id],
        observationFingerprint,
        inFlightActionId: null,
        inFlightNonCapacityFingerprint: undefined,
        failedActionId: undefined,
        failure: undefined,
      });
    } catch (error) {
      const failure = signal?.aborted
        ? { kind: 'cancelled' as const, nextStep: 'resume' as const }
        : error instanceof ActionFailure
          ? error.evidence
          : checkpoint.inFlightActionId === action.id
            ? { kind: 'ambiguous' as const, nextStep: 'diagnose' as const }
            : { kind: 'blocked' as const, nextStep: 'resume' as const };
      await persist({ ...checkpoint, state: 'partial', failedActionId: action.id, failure });
      throw new ActionFailure(signal?.aborted ? 'Azure CE operation cancelled' : safeFailureMessage(error), failure);
    } finally {
      if (launchDir) await rm(launchDir, { recursive: true, force: true });
    }
  }
  checkpoint.state = 'complete';
  await saveCheckpoint(ctx.sessionManager, checkpoint);
  return { plan, checkpoint };
}

function assertHealthEvidence(action: AzureCeAction, evidence: ApplyParams['f5Evidence']) {
  if (action.kind === 'health-gate' && action.node && !evidence?.healthyNodes?.includes(action.node))
    throw new Error(`F5 health evidence is missing for node ${action.node}`);
  if (action.kind === 'bgp-gate' && !evidence?.bgpEstablished) throw new Error('F5 BGP evidence is not established');
  if (action.kind === 'traffic-gate' && !evidence?.trafficHealthy)
    throw new Error('End-to-end traffic evidence is not healthy');
}

function safeFailureMessage(error: unknown) {
  return error instanceof Error ? sanitizeAzureText(error.message) : 'Azure CE operation stopped';
}

export function createAzureCeApplyTool(pi: PluginInterface, makeApi: (cwd: string) => AzExecApi = makeExecApi) {
  const { Type } = pi.typebox;
  return {
    name: 'azure_ce_apply',
    label: 'Apply Azure Customer Edge Plan',
    description:
      'Apply or resume only an exact persisted Azure CE plan ID and SHA-256 after stale-state, ownership, image, networking, quota, terms, and security-gate revalidation.',
    parameters: Type.Object({
      planId: Type.String(),
      planSha256: Type.String(),
      bootstrapRefs: Type.Optional(Type.Array(Type.Object({ node: Type.Number(), reference: Type.String() }))),
      f5Evidence: Type.Optional(
        Type.Object({
          healthyNodes: Type.Optional(Type.Array(Type.Number())),
          bgpEstablished: Type.Optional(Type.Boolean()),
          trafficHealthy: Type.Optional(Type.Boolean()),
        }),
      ),
    }),
    async execute(
      _id: string,
      params: ApplyParams,
      signal: AbortSignal | undefined,
      _update: unknown,
      ctx: AzureCeToolContext,
    ) {
      const lock = JSON.stringify([ctx.sessionManager.getSessionId(), params.planId]);
      const ownsLock = !applying.has(lock);
      if (ownsLock) applying.add(lock);
      try {
        if (!ownsLock) throw new Error('An apply for this plan is already running');
        const { plan, checkpoint } = await executeApply(
          params,
          ctx,
          withAzCancellation(makeApi(ctx.cwd), signal),
          signal,
        );
        return {
          content: [
            {
              type: 'text' as const,
              text: `Azure CE plan ${plan.planId} applied successfully. ${checkpoint.completedActionIds.length} ordered actions are checkpointed and verified.`,
            },
          ],
          details: { tool: 'azure_ce_apply', planId: plan.planId, checkpoint },
        };
      } catch (error) {
        const checkpoint = await loadCheckpoint(ctx.sessionManager, params.planId, params.planSha256);
        const failure =
          error instanceof ActionFailure
            ? error.evidence
            : signal?.aborted
              ? { kind: 'cancelled', nextStep: 'resume' }
              : undefined;
        const actionId = checkpoint?.failedActionId ?? checkpoint?.inFlightActionId;
        const progress = checkpoint?.completedActionIds.length ?? 0;
        const nextStep =
          failure?.nextStep === 'diagnose'
            ? 'Run azure_ce_status and passive azure_ce_diagnose with the same plan before proceeding.'
            : failure?.nextStep === 'resume'
              ? 'Correct the reported condition, then resume with the same plan ID and SHA-256.'
              : 'Review the plan binding and current Azure state before applying again.';
        return {
          content: [
            {
              type: 'text' as const,
              text: `Azure CE apply stopped${actionId ? ` at action ${actionId}` : ''}: ${signal?.aborted ? 'operation cancelled' : safeFailureMessage(error)}. ${progress} action(s) checkpointed. ${nextStep}`,
            },
          ],
          isError: true,
          details: { tool: 'azure_ce_apply', planId: params.planId, checkpoint, failure, nextStep },
        };
      } finally {
        if (ownsLock) applying.delete(lock);
      }
    },
  };
}
