import { join } from 'node:path';
import { acquireProcessLock } from '../../../platform/src/ce/process-lock';
import { CE_SERVICE_CHANNEL, type CePlatformService } from '../../../platform/src/ce/service';
import { GCP_CAPTURE_PREPARATION_STAGES } from '../../../terraform/src/installed-access-preparation';
import { withTerraformSession } from '../../../terraform/src/session-lifetime';
import {
  GCP_BYOL_AUTHORIZATION_STAGES,
  GcpByolAuthorizationFailure,
  gcpByolAuthorizationStage,
} from '../ce/byol-diagnostics';
import {
  assertGcpByolAuthorization,
  authorizeGcpByolTerms,
  fetchGcpByolDocument,
  planGcpByolTerms,
} from '../ce/byol-terms';
import { resolveGcpContract } from '../ce/contract';
import { collectCurrentGcpCorporateFunding } from '../ce/corporate-funding';
import { applyGcpDeploymentReview, createGcpDeploymentSources, planGcpDeploymentReview } from '../ce/deployment-review';
import { applyGcpDeploymentTeardown, planGcpDeploymentTeardown } from '../ce/deployment-teardown';
import { discoverGcp } from '../ce/discovery';
import { INITIAL_GCP_PLAN_GUIDANCE, InitialGcpPlanUnavailable } from '../ce/initial-plan-diagnostics';
import { assertInitialGcpQualificationScope } from '../ce/initial-qualification';
import { createInitialGcpQualificationPlanner } from '../ce/initial-qualification-planner';
import {
  createInitialGcpQualificationWorkflow,
  INITIAL_GCP_APPLY_STAGES,
  InitialGcpApplyFailure,
  InitialGcpCleanupFailure,
  InitialGcpWorkflowUnavailable,
} from '../ce/initial-qualification-workflow';
import { GCP_CE_REQUIRED_INTENT_FIELDS, inspectGcpCeIntentInput } from '../ce/intent-input';
import { applyGcpMarketplaceAcceptance, planGcpMarketplaceAcceptance } from '../ce/marketplace-agreement';
import {
  createGcpMarketplacePort,
  enableGcpMarketplaceApi,
  GcpMarketplaceUnavailable,
  gcpMarketplacePrerequisiteGuidance,
} from '../ce/marketplace-port';
import { observeGcpOwnedDeployment } from '../ce/owned-status';
import { planGcpCe } from '../ce/planner';
import { readGcpCePolicy } from '../ce/policy';
import { collectGcpLaunchPreflight, supportsGcpLaunchPreflight } from '../ce/preflight';
import { createGcpPreflightPort } from '../ce/preflight-port';
import { GcpTerraformSetupRequired, requestGcpTerraformService } from '../ce/runtime-prerequisites';
import { assertGcpSiteAccessProfile, GcpSiteAccessMappingUnavailable, validateGcpSiteAccess } from '../ce/site-access';
import { googleTerraformEnvironment } from '../ce/terraform-google-environment';
import { applyPublicTerraformDeployment, planPublicTerraformDeployment } from '../ce/terraform-public';
import { openPublicTerraformRuntime } from '../ce/terraform-public-runtime';
import { applyPublicTerraformTeardown, planPublicTerraformTeardown } from '../ce/terraform-public-teardown';
import { resumeGcpTerraformSession } from '../ce/terraform-session';
import { applyGcpTerraformTeardown, planGcpTerraformTeardown } from '../ce/terraform-teardown';
import {
  GCP_CE_OPERATIONS,
  type GcpCeEngine,
  type GcpCeIntent,
  type GcpCeIntentInput,
  type GcpCeOperation,
} from '../ce/types';
import {
  isF5LoginProfileSelector,
  normalizeGcpCeIntent,
  selectF5LoginProfile,
  validateIntent,
  validateScope,
} from '../ce/validation';
import { inventoryArgs } from '../gcloud/arguments';
import { execGcloudJson, type GcloudExecApi, GcloudExecError } from '../gcloud/exec';
import type { PluginInterface } from '../gcloud/types';
import { detectErrorType, makeExecApi } from './shared';

