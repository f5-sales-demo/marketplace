import type { AzExecApi } from '../az/exec';
import { canonicalStringify, fingerprintObservation, safeHexEqual } from './canonical';
import type { AzureCeAction, AzureCeObservation, AzureCePlan } from './types';

export function assertObservationFresh(
  plan: AzureCePlan,
  current: AzureCeObservation,
  expectedFingerprint = plan.observationFingerprint,
): void {
  const fingerprint = fingerprintObservation(current, plan.intent.brownfield.resourceIds);
  if (!safeHexEqual(expectedFingerprint, fingerprint)) {
    throw new Error(
      `Stale Azure CE plan: observations changed (expected ${expectedFingerprint}, current ${fingerprint})`,
    );
  }
}

export function assertApplyAllowed(
  plan: AzureCePlan,
  request: { planId: string; planSha256: string; hasUI: boolean; env: Record<string, string | undefined> },
): void {
  if (request.planId !== plan.planId) throw new Error('The requested plan ID does not match the persisted plan');
  if (!safeHexEqual(request.planSha256, plan.planSha256))
    throw new Error('The requested plan hash does not match the persisted plan');
  if (!request.hasUI && request.env.XCSH_CE_HEADLESS_MUTATIONS !== '1') {
    throw new Error('Headless Azure CE mutations require XCSH_CE_HEADLESS_MUTATIONS=1');
  }
  if (plan.intent.operation === 'teardown' && !request.hasUI && request.env.XCSH_CE_ALLOW_DESTROY !== '1') {
    throw new Error('Headless teardown requires XCSH_CE_ALLOW_DESTROY=1');
  }
  if (
    plan.actions.some((action) => action.kind === 'marketplace-terms-accept') &&
    !request.hasUI &&
    request.env.XCSH_CE_ACCEPT_MARKETPLACE_TERMS !== '1'
  ) {
    throw new Error('Headless Marketplace terms acceptance requires XCSH_CE_ACCEPT_MARKETPLACE_TERMS=1');
  }
}

export function resolveActionArgs(
  args: string[],
  planSha256: string,
  replacements: Record<string, string> = {},
): string[] {
  return args.map((arg) => {
    if (arg === '__PLAN_SHA256__') return planSha256;
    if (arg.includes('__PLAN_SHA256__')) return arg.replaceAll('__PLAN_SHA256__', planSha256);
    return replacements[arg] ?? arg;
  });
}

const CREATE_KINDS = new Set([
  'resource-group-create',
  'vnet-create',
  'subnet-create',
  'nsg-create',
  'nsg-rule-create',
  'public-ip-create',
  'nic-create',
  'vm-create',
  'route-table-create',
  'route-server-create',
  'route-server-peer-create',
]);
const OWNED_MUTATION_KINDS = new Set(['vm-start', 'vm-stop', 'vm-deallocate', 'vm-resize', 'vm-delete', 'nic-update']);

export async function assertActionOwnership(plan: AzureCePlan, action: AzureCeAction, api: AzExecApi): Promise<void> {
  if (!action.mutates || action.kind === 'marketplace-terms-accept') return;
  if (['route-association-update', 'brownfield-restore'].includes(action.kind)) {
    const allowed = plan.ownershipInventory.some(
      (item) => item.action === 'modify-approved' && item.resourceId.toLowerCase() === action.resourceId?.toLowerCase(),
    );
    if (!allowed)
      throw new Error(`Brownfield resource is outside the approved allowlist: ${action.resourceId ?? '<missing>'}`);
    return;
  }
  if (!action.resourceId) {
    if (action.kind === 'route-create' && plan.intent.brownfield.routeChanges.length === 0) return;
    if (
      action.kind === 'vm-start' ||
      action.kind === 'vm-stop' ||
      action.kind === 'vm-deallocate' ||
      action.kind === 'vm-resize' ||
      action.kind === 'vm-delete'
    )
      return;
    throw new Error(`Mutating action ${action.id} has no canonical resource ID`);
  }
  if (action.kind === 'route-create' && plan.intent.brownfield.routeChanges.length > 0) {
    const allowed = plan.ownershipInventory.some(
      (item) => item.action === 'modify-approved' && item.resourceId.toLowerCase() === action.resourceId?.toLowerCase(),
    );
    if (!allowed) throw new Error(`Brownfield route target is outside the approved allowlist: ${action.resourceId}`);
    return;
  }
  if (!CREATE_KINDS.has(action.kind) && action.kind !== 'resource-delete' && !OWNED_MUTATION_KINDS.has(action.kind))
    return;
  const observed = await readActionResource(plan, action.resourceId, api);
  if (!observed && (CREATE_KINDS.has(action.kind) || action.kind === 'resource-delete' || action.kind === 'vm-delete'))
    return;
  if (!observed) throw new Error(`Unable to verify ownership for ${action.resourceId}`);
  assertOwnedResource(plan, action, observed);
}

