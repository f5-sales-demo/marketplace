import { CampaignController, type CampaignObservation, CampaignStore, type ModelPrice } from './campaign';
import { resolveCampaignCredentials } from './campaign-auth';
import type { ContractSource } from './campaign-contracts';
import { ArtexClient } from './client';
import { resolveEnvironment } from './env';
import { presentTool } from './presentation';
import { XcClient, xcContext } from './xc';

interface TypeFactory {
  Object(properties: Record<string, unknown>): unknown;
  String(options?: Record<string, unknown>): unknown;
  Number(options?: Record<string, unknown>): unknown;
  Array(items: unknown, options?: Record<string, unknown>): unknown;
  Union(items: unknown[], options?: Record<string, unknown>): unknown;
  Literal(value: string): unknown;
  Optional(schema: unknown): unknown;
  Boolean(options?: Record<string, unknown>): unknown;
}
interface SettingsLike {
  get?(key: string): unknown;
}
interface ExtensionApi {
  presentation: import('@f5-sales-demo/xcsh/presentation').PresentationAPI;
  settings?: SettingsLike;
  typebox: { Type: TypeFactory };
  registerTool(tool: unknown): void;
}

async function controller(pi: ExtensionApi, settings?: SettingsLike): Promise<CampaignController> {
  const environment = resolveEnvironment(pi, settings);
  return new CampaignController(
    new ArtexClient(await resolveCampaignCredentials(environment)),
    new XcClient(xcContext({ settings: pi.settings, environment }, settings)),
    environment,
  );
}

function answer(tool: string, message: string, details: unknown) {
  return { content: [{ type: 'text' as const, text: message }], details: { tool, ok: true, ...(details as object) } };
}
function failure(tool: string, error: unknown) {
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'ToolAbortError')) throw error;
  const message = error instanceof Error ? error.message : 'unknown failure';
  return {
    content: [{ type: 'text' as const, text: `${tool} failed: ${message}` }],
    isError: true,
    details: { tool, ok: false },
  };
}
function summary(observation: CampaignObservation): string {
  const { campaign, task, findings, traffic, telemetry, pendingApprovals } = observation;
  const round = campaign.rounds.at(-1);
  if (!round) throw new Error('campaign has no ARTEX task');
  const totalSpend = campaign.rounds.reduce((total, item) => total + (item.spendUsd ?? 0), 0);
  const lines = [
    `ARTEX campaign ${campaign.id} · ${campaign.mode} · ${campaign.status}`,
    `Round ${round.number}/3 · task ${round.taskId} (${String(task.status ?? task.state ?? 'unknown')}) · ${campaign.host} → ${campaign.namespace}/${campaign.lb.name}${campaign.lb.uid ? ` (${campaign.lb.uid})` : ''}`,
    `Traffic from round start: ${traffic.observed} observed / 1,000 ceiling; pause at 700. Capture ${traffic.captureComplete ? 'complete for the observed window' : 'incomplete'}${traffic.overshoot ? `; overshoot ${traffic.overshoot}` : ''}.`,
    `Findings: ${findings.length} autonomous (not repeatable verification). Pending target approvals: ${pendingApprovals.length}.`,
    `Model spend: ${observation.spendState}, estimated $${totalSpend.toFixed(2)} across the campaign / $25.`,
    `XC logs: ${telemetry.available ? `${telemetry.sampled} access records, ${telemetry.events?.scanned ?? 0} security events${telemetry.incomplete ? ', truncated' : ''}` : (telemetry.reason ?? 'unavailable')}.`,
  ];
  if (campaign.reason) lines.push(`Stopped or paused: ${campaign.reason}. Coverage is partial.`);
  for (const approval of pendingApprovals)
    lines.push(
      `Target approval #${String(approval.id ?? '?')}: ${String(approval.reason ?? 'pending').slice(0, 160)}.`,
    );
  if (observation.coverage) {
    const ledger = observation.coverage.coverage_ledger as Record<string, unknown> | undefined;
    const completeness = ledger?.completeness as Record<string, unknown> | undefined;
    lines.push(`Endpoint coverage: ${JSON.stringify(observation.coverage.by_type ?? [])}.`);
    if (Array.isArray(ledger?.gaps)) lines.push(`Coverage gaps: ${JSON.stringify(ledger.gaps)}.`);
    if (Array.isArray(ledger?.unexamined)) lines.push(`Unexamined classes: ${JSON.stringify(ledger.unexamined)}.`);
    if (completeness)
      lines.push(`Coverage state: ${String(completeness.state ?? 'unknown')}; ${String(completeness.caveat ?? '')}`);
  }
  return lines.join('\n');
}

