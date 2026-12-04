import { readdir } from 'node:fs/promises';
import type { CeDeploymentStore } from '../../../platform/src/ce/deployment-store';
import type { VerifiedIngressContract } from '../../../platform/src/ce/ingress-contract';
import type { CePlatformDrainPlan } from '../../../platform/src/ce/platform-drain';
import type { CeRuntime } from '../../../platform/src/ce/runtime';
import type { AwsExecApi } from '../aws/exec';
import { verifyAwsCePlan } from './artifacts';
import { canonicalSha256 } from './canonical';
import { beginAwsTerraformRetirement, withAwsTerraformLifecycle } from './terraform-lifecycle';
import { collectAwsTerraformPreflightAbsence } from './terraform-preflight-absence';
import { qualifyAwsTerraformRevalidationCapture } from './terraform-revalidation-retirement';
import { siteBindings } from './topology';
import type { AwsCePlan } from './types';

export interface AwsPreflightTeardownPlan {
  schemaVersion: 1;
  kind: 'aws-ce-terraform-preflight-teardown';
  engine: 'terraform';
  sourcePlanSha256: string;
  rejections: Array<{ name: string; sha256: string }>;
  terraformWorkspace: 'absent';
  drain: CePlatformDrainPlan;
  retirement: [];
  planId: string;
  planSha256: string;
}
const receiptName = 'aws-terraform-preflight-teardown-receipt.json';
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Malformed preflight teardown evidence');
  return value as Record<string, unknown>;
};
function compile(
  base: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  rejections: AwsPreflightTeardownPlan['rejections'],
): AwsPreflightTeardownPlan {
  const draft = {
    schemaVersion: 1 as const,
    kind: 'aws-ce-terraform-preflight-teardown' as const,
    engine: 'terraform' as const,
    sourcePlanSha256: base.planSha256,
    rejections,
    terraformWorkspace: 'absent' as const,
    drain: {
      schemaVersion: 1 as const,
      owner: siteBindings(base)[0].binding.owner,
      sourcePlanSha256: base.planSha256,
      siteContractFingerprint: runtime.contract.fingerprint,
      ingressContractFingerprint: contract.fingerprint,
      sites: [],
      listeners: [],
      origins: [],
    },
    retirement: [] as [],
  };
  const planSha256 = canonicalSha256(draft);
  return { ...draft, planId: `aws-ce-preflight-teardown-${planSha256.slice(0, 24)}`, planSha256 };
}
export async function hasAwsPreflightRejection(store: CeDeploymentStore) {
  await store.verify();
  try {
    await store.read('terraform-workflow.json');
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return (await readdir(store.directory)).some((name) => name.startsWith('observation-rejection-'));
}
/** No apply authorization, workflow, workspace, stage, or unexplained artifact is admitted. */
async function qualify(
  base: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  store: CeDeploymentStore,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  verifyAwsCePlan(base);
  if (
    base.engine !== 'terraform' ||
    base.intent.operation !== 'deploy' ||
    runtime.engine !== 'terraform' ||
    !runtime.contract.fingerprint ||
    !contract.fingerprint ||
    canonicalSha256(store.owner) !== canonicalSha256(siteBindings(base)[0].binding.owner)
  )
    throw Error('Preflight teardown engine, owner or contracts differ');
  await store.verify();
  const entries = await readdir(store.directory, { withFileTypes: true });
  const names = entries.map((entry) => entry.name).sort();
  const rejections = [];
  for (const name of names.filter((name) => name.startsWith('observation-rejection-'))) {
    const value = object(await store.read(name));
    qualifyAwsTerraformRevalidationCapture(base, name, value);
    const diagnostic = object(value.diagnostic);
    if (
      diagnostic.currentFingerprint === diagnostic.expectedFingerprint ||
      diagnostic.currentFingerprint === null ||
      Date.parse(String(value.capturedAt)) > Date.now()
    )
      throw Error('Preflight rejection does not prove a rejected observation');
    rejections.push({ name, sha256: canonicalSha256(value) });
  }
  if (!rejections.length || rejections.length > 100) throw Error('Original preflight rejection provenance unavailable');
  const plan = compile(base, runtime, contract, rejections);
  const allowed = new Set([
    'owner.json',
    ...rejections.map((row) => row.name),
    `${plan.planId}.json`,
    `${plan.planId}-authorization.json`,
    'aws-terraform-lifecycle-retirement.json',
    receiptName,
  ]);
  for (const entry of entries) {
    if (entry.name === '.aws-terraform-lifecycle-lock' && entry.isDirectory()) continue;
    if (!allowed.has(entry.name) || !entry.isFile())
      throw Error('Workflow, workspace or unexplained artifact blocks preflight teardown');
    const value = await store.read(entry.name);
    if (entry.name === `${plan.planId}.json` && canonicalSha256(value) !== canonicalSha256(plan))
      throw Error('Persisted preflight teardown plan differs');
    if (
      entry.name === `${plan.planId}-authorization.json` &&
      canonicalSha256(value) !==
        canonicalSha256({
          schemaVersion: 1,
          engine: 'terraform',
          sourcePlanSha256: base.planSha256,
          teardownPlanSha256: plan.planSha256,
          mutations: true,
        })
    )
      throw Error('Preflight teardown authorization differs');
    if (
      entry.name === 'aws-terraform-lifecycle-retirement.json' &&
      canonicalSha256(value) !==
        canonicalSha256({
          schemaVersion: 1,
          engine: 'terraform',
          status: 'retiring',
          owner: store.owner,
          sourcePlanSha256: base.planSha256,
          teardownPlanSha256: plan.planSha256,
          kind: plan.kind,
        })
    )
      throw Error('Preflight retirement belongs to another teardown');
    if (entry.name === receiptName) {
      const receipt = object(value);
      if (
        receipt.status !== 'preflight-rejection-cleanup-verified' ||
        receipt.sourcePlanSha256 !== base.planSha256 ||
        receipt.planSha256 !== plan.planSha256 ||
        receipt.terraformWorkspace !== 'absent' ||
        canonicalSha256(receipt.owner) !== canonicalSha256(store.owner)
      )
        throw Error('Preflight cleanup receipt differs');
    }
  }
  signal?.throwIfAborted();
  return plan;
}
async function fresh(
  base: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  store: CeDeploymentStore,
  api: AwsExecApi,
  signal?: AbortSignal,
) {
  const start = Date.now();
  const results = await Promise.allSettled([
    Promise.resolve().then(() =>
      runtime.unregisteredAbsence(
        siteBindings(base).map((row) => row.binding),
        ['default'],
        contract,
        signal,
      ),
    ),
    Promise.resolve().then(() => collectAwsTerraformPreflightAbsence(base, api, signal)),
  ]);
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length)
    throw new AggregateError(
      failures.map((result) => result.reason),
      'Preflight absence unavailable',
    );
  const platform = (results[0] as PromiseFulfilledResult<Awaited<ReturnType<CeRuntime['unregisteredAbsence']>>>).value;
  const cloud = (results[1] as PromiseFulfilledResult<Awaited<ReturnType<typeof collectAwsTerraformPreflightAbsence>>>)
    .value;
  signal?.throwIfAborted();
  for (const row of [platform, cloud]) {
    const began = Date.parse(row.startedAt),
      at = Date.parse(row.observedAt);
    if (
      row.status !== 'absent' ||
      canonicalSha256(row.owner) !== canonicalSha256(store.owner) ||
      !Number.isFinite(began) ||
      !Number.isFinite(at) ||
      began < start ||
      at < began ||
      at > Date.now() ||
      Date.now() - began > 60000 ||
      !Array.isArray(row.sources) ||
      !row.sources.length
    )
      throw Error('Current complete preflight absence unavailable');
  }
  if (
    platform.siteContractFingerprint !== runtime.contract.fingerprint ||
    platform.ingressContractFingerprint !== contract.fingerprint ||
    cloud.sourcePlanSha256 !== base.planSha256
  )
    throw Error('Preflight absence contract or source differs');
  return { platform, cloud };
}
export async function prepareAwsPreflightTeardown(
  base: AwsCePlan,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  store: CeDeploymentStore,
  api: AwsExecApi,
  signal?: AbortSignal,
) {
  return withAwsTerraformLifecycle(store, signal, async () => {
    const plan = await qualify(base, runtime, contract, store, signal);
    await fresh(base, runtime, contract, store, api, signal);
    if (canonicalSha256(await qualify(base, runtime, contract, store, signal)) !== canonicalSha256(plan))
      throw Error('Preflight provenance changed during absence collection');
    await store.write(`${plan.planId}.json`, plan, signal);
    return plan;
  });
}
export async function runAwsPreflightTeardown(
  base: AwsCePlan,
  input: AwsPreflightTeardownPlan,
  authorized: string,
  runtime: CeRuntime,
  contract: VerifiedIngressContract,
  store: CeDeploymentStore,
  api: AwsExecApi,
  signal?: AbortSignal,
) {
  base = structuredClone(base);
  const plan = structuredClone(input);
  return withAwsTerraformLifecycle(store, signal, async () => {
    const validate = async () => {
      const expected = await qualify(base, runtime, contract, store, signal);
      if (
        authorized !== plan.planSha256 ||
        canonicalSha256(expected) !== canonicalSha256(plan) ||
        canonicalSha256(await store.read(`${plan.planId}.json`)) !== canonicalSha256(plan)
      )
        throw Error('Preflight teardown immutable plan or authorization differs');
      await store.read(`${plan.planId}-authorization.json`);
    };
    await validate();
    await fresh(base, runtime, contract, store, api, signal);
    await validate();
    await beginAwsTerraformRetirement(base, plan, store);
    const observations = await fresh(base, runtime, contract, store, api, signal);
    await validate();
    const receipt = {
      schemaVersion: 1,
      status: 'preflight-rejection-cleanup-verified' as const,
      owner: store.owner,
      sourcePlanSha256: base.planSha256,
      planSha256: plan.planSha256,
      terraformWorkspace: 'absent' as const,
      terraformState: 'not-applicable' as const,
      finalTerraformPlan: 'not-applicable' as const,
      cloudInventory: 'absent' as const,
      supportingInfrastructure: 'unverified' as const,
      originalFailureEvidenceRetained: true,
      observations,
      observedAt: new Date().toISOString(),
    };
    await store.write(receiptName, receipt, signal);
    return receipt;
  });
}