async function readActionResource(plan: AzureCePlan, resourceId: string, api: AzExecApi) {
  const isGroup = !resourceId.toLowerCase().includes('/providers/');
  const args = isGroup
    ? ['group', 'show', '--name', plan.intent.resourceGroup, '--subscription', plan.subscription.id, '--output', 'json']
    : ['resource', 'show', '--ids', resourceId, '--subscription', plan.subscription.id, '--output', 'json'];
  const result = await api.exec('az', args);
  if (result.exitCode !== 0) {
    if (/\b(?:ResourceNotFound|ResourceGroupNotFound|ParentResourceNotFound)\b/i.test(result.stderr)) return;
    throw new Error(`Unable to read Azure resource ${resourceId} (CLI exit ${result.exitCode})`);
  }
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(result.stdout) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid shape');
  } catch {
    throw new Error(`Ownership response was invalid for ${resourceId}`);
  }
  if (String(raw.id ?? '').toLowerCase() !== resourceId.toLowerCase())
    throw new Error(`Azure did not confirm the exact resource ID ${resourceId}`);
  return raw;
}

function assertOwnedResource(plan: AzureCePlan, action: AzureCeAction, raw: Record<string, unknown>) {
  const tags = (raw.tags as Record<string, string> | undefined) ?? {};
  const owned = tags['xcsh-managed-by'] === 'azure-ce' && tags['xcsh-deployment-id'] === plan.deploymentName;
  if (!owned) throw new Error(`Refusing to mutate unmanaged resource ${action.resourceId}`);
  if (CREATE_KINDS.has(action.kind) && tags['xcsh-plan-sha256'] !== plan.planSha256)
    throw new Error(`Existing resource belongs to a different Azure CE plan: ${action.resourceId}`);
}

const taggedCreates = new Set([
  'resource-group-create',
  'vnet-create',
  'nsg-create',
  'public-ip-create',
  'nic-create',
  'vm-create',
  'route-table-create',
  'route-server-create',
]);

export async function reconcileInterruptedAction(
  plan: AzureCePlan,
  action: AzureCeAction,
  current: AzureCeObservation,
  api: AzExecApi,
): Promise<'confirmed' | 'retry' | 'ambiguous'> {
  if (action.kind === 'marketplace-terms-accept') {
    return current.image.termsAccepted ? 'confirmed' : 'retry';
  }
  const deletion = action.kind === 'resource-delete' || action.kind === 'vm-delete';
  if (!action.resourceId || (!deletion && !taggedCreates.has(action.kind))) return 'ambiguous';

  const observed = await readActionResource(plan, action.resourceId, api);
  if (!observed) {
    if (deletion) return 'confirmed';
    // A bootstrap launch can have been accepted before the VM becomes visible.
    return action.requiresBootstrap ? 'ambiguous' : 'retry';
  }
  assertOwnedResource(plan, action, observed);
  const properties = observed.properties as Record<string, unknown> | undefined;
  const provisioning = properties?.provisioningState ?? observed.provisioningState;
  if (typeof provisioning !== 'string' || provisioning.toLowerCase() !== 'succeeded') return 'ambiguous';
  return deletion ? 'ambiguous' : 'confirmed';
}