function result(
  tool: string,
  data: Record<string, unknown>,
  isError = false,
): {
  content: Array<{ type: 'text'; text: string }>;
  details: Record<string, unknown> & { tool: string };
  isError?: true;
} {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    details: { tool, ...data },
    ...(isError ? { isError: true } : {}),
  };
}
const TERRAFORM_PREREQUISITES = [
  'xcsh plugin install terraform',
  'xcsh plugin setup terraform',
  'shared Terraform GCP runner',
];
const UNKNOWN = {
  registration: 'unknown',
  physicalInterfaceIdentity: 'unknown',
  platformHealth: 'unknown',
  routing: 'unknown',
  applicationTraffic: 'unknown',
};
async function platformService(pi: PluginInterface): Promise<CePlatformService> {
  const events = pi.events as { emit?(channel: string, data: unknown): void } | undefined;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Shared Platform CE service unavailable')), 2000);
    events?.emit?.(CE_SERVICE_CHANNEL, {
      version: 2,
      resolve: (service: CePlatformService) => {
        clearTimeout(timer);
        resolve(service);
      },
    });
  });
}
export function createGcpCeTools(
  pi: PluginInterface,
  makeApi: (cwd: string) => GcloudExecApi = makeExecApi,
  contract = resolveGcpContract,
  getPlatform: () => Promise<CePlatformService> = () => platformService(pi),
  preflight = collectGcpLaunchPreflight,
  policy = readGcpCePolicy,
  terraformSession: typeof resumeGcpTerraformSession = async (platform, intent) =>
    resumeGcpTerraformSession(platform, intent, await requestGcpTerraformService(pi.events, undefined)),
  funding = collectCurrentGcpCorporateFunding,
  publicTerraformRuntime: typeof openPublicTerraformRuntime = async (platform, api, intent, signal) =>
    openPublicTerraformRuntime(platform, api, intent, signal, await requestGcpTerraformService(pi.events, signal)),
  initialPlanner?: ReturnType<typeof createInitialGcpQualificationPlanner>,
  initialWorkflow?: ReturnType<typeof createInitialGcpQualificationWorkflow>,
) {
  const { Type } = pi.typebox;
  const definitions = [
    [
      'gcp_ce_access_prepare',
      'Prepare one original campaign-only CE and observer SSH key set before Terraform HA planning. Requires explicit Terraform engine, deployment, Platform context and one SSH source IPv4 /32. Returns public keys only; submits no cloud resources.',
    ],
    [
      'gcp_project_identity',
      'Describe an explicit Google Cloud (GCP/GCloud) project via gcloud projects describe: project ID, project number and lifecycle state. Does not change the active project or authenticate.',
    ],
    [
      'gcp_compute_discover',
      'Discover exact F5 images and licenses, billing, APIs, machines and quotas for an explicit project/region. Unknown prerequisites remain explicit.',
    ],
    [
      'gcp_marketplace_agreement',
      'Discover and qualify the pinned F5 image Marketplace consent. Save an exact agreement document review and accept programmatically with its approvedPlanHash. Unavailable API, prerequisite terms and ambiguous mappings remain explicit; this tool places no orders.',
    ],
    [
      'gcp_ce_inventory',
      'List cloud instances labeled for a CE deployment. Labels are candidate ownership only; platform registration, interface identity and traffic remain unknown.',
    ],
    [
      'gcp_ce_plan',
      'Review a single-node BYOL deployment or owning-engine teardown. Explicit initial-terraform-ha qualification reviews the exact three-node Terraform scope and 21 resources. Initial execution requires original capture and cleanup admission. Collects prerequisites server-side; without an operation, returns readiness.',
    ],
    [
      'gcp_ce_apply',
      'Apply or resume an exact reviewed deployment or owning-engine teardown with operation and approvedPlanHash. Explicit initial-terraform-ha executes the reviewed three-node scope with original capture and typed cleanup. Terraform inspects consumed submissions and requires a separate delete-only review for partial cleanup. Cloud creation does not imply registration, health or traffic.',
    ],
    [
      'gcp_ce_status',
      'Observe cloud instance provisioning for an explicit deployment without inferring F5 or traffic health.',
    ],
    [
      'gcp_ce_diagnose',
      'Report read-only cloud provisioning and separate unknown platform/interface/routing/traffic evidence. No packet collection or intrusive diagnostics.',
    ],
    ['gcp_ce_upgrade', 'Report GCP upgrade availability; upgrades require a reviewed plan and qualified F5 contract.'],
    ['gcp_ce_failover', 'Report GCP failover availability; no outage is induced without a qualified reviewed plan.'],
    [
      'gcp_ce_teardown',
      'Prepare an owning-engine teardown plan from exact deployment and identity ledgers; initial-terraform-ha uses the original 21-resource reviewed scope. Apply only with its approvedPlanHash; labels alone never authorize deletion.',
    ],
  ];
  return definitions.map(([tool, description]) => ({
    name: tool,
    label: tool.replaceAll('_', ' '),
    description,
    parameters: Type.Object({
      project: Type.String({ description: 'Explicit target project ID' }),
      region: Type.Optional(Type.String({ description: 'Explicit region; required for discovery and plan' })),
      deploymentName: Type.Optional(
        Type.String({ description: 'Exact deployment label; required for inventory/status/diagnose' }),
      ),
      loginProfile: Type.Optional(Type.String({ description: 'Explicit active F5 login profile selector' })),
      platformContext: Type.Optional(
        Type.String({ description: 'Existing F5 context selector for legacy deployment records' }),
      ),
      sshSourceCidr: Type.Optional(
        Type.String({ description: 'One canonical IPv4 /32 source for campaign observer SSH' }),
      ),
      engine: Type.Optional(
        Type.Union([Type.Literal('native'), Type.Literal('terraform')], {
          description: 'Owning engine; native is the conversational default',
        }),
      ),
      intent: Type.Optional(
        Type.Object(
          {
            engine: Type.Optional(Type.Union([Type.Literal('native'), Type.Literal('terraform')])),
            loginProfile: Type.Optional(Type.String({ description: 'Explicit active F5 login profile selector' })),
          },
          {
            additionalProperties: true,
            description:
              'Required for readiness planning and deployment as a versioned JSON object; ledger-based teardown can omit it. The owning engine stays in intent.engine; deployment fields are validated by the selected operation.',
          },
        ),
      ),
      operation: Type.Optional(
        Type.Union(
          GCP_CE_OPERATIONS.map((operation) => Type.Literal(operation)),
          {
            description: 'Explicit owning-engine operation; unqualified mappings refuse before cloud access',
          },
        ),
      ),
      qualification: Type.Optional(
        Type.Literal('initial-terraform-ha', {
          description:
            'Use the exact three-node Terraform initial qualification for reviewed deployment or typed cleanup with separate approval.',
        }),
      ),
      approvedPlanHash: Type.Optional(
        Type.String({
          description: 'Exact SHA-256 of the saved deployment, teardown or agreement plan approved for execution',
        }),
      ),
      agreement: Type.Optional(
        Type.String({
          description: 'Exact Google Marketplace agreement resource, if automatic mapping is unavailable',
        }),
      ),
      agreementDocument: Type.Optional(
        Type.String({ description: 'Exact versioned document beneath that agreement; server validation is required' }),
      ),
      enableMarketplaceApi: Type.Optional(
        Type.Boolean({
          description:
            'Explicitly request enabling the scoped Consumer Procurement API prerequisite before consent qualification',
        }),
      ),
    }),
    async execute(
      _id: string,
      input: {
        project: string;
        region?: string;
        deploymentName?: string;
        loginProfile?: string;
        platformContext?: string;
        sshSourceCidr?: string;
        engine?: GcpCeEngine;
        intent?: GcpCeIntentInput;
        operation?: GcpCeOperation;
        qualification?: 'initial-terraform-ha';
        approvedPlanHash?: string;
        agreement?: string;
        agreementDocument?: string;
        enableMarketplaceApi?: boolean;
      },
      signal: AbortSignal | undefined,
      _update: unknown,
      ctx: { cwd: string },
    ) {
      const { loginProfile, intent, ...rest } = input;
      const params: typeof rest & { intent?: GcpCeIntent } = rest;
      let mutationAttempted = false;
      try {
        const selector = selectF5LoginProfile(loginProfile, rest.platformContext);
        if (selector !== undefined) params.platformContext = selector;
        if (intent !== undefined) params.intent = normalizeGcpCeIntent(intent);
        validateScope(params.project, params.region);
        if (params.engine !== undefined && !['native', 'terraform'].includes(params.engine))
          throw new Error('Invalid owning engine');
        const requestedEngine = params.engine ?? 'native';
        const owningEngine = params.intent?.engine;
        if ((owningEngine === 'native' || owningEngine === 'terraform') && owningEngine !== requestedEngine) {
          // Report only validated engine enums. No adapter, cloud read or
          // mutation has started, and the owning engine is never rewritten.
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'owning_engine_mismatch',
              requestedEngine,
              owningEngine,
              required: ['Select the owning deployment engine'],
              cloudReadAttempted: false,
              mutationAttempted: false,
            },
            true,
          );
        }
        if (signal?.aborted) throw new Error('Operation cancelled');
        if (params.qualification !== undefined && params.qualification !== 'initial-terraform-ha')
          throw new Error('Invalid initial qualification selector');
        if (params.operation && !GCP_CE_OPERATIONS.includes(params.operation))
          throw new Error('Invalid lifecycle operation');
        const requestedOperation =
          tool === 'gcp_ce_upgrade' ? 'upgrade' : tool === 'gcp_ce_failover' ? 'failover' : params.operation;
        if (
          ['gcp_ce_plan', 'gcp_ce_apply', 'gcp_ce_upgrade', 'gcp_ce_failover'].includes(tool) &&
          requestedOperation &&
          !['deploy', 'teardown'].includes(requestedOperation)
        ) {
          if (
            params.intent &&
            (params.intent.operation !== requestedOperation ||
              params.intent.engine !== (params.engine ?? 'native') ||
              params.intent.project !== params.project ||
              params.intent.region !== params.region)
          )
            throw new Error('Operation intent scope differs');
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'gcp_operation_not_qualified',
              operation: requestedOperation,
              engine: requestedEngine,
              ...(requestedEngine === 'terraform' ? { terraformReadiness: 'not_checked' } : {}),
              mutationAttempted: false,
              required: [
                `qualified GCP ${requestedOperation} mapping and consumer admission`,
                'reviewed owning-engine plan',
                'original resource identity and restoration evidence',
                ...(requestedOperation === 'upgrade' ? ['current supported software and OS upgrade targets'] : []),
                ...(['repair', 'failover'].includes(requestedOperation)
                  ? ['content-verified recovery within 120 seconds from the required command or disruption start']
                  : []),
                ...(requestedEngine === 'terraform' ? TERRAFORM_PREREQUISITES : []),
              ],
            },
            true,
          );
        }
        if (
          (tool === 'gcp_ce_plan' && (params.operation === undefined || params.operation === 'deploy')) ||
          (tool === 'gcp_ce_apply' && params.operation === 'deploy')
        ) {
          const inspected = inspectGcpCeIntentInput(params.intent);
          const inputIssues = [
            ...(!params.region ? [{ field: 'region', requirement: 'required' as const }] : []),
            ...inspected.issues,
          ];
          if (inputIssues.length) {
            const absent = params.intent === undefined || params.intent === null;
            return result(
              tool,
              {
                schemaVersion: 2,
                availability: 'unavailable',
                reason: absent
                  ? 'gcp_ce_intent_required'
                  : inputIssues.some(({ requirement }) => requirement === 'object' || requirement === 'array')
                    ? 'gcp_ce_intent_invalid'
                    : 'gcp_ce_intent_incomplete',
                engine: requestedEngine,
                ...(requestedEngine === 'terraform' ? { terraformReadiness: 'not_checked' } : {}),
                requiredFields: absent
                  ? [
                      ...(!params.region ? ['region'] : []),
                      ...GCP_CE_REQUIRED_INTENT_FIELDS.map((field) => `intent.${field}`),
                    ]
                  : inputIssues.map(({ field }) => field),
                inputIssues,
                inputIssuesTruncated: inspected.truncated,
                required: [
                  'Provide a schema-v1 or schema-v2 CE intent with explicit site/node, image/license and network identities',
                  'Use the selected engine and matching explicit project and region',
                  ...(requestedEngine === 'terraform' ? TERRAFORM_PREREQUISITES : []),
                ],
                cloudReadAttempted: false,
                mutationAttempted: false,
              },
              true,
            );
          }
        }
        if (params.qualification === 'initial-terraform-ha') {
          const requiredFields = (['intent', 'region', 'deploymentName', 'platformContext'] as const).filter(
            (field) => !params[field],
          );
          if (requiredFields.length)
            return result(
              tool,
              {
                schemaVersion: 2,
                availability: 'unavailable',
                reason: 'initial_request_scope_required',
                engine: requestedEngine,
                requiredFields,
                required: ['Provide the retained original initial deployment intent and matching scope'],
                cloudReadAttempted: false,
                mutationAttempted: false,
              },
              true,
            );
          if (!params.intent) throw new Error('Original initial request intent required');
          if (params.engine !== 'terraform' || params.intent.engine !== 'terraform')
            throw new Error('Initial qualification requires explicitly selecting Terraform');
          assertInitialGcpQualificationScope(params.intent);
          if (
            params.project !== params.intent.project ||
            params.region !== params.intent.region ||
            params.deploymentName !== params.intent.deploymentName ||
            params.platformContext !== params.intent.platformContext
          )
            throw new Error('Original initial request scope differs');
          const deploymentPlan =
            tool === 'gcp_ce_plan' && params.operation === 'deploy' && params.approvedPlanHash === undefined;
          if (!deploymentPlan) {
            const phase =
              tool === 'gcp_ce_apply' && params.operation === 'deploy'
                ? 'apply'
                : tool === 'gcp_ce_plan' && params.operation === 'teardown' && params.approvedPlanHash === undefined
                  ? 'cleanup-plan'
                  : ['gcp_ce_apply', 'gcp_ce_teardown'].includes(tool) && params.operation === 'teardown'
                    ? 'cleanup-apply'
                    : undefined;
            if (!phase) throw new Error('Unsupported initial qualification tool operation');
            if (phase !== 'cleanup-plan' && !/^sha256:[a-f0-9]{64}$/.test(params.approvedPlanHash ?? ''))
              return result(
                tool,
                {
                  schemaVersion: 2,
                  availability: 'unavailable',
                  reason: 'initial_plan_approval_required',
                  engine: 'terraform',
                  required: [
                    'approvedPlanHash from the exact reviewed initial plan',
                    phase === 'apply'
                      ? 'Review deployment with gcp_ce_plan operation=deploy qualification=initial-terraform-ha'
                      : 'Review cleanup with gcp_ce_plan operation=teardown qualification=initial-terraform-ha',
                  ],
                  cloudReadAttempted: false,
                  mutationAttempted: false,
                },
                true,
              );
            let selected: Promise<CePlatformService> | undefined, selectedApi: GcloudExecApi | undefined;
            const platform = () => (selected ??= getPlatform()),
              api = () => (selectedApi ??= makeApi(ctx.cwd));
            const workflow =
              initialWorkflow ??
              createInitialGcpQualificationWorkflow({
                platform,
                api,
                terraform: (initialSignal) => requestGcpTerraformService(pi.events, initialSignal),
                sources: async () => createGcpDeploymentSources(await platform(), api()),
                runtime: async (intent, initialSignal) =>
                  openPublicTerraformRuntime(
                    await platform(),
                    api(),
                    intent,
                    initialSignal,
                    await requestGcpTerraformService(pi.events, initialSignal),
                  ),
                onApplyRequested: () => {
                  mutationAttempted = true;
                },
              });
            try {
              const output = await workflow(
                {
                  phase,
                  project: params.project,
                  region: params.region,
                  deploymentName: params.deploymentName,
                  platformContext: params.platformContext,
                  engine: params.engine,
                  intent: params.intent,
                  approvedPlanHash: params.approvedPlanHash,
                },
                signal,
              );
              return result(tool, { qualification: 'initial-terraform-ha', engine: 'terraform', ...output });
            } catch (error) {
              if (error instanceof InitialGcpCleanupFailure || error instanceof InitialGcpApplyFailure)
                return result(
                  tool,
                  {
                    availability: 'unavailable',
                    reason: error.code,
                    phase: error.phase,
                    ...(error instanceof InitialGcpApplyFailure && INITIAL_GCP_APPLY_STAGES.includes(error.stage)
                      ? { stage: error.stage }
                      : {}),
                    engine: 'terraform',
                    mutationAttempted,
                    privateFailureSha256: error.failureEvidence.binding.sha256,
                    required: [
                      error instanceof InitialGcpApplyFailure
                        ? 'Preserve original authority and diagnose the private apply failure before resuming'
                        : 'Preserve original authority and diagnose the private cleanup failure before resuming',
                    ],
                  },
                  true,
                );
              if (error instanceof InitialGcpWorkflowUnavailable)
                return result(
                  tool,
                  {
                    availability: 'unavailable',
                    reason: 'initial_qualification_execution_unavailable',
                    engine: 'terraform',
                    mutationAttempted,
                    required: error.required,
                  },
                  true,
                );
              throw error;
            }
          }
          let selectedPlatform: Promise<CePlatformService> | undefined;
          let selectedApi: GcloudExecApi | undefined;
          const initialPlatform = () => (selectedPlatform ??= getPlatform());
          const initialApi = () => (selectedApi ??= makeApi(ctx.cwd));
          const planner =
            initialPlanner ??
            createInitialGcpQualificationPlanner({
              sources: async () => createGcpDeploymentSources(await initialPlatform(), initialApi()),
              runtime: async (intent, initialSignal) => {
                const installed = await requestGcpTerraformService(pi.events, initialSignal);
                if (!installed.bindGcpCaptureAccess) throw new GcpTerraformSetupRequired();
                return openPublicTerraformRuntime(
                  await initialPlatform(),
                  initialApi(),
                  intent,
                  initialSignal,
                  installed,
                );
              },
            });
          const reviewed = await planner(
            {
              project: params.project,
              region: params.region,
              deploymentName: params.deploymentName,
              platformContext: params.platformContext,
              engine: params.engine,
              intent: params.intent,
            },
            signal,
          );
          return result(tool, {
            qualification: 'initial-terraform-ha',
            availability: 'initial-review-required',
            engine: 'terraform',
            plan: reviewed.review,
            reviewSourceSha256: reviewed.record.binding.sha256,
            executionSubmitted: false,
            publicationQualified: false,
          });
        }
        const api = makeApi(ctx.cwd);
        if (tool === 'gcp_ce_access_prepare') {
          if (
            params.engine !== 'terraform' ||
            !params.region ||
            !params.deploymentName ||
            !params.platformContext ||
            !params.sshSourceCidr ||
            params.operation ||
            params.approvedPlanHash ||
            params.intent
          )
            throw new Error('Explicit pre-plan GCP Terraform campaign access scope required');
          const service = await requestGcpTerraformService(pi.events, signal);
          if (!service.prepareGcpCaptureAccess) throw new GcpTerraformSetupRequired();
          const access = await service.prepareGcpCaptureAccess(
            {
              deploymentId: params.deploymentName,
              provider: 'gcp',
              engine: 'terraform',
              account: params.project,
              region: params.region,
            },
            { platformContext: params.platformContext, sshSourceCidr: params.sshSourceCidr },
          );
          if (
            access?.schemaVersion !== 1 ||
            Object.keys(access).sort().join(',') !== 'cePublicKey,observerPublicKey,schemaVersion' ||
            access.cePublicKey === access.observerPublicKey
          )
            throw new Error('Original campaign public access result differs');
          for (const publicKey of [access.cePublicKey, access.observerPublicKey])
            validateGcpSiteAccess({ schemaVersion: 1, profile: 'site-ssh-sli', publicKey });
          return result(tool, {
            availability: 'campaign-access-prepared',
            cloudSubmission: false,
            mutationAttempted: false,
            initialAccess: { schemaVersion: 1, profile: 'site-ssh-sli', publicKey: access.cePublicKey },
            observer: {
              schemaVersion: 1,
              profile: 'original-ha-observer',
              publicKey: access.observerPublicKey,
              sshSourceCidr: params.sshSourceCidr,
            },
          });
        }
        if (['gcp_ce_plan', 'gcp_ce_apply'].includes(tool) && params.operation === 'deploy') {
          const intent = params.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.engine !== (params.engine ?? 'native') ||
            intent.operation !== 'deploy' ||
            (params.deploymentName !== undefined && params.deploymentName !== intent.deploymentName) ||
            (params.platformContext !== undefined && params.platformContext !== intent.platformContext)
          )
            throw new Error('Explicit deployment intent scope required');
          validateIntent(intent);
          assertGcpSiteAccessProfile(intent);
          if (tool === 'gcp_ce_plan' && params.approvedPlanHash)
            throw new Error('Planning tool cannot apply authorization');
          if (tool === 'gcp_ce_apply' && !params.approvedPlanHash)
            throw new Error('Exact reviewed deployment hash required');
          const platform = await getPlatform();
          const sources = createGcpDeploymentSources(platform, api);
          sources.contract = (signal) => contract(undefined, signal);
          sources.policy = policy;
          sources.preflight = (intent, signal) =>
            preflight(intent, createGcpPreflightPort(api, intent.project), signal);
          sources.funding = (intent, signal) => funding(api, intent.project, signal);
          if (intent.engine === 'terraform') {
            const runtime = await publicTerraformRuntime(platform, api, intent, signal);
            return await withTerraformSession(runtime.session, async () => {
              if (tool === 'gcp_ce_plan') {
                const plan = await planPublicTerraformDeployment(runtime, platform, intent, sources, signal);
                return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
              }
              const evidence = await applyPublicTerraformDeployment(
                runtime,
                platform,
                intent,
                params.approvedPlanHash as string,
                sources,
                signal,
                () => {
                  mutationAttempted = true;
                },
              );
              return result(
                tool,
                { availability: 'terraform-deployment', ...evidence, mutationAttempted },
                evidence.state === 'reconciliation-required',
              );
            });
          }
          if (tool === 'gcp_ce_apply') {
            const evidence = await applyGcpDeploymentReview(
              platform,
              api,
              intent,
              params.approvedPlanHash as string,
              sources,
              signal,
              () => {
                mutationAttempted = true;
              },
            );
            return result(tool, { availability: 'native-deployment', ...evidence, mutationAttempted });
          }
          const plan = await planGcpDeploymentReview(platform, api, intent, sources, signal);
          return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
        }
        if (tool === 'gcp_marketplace_agreement') {
          const intent = params.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.engine !== (params.engine ?? 'native')
          )
            throw new Error('Explicit Marketplace intent scope required');
          validateIntent(intent);
          if (!!params.agreement !== !!params.agreementDocument)
            throw new Error('Both agreement and document references required');
          const platform = await getPlatform();
          const store = await platform.storage({
            deploymentId: intent.deploymentName,
            provider: 'gcp',
            engine: intent.engine,
            account: intent.project,
            region: intent.region,
          });
          const port = createGcpMarketplacePort(
            api,
            intent,
            params.agreement && params.agreementDocument
              ? { agreement: params.agreement, agreementDocument: params.agreementDocument }
              : undefined,
            undefined,
            signal,
          );
          const release = await acquireProcessLock(join(store.directory, '.gcp-deployment-lock'));
          try {
            if (params.enableMarketplaceApi) await enableGcpMarketplaceApi(api, intent.project, signal);
            if (intent.image.name.endsWith('-byol') && !params.agreement) {
              const currentFunding = params.approvedPlanHash
                ? await gcpByolAuthorizationStage(
                    store,
                    intent,
                    'funding',
                    () => funding(api, intent.project, signal),
                    signal,
                  )
                : await funding(api, intent.project, signal);
              const source = {
                query: createGcpPreflightPort(api, intent.project).query,
                document: fetchGcpByolDocument,
              };
              if (params.approvedPlanHash) {
                const approvedHash = params.approvedPlanHash;
                const authorization = await gcpByolAuthorizationStage(
                  store,
                  intent,
                  'terms-authorization',
                  () => authorizeGcpByolTerms(intent, source, currentFunding, store, approvedHash, signal),
                  signal,
                );
                return result(tool, { availability: 'byol-terms-authorized', authorization, mutationAttempted: false });
              }
              const plan = await planGcpByolTerms(intent, source, currentFunding, store, signal);
              return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
            }
            if (params.approvedPlanHash) {
              const receipt = await applyGcpMarketplaceAcceptance(port, store, params.approvedPlanHash, () => {
                mutationAttempted = true;
              });
              return result(tool, { availability: 'accepted', receipt, mutationAttempted });
            }
            const plan = await planGcpMarketplaceAcceptance(port, store);
            return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
          } finally {
            await release();
          }
        }
        if (
          (tool === 'gcp_ce_teardown' && params.deploymentName) ||
          (['gcp_ce_plan', 'gcp_ce_apply'].includes(tool) && params.operation === 'teardown')
        ) {
          if (tool === 'gcp_ce_plan' && params.approvedPlanHash)
            throw new Error('Planning tool cannot apply teardown authorization');
          const engine = params.engine ?? 'native';
          if (
            !params.region ||
            !params.deploymentName ||
            !/^[a-z][a-z0-9-]{0,62}$/.test(params.deploymentName) ||
            !params.platformContext ||
            !isF5LoginProfileSelector(params.platformContext)
          )
            throw new Error('Explicit persisted teardown scope required');
          const platform = await getPlatform();
          const store = await platform.storage({
            deploymentId: params.deploymentName,
            provider: 'gcp',
            engine,
            account: params.project,
            region: params.region,
          });
          const saved = (await store.read(
            engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
          )) as { intent?: GcpCeIntent };
          const intent = saved.intent;
          if (
            !intent ||
            intent.project !== params.project ||
            intent.region !== params.region ||
            intent.deploymentName !== params.deploymentName ||
            intent.platformContext !== params.platformContext ||
            intent.engine !== engine
          )
            throw new Error('Persisted teardown intent differs');
          const boundary = await contract(undefined, signal);
          const receipt = await policy();
          if (engine === 'terraform') {
            if (!platform.gcpObservations) throw new Error('Scoped Terraform Platform observations unavailable');
            const observations = await platform.gcpObservations(
              {
                deploymentId: intent.deploymentName,
                provider: 'gcp',
                engine,
                account: intent.project,
                region: intent.region,
              },
              intent.platformContext,
              signal,
            );
            const observeTeardown = observations.teardown?.bind(observations);
            const readEnvironment = observations.terraformEnvironment?.bind(observations);
            if (!observeTeardown || !readEnvironment)
              throw new Error('Qualified Terraform teardown channels unavailable');
            const session = await terraformSession(platform, intent);
            return await withTerraformSession(session, async () => {
              const credentials = await readEnvironment();
              const environment = await googleTerraformEnvironment(
                session,
                api,
                intent,
                { ...process.env, ...credentials },
                signal,
              );
              const runtime = {
                store,
                session,
                api,
                observePlatform: observeTeardown,
                environment,
              };
              let storedInputs: { inputs?: { configurationVersion?: number } } | undefined;
              try {
                storedInputs = (await store.read('gcp-terraform-session-inputs.json')) as typeof storedInputs;
              } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
              }
              if (
                storedInputs?.inputs?.configurationVersion === 2 ||
                storedInputs?.inputs?.configurationVersion === 3
              ) {
                if (params.approvedPlanHash) {
                  const evidence = await applyPublicTerraformTeardown(
                    runtime,
                    intent,
                    boundary,
                    receipt,
                    params.approvedPlanHash,
                    signal,
                    () => {
                      mutationAttempted = true;
                    },
                  );
                  return result(
                    tool,
                    { availability: 'terraform-teardown', ...evidence, mutationAttempted },
                    evidence.state === 'reconciliation-required',
                  );
                }
                if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed Terraform cleanup hash required');
                const plan = await planPublicTerraformTeardown(runtime, intent, boundary, receipt, signal);
                return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
              }
              if (params.approvedPlanHash) {
                const evidence = await applyGcpTerraformTeardown(
                  runtime,
                  intent,
                  boundary,
                  receipt,
                  params.approvedPlanHash,
                  signal,
                  () => {
                    mutationAttempted = true;
                  },
                );
                return result(tool, { availability: 'candidate-terraform-teardown', ...evidence, mutationAttempted });
              }
              if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed Terraform hash required');
              const plan = await planGcpTerraformTeardown(runtime, intent, boundary, receipt, signal);
              return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
            });
          }
          if (params.approvedPlanHash) {
            const evidence = await applyGcpDeploymentTeardown(
              platform,
              api,
              intent,
              params.approvedPlanHash,
              boundary,
              receipt,
              signal,
              () => {
                mutationAttempted = true;
              },
            );
            return result(tool, {
              availability: 'supported-native-teardown',
              ...evidence,
              mutationAttempted,
            });
          }
          if (tool === 'gcp_ce_apply') throw new Error('Exact reviewed hash required');
          const plan = await planGcpDeploymentTeardown(platform, api, intent, boundary, receipt, signal);
          return result(tool, { availability: 'review-required', plan, mutationAttempted: false });
        }
        if (tool === 'gcp_project_identity') {
          const raw = await execGcloudJson<{ projectId?: string; projectNumber?: string; lifecycleState?: string }>(
            api,
            ['projects', 'describe', params.project, `--project=${params.project}`],
            signal,
          );
          if (raw.projectId !== params.project || !/^\d+$/.test(raw.projectNumber ?? ''))
            throw new Error('Project identity mismatch');
          return result(tool, {
            project: raw.projectId,
            projectNumber: raw.projectNumber,
            lifecycleState: raw.lifecycleState,
          });
        }
        if (['gcp_compute_discover', 'gcp_ce_plan'].includes(tool)) {
          if (!params.region) throw new Error('Explicit region required');
          if (
            tool === 'gcp_ce_plan' &&
            (!params.intent ||
              params.intent.project !== params.project ||
              params.intent.region !== params.region ||
              params.intent.engine !== (params.engine ?? 'native'))
          )
            throw new Error('Intent scope/owning engine mismatch');
          if (tool === 'gcp_ce_plan') validateIntent(params.intent as GcpCeIntent);
          const discovery = await discoverGcp(api, params.project, params.region, signal);
          if (tool === 'gcp_compute_discover') return result(tool, { discovery });
          const boundary = await contract(undefined, signal);
          const policyReceipt = await policy();
          const intent = params.intent as GcpCeIntent;
          const profileSupported = supportsGcpLaunchPreflight(intent);
          const prerequisites = profileSupported
            ? await preflight(intent, createGcpPreflightPort(api, params.project), signal)
            : undefined;
          let fundingReceipt: Awaited<ReturnType<typeof collectCurrentGcpCorporateFunding>> | undefined;
          try {
            fundingReceipt = await funding(api, intent.project, signal);
          } catch {
            signal?.throwIfAborted();
          }
          let byolAuthorization: Awaited<ReturnType<typeof assertGcpByolAuthorization>> | undefined;
          if (fundingReceipt && intent.image.name.endsWith('-byol')) {
            try {
              const platform = await getPlatform();
              const store = await platform.storage({
                deploymentId: intent.deploymentName,
                provider: 'gcp',
                engine: intent.engine,
                account: intent.project,
                region: intent.region,
              });
              byolAuthorization = await assertGcpByolAuthorization(
                intent,
                { query: createGcpPreflightPort(api, intent.project).query, document: fetchGcpByolDocument },
                fundingReceipt,
                store,
                signal,
              );
            } catch {
              signal?.throwIfAborted();
            }
          }
          const plan = planGcpCe(
            intent,
            discovery,
            Date.now(),
            policyReceipt,
            prerequisites,
            fundingReceipt,
            byolAuthorization,
          );
          return result(tool, { availability: 'unavailable', boundary, plan });
        }
        if (['gcp_ce_inventory', 'gcp_ce_status', 'gcp_ce_diagnose'].includes(tool)) {
          if (!params.deploymentName || !/^[a-z][a-z0-9-]{0,62}$/.test(params.deploymentName))
            throw new Error('Exact deployment name required');
          if (['gcp_ce_status', 'gcp_ce_diagnose'].includes(tool) && params.platformContext) {
            if (!params.region || !isF5LoginProfileSelector(params.platformContext))
              throw new Error('Explicit region and persisted platform context required');
            const platform = await getPlatform();
            if (!platform.gcpObservations) throw new Error('Shared GCP observations unavailable');
            const owner = {
              deploymentId: params.deploymentName,
              provider: 'gcp' as const,
              engine: params.engine ?? 'native',
              account: params.project,
              region: params.region,
            };
            const store = await platform.storage(owner);
            const saved = (await store.read(
              owner.engine === 'terraform' ? 'gcp-terraform-input-identity.json' : 'gcp-deployment-intent.json',
            )) as { intent?: GcpCeIntent; platformContext?: string };
            if (
              !saved?.intent ||
              saved.platformContext !== params.platformContext ||
              saved.intent.platformContext !== params.platformContext ||
              saved.intent.engine !== owner.engine ||
              saved.intent.project !== params.project ||
              saved.intent.region !== params.region ||
              saved.intent.deploymentName !== params.deploymentName
            )
              throw new Error('Persisted deployment intent/context differs');
            const observations = await platform.gcpObservations(owner, params.platformContext, signal);
            const evidence = await observeGcpOwnedDeployment(
              store,
              saved.intent,
              (node, zone) => ({
                cloud: () =>
                  execGcloudJson(
                    api,
                    [
                      'compute',
                      'instances',
                      'describe',
                      node,
                      `--project=${params.project}`,
                      `--zone=${zone}`,
                      '--format=json(id,name,zone,status,networkInterfaces)',
                    ],
                    signal,
                  ),
                ...observations,
              }),
              signal,
            );
            return result(tool, { availability: 'read-only', evidence, mutationAttempted: false });
          }
          const raw = await execGcloudJson<Array<Record<string, unknown>>>(
            api,
            inventoryArgs(params.project, params.deploymentName),
            signal,
          );
          if (!Array.isArray(raw)) throw new Error('Malformed inventory');
          // Allowlist fields: never export metadata, startup scripts, service accounts or bootstrap.
          const instances = raw
            .filter(
              (r) => (r.labels as Record<string, string> | undefined)?.['xcsh-deployment'] === params.deploymentName,
            )
            .map((r) => ({
              id: r.id,
              name: r.name,
              zone: r.zone,
              status: r.status,
              ownership: 'candidate-label-only',
            }));
          return result(tool, {
            schemaVersion: 1,
            project: params.project,
            deploymentName: params.deploymentName,
            observedAt: new Date().toISOString(),
            instances,
            cloudProvisioning: 'observed',
            ...UNKNOWN,
            absence: 'not-established',
            owningEngine: 'not-established',
          });
        }
        const boundary = await contract(undefined, signal);
        return result(
          tool,
          {
            availability: 'unavailable',
            reason: boundary.reason,
            boundary,
            engine: params.engine ?? 'native',
            mutationAttempted: false,
            required: [
              'qualified GCP API/policy mappings',
              'shared Platform CE runtime',
              'owning-engine deployment ledger',
              ...(params.engine === 'terraform' ? ['shared Terraform GCP runner'] : []),
            ],
          },
          true,
        );
      } catch (error) {
        signal?.throwIfAborted();
        if (tool === 'gcp_marketplace_agreement' && error instanceof GcpByolAuthorizationFailure)
          return result(
            tool,
            {
              availability: 'unavailable',
              reason: 'gcp_byol_authorization_unavailable',
              phase: 'byol-authorization',
              ...(GCP_BYOL_AUTHORIZATION_STAGES.includes(error.stage) ? { stage: error.stage } : {}),
              engine: params.engine ?? 'native',
              mutationAttempted,
              privateFailureSha256: error.failureEvidence.binding.sha256,
              required: [
                'Preserve original reviewed terms and diagnose the private authorization failure before resuming',
              ],
            },
            true,
          );
        if (
          tool === 'gcp_ce_plan' &&
          params.qualification === 'initial-terraform-ha' &&
          !mutationAttempted &&
          error instanceof InitialGcpPlanUnavailable &&
          Object.hasOwn(INITIAL_GCP_PLAN_GUIDANCE, error.stage)
        )
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: error.code,
              stage: error.stage,
              engine: 'terraform',
              required: [...INITIAL_GCP_PLAN_GUIDANCE[error.stage]],
              ...(error.failureEvidence ? { privateFailureSha256: error.failureEvidence.binding.sha256 } : {}),
              executionSubmitted: false,
              mutationAttempted: false,
            },
            true,
          );
        if (!mutationAttempted && error instanceof GcpSiteAccessMappingUnavailable)
          return result(
            tool,
            {
              availability: 'unavailable',
              reason: 'gcp_site_access_mapping_unavailable',
              engine: params.engine ?? 'native',
              profile: 'site-ssh-sli',
              required: [
                'two-interface external-IP Terraform HA profile',
                'verified published XC Site admin key and SLI local-service mapping',
              ],
              mutationAttempted: false,
            },
            true,
          );
        const preparationFailure = error as { code?: unknown; stage?: unknown } | null;
        const wireStage =
          error instanceof Error
            ? /^gcp_capture_access_preparation_unavailable:(runtime|ssh-clients|platform-service|storage|keys)$/.exec(
                error.message,
              )?.[1]
            : undefined;
        const preparationStage =
          preparationFailure?.code === 'gcp_capture_access_preparation_unavailable'
            ? preparationFailure.stage
            : wireStage;
        if (
          tool === 'gcp_ce_access_prepare' &&
          GCP_CAPTURE_PREPARATION_STAGES.includes(preparationStage as (typeof GCP_CAPTURE_PREPARATION_STAGES)[number])
        ) {
          const stage = preparationStage as (typeof GCP_CAPTURE_PREPARATION_STAGES)[number];
          const required =
            stage === 'runtime' || stage === 'ssh-clients'
              ? [
                  'xcsh plugin setup terraform',
                  stage === 'runtime'
                    ? 'verified original observer runtime'
                    : 'verified original SSH client installation',
                ]
              : stage === 'platform-service'
                ? [
                    'installed and enabled Platform CE service v2',
                    'xcsh plugin install platform',
                    'xcsh plugin setup platform',
                  ]
                : stage === 'storage'
                  ? ['owned private deployment storage for the exact original project, region and engine']
                  : ['original campaign key preparation; preserve partial keys and diagnose without recreation'];
          return result(
            tool,
            {
              schemaVersion: 2,
              availability: 'unavailable',
              reason: 'gcp_capture_access_preparation_unavailable',
              stage,
              engine: 'terraform',
              required,
              cloudSubmission: false,
              mutationAttempted: false,
            },
            true,
          );
        }
        // Preserve typed provider failures with static guidance; raw diagnostics remain private.
        const gcloudErrorType = error instanceof GcloudExecError ? detectErrorType(error) : undefined;
        const gcloudReason =
          gcloudErrorType === 'auth_required'
            ? 'gcloud_authentication_required'
            : gcloudErrorType === 'session_expired'
              ? 'gcloud_session_expired'
              : gcloudErrorType === 'permission_denied'
                ? 'gcloud_permission_denied'
                : gcloudErrorType === 'not_found'
                  ? 'gcloud_resource_not_found'
                  : undefined;
        // Cloud errors and caller-controlled fields can contain private values.
        return result(
          tool,
          {
            availability: 'unavailable',
            reason: mutationAttempted
              ? tool === 'gcp_marketplace_agreement'
                ? 'consent_requires_reconciliation'
                : params.operation === 'deploy'
                  ? 'deployment_requires_reconciliation'
                  : 'teardown_requires_reconciliation'
              : error instanceof GcpTerraformSetupRequired
                ? 'terraform_setup_required'
                : error instanceof GcpMarketplaceUnavailable
                  ? error.reason
                  : (gcloudReason ?? 'validation_or_read_failed'),
            mutationAttempted,
            ...(error instanceof GcpTerraformSetupRequired
              ? {
                  engine: 'terraform',
                  required: TERRAFORM_PREREQUISITES,
                }
              : {}),
            ...(gcloudErrorType ? { errorType: gcloudErrorType } : {}),
            ...(!mutationAttempted && (gcloudErrorType === 'auth_required' || gcloudErrorType === 'session_expired')
              ? { required: ['xcsh plugin setup gcloud'] }
              : {}),
            ...(error instanceof GcpMarketplaceUnavailable ? gcpMarketplacePrerequisiteGuidance(error.reason) : {}),
          },
          true,
        );
      }
    },
  }));
}
