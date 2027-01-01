import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalSha256, canonicalStringify, safeHexEqual } from './canonical';
import type { AzureCeCheckpoint, AzureCeIntent, AzureCeObservation, AzureCePlan } from './types';
import { AZURE_CE_SCHEMA_VERSION } from './types';

export interface SessionManagerLike {
  getSessionId(): string;
  getArtifactsDir(): string | null;
  saveArtifact(content: string, toolType: string): Promise<string | undefined>;
  getArtifactPath(id: string): Promise<string | null>;
}

export interface AzureCeToolContext {
  cwd: string;
  hasUI: boolean;
  ui: { confirm(title: string, message: string): Promise<boolean> };
  sessionManager: SessionManagerLike;
}

interface PlanEnvelope {
  kind: 'azure-ce-plan';
  plan: AzureCePlan;
  observation: AzureCeObservation;
}

interface DiscoveryEnvelope {
  kind: 'azure-ce-discovery';
  observation: AzureCeObservation;
}

const memoryPlans = new Map<string, PlanEnvelope[]>();
const memoryCheckpoints = new Map<string, AzureCeCheckpoint>();
const checkpointKey = (session: SessionManagerLike, planId: string) => JSON.stringify([session.getSessionId(), planId]);

function verifyPlan(plan: AzureCePlan): void {
  if (plan.schemaVersion !== AZURE_CE_SCHEMA_VERSION || plan.intent.schemaVersion !== AZURE_CE_SCHEMA_VERSION)
    throw new Error('Persisted Azure CE plan uses an unsupported schema version');
  const { planId, planSha256, ...draft } = plan;
  const actual = canonicalSha256(draft);
  if (!safeHexEqual(actual, planSha256) || planId !== `azure-ce-${planSha256.slice(0, 24)}`) {
    throw new Error('Persisted Azure CE plan failed integrity validation');
  }
}

export async function saveDiscoveryArtifact(
  session: SessionManagerLike,
  observation: AzureCeObservation,
): Promise<string | undefined> {
  if (observation.schemaVersion !== AZURE_CE_SCHEMA_VERSION)
    throw new Error('Azure CE discovery observation uses an unsupported schema version');
  return session.saveArtifact(
    JSON.stringify({ kind: 'azure-ce-discovery', observation } satisfies DiscoveryEnvelope),
    'azure-ce-discovery',
  );
}

export async function loadDiscoveryArtifact(session: SessionManagerLike, id: string): Promise<AzureCeObservation> {
  if (!/^\d+$/.test(id)) throw new Error('Invalid discovery artifact ID');
  const path = await session.getArtifactPath(id);
  if (!path) throw new Error(`Discovery artifact ${id} was not found in this session`);
  const envelope = JSON.parse(await Bun.file(path).text()) as DiscoveryEnvelope;
  if (envelope.kind !== 'azure-ce-discovery' || envelope.observation?.schemaVersion !== AZURE_CE_SCHEMA_VERSION)
    throw new Error('Artifact is not an Azure CE discovery observation');
  return envelope.observation;
}

export async function savePlanArtifact(
  session: SessionManagerLike,
  plan: AzureCePlan,
  observation: AzureCeObservation,
): Promise<string | undefined> {
  verifyPlan(plan);
  const envelope: PlanEnvelope = { kind: 'azure-ce-plan', plan, observation };
  const sessionPlans = memoryPlans.get(session.getSessionId()) ?? [];
  sessionPlans.push(envelope);
  memoryPlans.set(session.getSessionId(), sessionPlans);
  return session.saveArtifact(JSON.stringify(envelope), 'azure-ce-plan');
}

export async function loadPlanArtifact(
  session: SessionManagerLike,
  planId: string,
  planSha256: string,
): Promise<PlanEnvelope> {
  const memory = memoryPlans
    .get(session.getSessionId())
    ?.find((item) => item.plan.planId === planId && item.plan.planSha256 === planSha256);
  if (memory) {
    verifyPlan(memory.plan);
    return memory;
  }
  const artifactsDir = session.getArtifactsDir();
  if (!artifactsDir) throw new Error('The exact plan is unavailable in this non-persistent session');
  let files: string[];
  try {
    files = (await readdir(artifactsDir)).filter((file) => file.endsWith('.azure-ce-plan.log')).sort();
  } catch {
    files = [];
  }
  for (const file of files) {
    try {
      const envelope = JSON.parse(await Bun.file(join(artifactsDir, file)).text()) as PlanEnvelope;
      if (envelope.kind !== 'azure-ce-plan') continue;
      if (envelope.plan.planId !== planId || envelope.plan.planSha256 !== planSha256) continue;
      verifyPlan(envelope.plan);
      return envelope;
    } catch {
      // Ignore unrelated or damaged artifacts; an exact valid plan is still required below.
    }
  }
  throw new Error('No exact, integrity-valid Azure CE plan was found in this session');
}