export function registerCampaignTools(pi: ExtensionApi): void {
  const Type = pi.typebox.Type;
  const wrap = <T extends { name: string; label?: string }>(tool: T) => presentTool(tool, pi.presentation);
  const price = Type.Object({
    model: Type.String(),
    inputUsdPerMillion: Type.Number(),
    outputUsdPerMillion: Type.Number(),
    cacheReadUsdPerMillion: Type.Number(),
    cacheWriteUsdPerMillion: Type.Number(),
    source: Type.String(),
    verifiedAt: Type.String(),
  });
  pi.registerTool(
    wrap({
      name: 'artex_campaign_start',
      label: 'Start ARTEX Campaign',
      description:
        'Start a bounded ARTEX campaign on one authorized HTTPS host and its exact XC load balancer. Guided mode is default.',
      parameters: Type.Object({
        target: Type.String(),
        goal: Type.String(),
        namespace: Type.Optional(Type.String()),
        mode: Type.Optional(Type.Union([Type.Literal('guided'), Type.Literal('autonomous')])),
        price: Type.Optional(price),
      }),
      async execute(
        _id: string,
        params: {
          target: string;
          goal: string;
          namespace?: string;
          mode?: 'guided' | 'autonomous';
          price?: ModelPrice;
        },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const campaign = await (await controller(pi, ctx?.settings)).start(params);
          return answer(
            'artex_campaign_start',
            `Campaign ${campaign.id} started in ${campaign.mode} mode for ${campaign.host}, XC ${campaign.namespace}/${campaign.lb.name}. ARTEX task ${campaign.rounds[0]?.taskId}. Use artex_campaign_observe for five-second polling.`,
            { campaign },
          );
        } catch (error) {
          return failure('artex_campaign_start', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_observe',
      label: 'Observe ARTEX Campaign',
      description:
        'Read ARTEX task, findings, traffic, coverage, approvals and paginated XC logs. With wait_seconds, poll every five seconds for up to one minute.',
      parameters: Type.Object({ campaign_id: Type.String(), wait_seconds: Type.Optional(Type.Number()) }),
      async execute(
        _id: string,
        params: { campaign_id: string; wait_seconds?: number },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const observed = await (await controller(pi, ctx?.settings)).watch(
            params.campaign_id,
            params.wait_seconds ?? 0,
          );
          return answer('artex_campaign_observe', summary(observed), { observation: observed });
        } catch (error) {
          return failure('artex_campaign_observe', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_propose',
      label: 'Preview XC Campaign Change',
      description:
        'Build an exact WAF/API change preview. API requires authoritative contracts hosted on the campaign target; no generated schema.',
      parameters: Type.Object({
        campaign_id: Type.String(),
        kind: Type.Union([Type.Literal('waf'), Type.Literal('api')]),
        reason: Type.String(),
        contracts: Type.Optional(Type.Array(Type.Object({ url: Type.String(), prefix: Type.String() }))),
      }),
      async execute(
        _id: string,
        params: { campaign_id: string; kind: 'waf' | 'api'; reason: string; contracts?: ContractSource[] },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const proposal = await (await controller(pi, ctx?.settings)).propose(params.campaign_id, params);
          const store = new CampaignStore();
          const diff = {
            lb: { before: proposal.before.spec, after: proposal.afterSpec },
            ...(proposal.firewallBefore
              ? { firewall: { before: proposal.firewallBefore.spec, after: proposal.firewallAfterSpec } }
              : {}),
            documents:
              proposal.documents?.map((entry) => ({
                name: entry.name,
                source: entry.source,
                prefix: entry.prefix,
                paths: Object.keys(entry.document.paths),
                content: entry.document,
              })) ?? [],
          };
          return answer(
            'artex_campaign_propose',
            `Proposal ${proposal.id} (${proposal.kind}): ${proposal.reason}\nBefore run ${proposal.beforeRunId}: ${JSON.stringify(proposal.beforeVerdicts)}\nExact candidate diff and mapped contracts: ${JSON.stringify(diff)}\nPrivate resumable state: ${store.file(params.campaign_id)}. Review this preview before applying.`,
            { proposal },
          );
        } catch (error) {
          return failure('artex_campaign_propose', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_apply',
      label: 'Apply XC Campaign Change',
      description:
        'Apply a reviewed proposal only if XC identity/config still match. Guided mode requires an explicit operator command. Checks normal endpoints and restores on regression.',
      parameters: Type.Object({
        campaign_id: Type.String(),
        proposal_id: Type.String(),
        operator_command: Type.Optional(Type.Boolean()),
      }),
      async execute(
        _id: string,
        params: { campaign_id: string; proposal_id: string; operator_command?: boolean },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const receipt = await (await controller(pi, ctx?.settings)).apply(
            params.campaign_id,
            params.proposal_id,
            params.operator_command === true,
          );
          return answer(
            'artex_campaign_apply',
            `Proposal ${receipt.proposalId}: ${receipt.state}; XC layer enforcement ${receipt.enforcement}. ${receipt.enforcementEvidence ? `Safe GET ${receipt.enforcementEvidence.path} returned 403; XC request ${receipt.enforcementEvidence.xcRequestId} recorded ${receipt.enforcementEvidence.responseDetail}/${receipt.enforcementEvidence.requestStatus}.` : 'No request-specific OpenAPI block was confirmed.'} Retest run ${receipt.afterRunId ?? 'unavailable'}: ${JSON.stringify(receipt.afterVerdicts ?? [])}. Prior state and written objects are in the private campaign receipt.`,
            { receipt },
          );
        } catch (error) {
          return failure('artex_campaign_apply', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_next_round',
      label: 'Next ARTEX Campaign Round',
      description:
        'Start another ARTEX task on the bound host. Guided mode requires an explicit operator command. At most three rounds.',
      parameters: Type.Object({
        campaign_id: Type.String(),
        goal: Type.String(),
        operator_command: Type.Optional(Type.Boolean()),
      }),
      async execute(
        _id: string,
        params: { campaign_id: string; goal: string; operator_command?: boolean },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const campaign = await (await controller(pi, ctx?.settings)).nextRound(
            params.campaign_id,
            params.goal,
            params.operator_command === true,
          );
          return answer(
            'artex_campaign_next_round',
            `Campaign ${campaign.id} round ${campaign.rounds.length}/3 started as task ${campaign.rounds.at(-1)?.taskId}.`,
            { campaign },
          );
        } catch (error) {
          return failure('artex_campaign_next_round', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_stop',
      label: 'Stop ARTEX Campaign',
      description:
        'Pause the current ARTEX task and close the campaign; restore the prior ARTEX noise profile when safe.',
      parameters: Type.Object({ campaign_id: Type.String() }),
      async execute(
        _id: string,
        params: { campaign_id: string },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const campaign = await (await controller(pi, ctx?.settings)).stop(params.campaign_id);
          return answer(
            'artex_campaign_stop',
            `Campaign ${campaign.id} stopped. ${campaign.rounds.length} round(s) recorded.`,
            { campaign },
          );
        } catch (error) {
          return failure('artex_campaign_stop', error);
        }
      },
    }),
  );
  pi.registerTool(
    wrap({
      name: 'artex_campaign_rollback',
      label: 'Restore XC Campaign Change',
      description: 'Restore a campaign write from its private receipt only while XC objects still match that write.',
      parameters: Type.Object({ campaign_id: Type.String() }),
      async execute(
        _id: string,
        params: { campaign_id: string },
        _signal: unknown,
        _update: unknown,
        ctx: { settings?: SettingsLike },
      ) {
        try {
          const receipt = await (await controller(pi, ctx?.settings)).rollback(params.campaign_id);
          return answer('artex_campaign_rollback', `Proposal ${receipt.proposalId}: ${receipt.state}.`, { receipt });
        } catch (error) {
          return failure('artex_campaign_rollback', error);
        }
      },
    }),
  );
}