export function changesBrownfield(plan: AzureCePlan, action: AzureCeAction) {
  return (
    action.kind === 'route-association-update' ||
    action.kind === 'brownfield-restore' ||
    (action.kind === 'route-create' && plan.intent.brownfield.routeChanges.length > 0)
  );
}

export function verifyBrownfieldResult(
  plan: AzureCePlan,
  action: AzureCeAction,
  args: string[],
  before: AzureCeObservation,
  after: AzureCeObservation,
) {
  const target = action.resourceId?.toLowerCase();
  const untouched = plan.intent.brownfield.resourceIds.filter((id) => id.toLowerCase() !== target);
  if (fingerprintObservation(before, untouched) !== fingerprintObservation(after, untouched))
    throw new Error('Unrelated Azure observations changed while verifying the brownfield action');
  const prior = before.resources.find((resource) => resource.id.toLowerCase() === target);
  const observed = after.resources.find((resource) => resource.id.toLowerCase() === target);
  if (!prior?.exists || !observed?.exists) throw new Error('The approved brownfield target could not be verified');

  const same = (left: unknown, right: unknown) => canonicalStringify(left) === canonicalStringify(right);
  const arg = (flag: string) => {
    const index = args.indexOf(flag);
    return index < 0 ? undefined : args[index + 1];
  };
  const normalizeId = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : undefined);
  const resourceState = ({ etag: _etag, state: _state, ...rest }: typeof prior) => rest;
  if (!same(resourceState(prior), resourceState(observed)))
    throw new Error('Unrelated properties of the brownfield target changed');

  if (args[1] === 'vnet' && args[2] === 'subnet') {
    const { routeTable: _previous, ...beforeState } = prior.state;
    const { routeTable, ...afterState } = observed.state;
    const attached = (routeTable as { id?: string } | null)?.id;
    if (!same(beforeState, afterState) || normalizeId(attached) !== normalizeId(arg('--route-table')))
      throw new Error('The expected subnet route-table association could not be verified');
    return;
  }
  const routeName = arg('--name')?.toLowerCase();
  type Route = { name?: string; properties?: Record<string, unknown> };
  const splitRoutes = (state: Record<string, unknown>) => {
    if (!Array.isArray(state.routes)) throw new Error('The approved route table returned invalid route evidence');
    const routes = state.routes as Route[];
    return {
      other: routes.filter((route) => route.name?.toLowerCase() !== routeName),
      selected: routes.filter((route) => route.name?.toLowerCase() === routeName),
    };
  };
  const oldRoutes = splitRoutes(prior.state);
  const newRoutes = splitRoutes(observed.state);
  const properties = newRoutes.selected[0]?.properties;
  const confirmed =
    args[3] === 'delete'
      ? newRoutes.selected.length === 0
      : newRoutes.selected.length === 1 &&
        properties?.addressPrefix === arg('--address-prefix') &&
        properties?.nextHopType === arg('--next-hop-type') &&
        (properties?.nextHopIpAddress ?? undefined) === arg('--next-hop-ip-address');
  if (!same(oldRoutes.other, newRoutes.other) || !confirmed)
    throw new Error('The expected brownfield route could not be verified');
}

export function changesComputeCapacity(action: AzureCeAction) {
  return (
    ['vm-create', 'vm-delete', 'vm-start', 'vm-deallocate', 'vm-resize'].includes(action.kind) ||
    (action.kind === 'resource-delete' && /\/virtualmachines\//i.test(action.resourceId ?? ''))
  );
}

export function nonCapacityFingerprint(plan: AzureCePlan, observation: AzureCeObservation) {
  const regions = observation.regions
    .map((region) => {
      const { rank: _rank, quotaAvailable: _quota, ...rest } = region;
      const reasons = rest.reasons.filter((reason) => !reason.startsWith('quota'));
      return { ...rest, rank: 0, quotaAvailable: 0, reasons, eligible: false };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
  return fingerprintObservation({ ...observation, regions }, plan.intent.brownfield.resourceIds);
}