export async function loadBrownfieldBaseline(
  session: SessionManagerLike,
  intent: AzureCeIntent,
  observation: AzureCeObservation,
): Promise<AzureCePlan['rollback']['brownfieldRoutes'] | undefined> {
  if (intent.operation !== 'teardown' || !intent.brownfield.routeChanges.length) return;
  const routeKeys = (changes: AzureCeIntent['brownfield']['routeChanges']) =>
    JSON.stringify(
      changes
        .map((change) =>
          canonicalStringify({
            ...change,
            routeTableId: change.routeTableId.toLowerCase(),
            subnetId: change.subnetId.toLowerCase(),
          }),
        )
        .sort(),
    );
  const requested = routeKeys(intent.brownfield.routeChanges);
  const sources = new Map<string, AzureCePlan>();
  const include = (plan: AzureCePlan) => {
    verifyPlan(plan);
    if (
      plan.intent.operation === 'deploy' &&
      plan.subscription.id.toLowerCase() === observation.subscription.id.toLowerCase() &&
      plan.subscription.tenantId.toLowerCase() === observation.subscription.tenantId.toLowerCase() &&
      plan.deploymentName === intent.deploymentName &&
      plan.siteName === intent.siteName &&
      plan.namespace === intent.namespace &&
      plan.intent.resourceGroup.toLowerCase() === intent.resourceGroup.toLowerCase() &&
      routeKeys(plan.intent.brownfield.routeChanges) === requested
    )
      sources.set(plan.planId, plan);
  };
  for (const envelope of memoryPlans.get(session.getSessionId()) ?? []) include(envelope.plan);
  const directory = session.getArtifactsDir();
  if (directory) {
    for (const file of (await readdir(directory)).filter((name) => name.endsWith('.azure-ce-plan.log'))) {
      try {
        const envelope = JSON.parse(await Bun.file(join(directory, file)).text()) as PlanEnvelope;
        if (envelope.kind === 'azure-ce-plan') include(envelope.plan);
      } catch {
        // Only valid, integrity-checked plans provide a baseline.
      }
    }
  }
  const baselines = new Map<string, AzureCePlan['rollback']['brownfieldRoutes']>();
  for (const plan of sources.values()) {
    const checkpoint = await loadCheckpoint(session, plan.planId, plan.planSha256);
    const tagged = observation.resources.some(
      (resource) =>
        resource.exists &&
        resource.owned &&
        resource.tags['xcsh-deployment-id'] === plan.deploymentName &&
        resource.tags['xcsh-plan-sha256'] === plan.planSha256,
    );
    if (!tagged && !checkpoint?.completedActionIds?.length) continue;
    const baseline = plan.rollback.brownfieldRoutes;
    baselines.set(canonicalStringify(baseline), baseline);
  }
  if (baselines.size !== 1)
    throw new Error('Brownfield teardown requires one verified deployment baseline from the original Azure CE session');
  return baselines.values().next().value;
}

export async function saveCheckpoint(
  session: SessionManagerLike,
  checkpoint: AzureCeCheckpoint,
): Promise<string | undefined> {
  if (!session.getArtifactsDir()) {
    memoryCheckpoints.set(checkpointKey(session, checkpoint.planId), structuredClone(checkpoint));
    return;
  }
  const id = await session.saveArtifact(
    JSON.stringify({ kind: 'azure-ce-checkpoint', checkpoint }),
    'azure-ce-checkpoint',
  );
  if (!id) throw new Error('Unable to persist the Azure CE checkpoint');
  return id;
}

export async function loadCheckpoint(
  session: SessionManagerLike,
  planId: string,
  planSha256: string,
): Promise<AzureCeCheckpoint | undefined> {
  const artifactsDir = session.getArtifactsDir();
  if (!artifactsDir) {
    const checkpoint = memoryCheckpoints.get(checkpointKey(session, planId));
    if (checkpoint?.planSha256 === planSha256) return structuredClone(checkpoint);
    return;
  }
  let files: string[];
  try {
    files = (await readdir(artifactsDir))
      .filter((file) => file.endsWith('.azure-ce-checkpoint.log'))
      .sort((left, right) => right.localeCompare(left, 'en', { numeric: true }));
  } catch {
    return undefined;
  }
  for (const file of files) {
    try {
      const envelope = JSON.parse(await Bun.file(join(artifactsDir, file)).text()) as {
        kind: string;
        checkpoint: AzureCeCheckpoint;
      };
      if (
        envelope.kind === 'azure-ce-checkpoint' &&
        envelope.checkpoint.schemaVersion === AZURE_CE_SCHEMA_VERSION &&
        envelope.checkpoint.planId === planId &&
        envelope.checkpoint.planSha256 === planSha256
      )
        return envelope.checkpoint;
    } catch {
      // Continue to an older valid checkpoint.
    }
  }
  return undefined;
}
