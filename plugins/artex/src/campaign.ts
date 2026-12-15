import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  type ContractSource,
  fetchCapturedContract,
  loadMappedContracts,
  type MappedContract,
} from './campaign-contracts';
import { API_INTEGER_PATH_PROBE_ID, PAYLOADS, type PayloadSpec } from './catalog/v3';
import type { ArtexClient, FetchLike, TrafficExchange } from './client';
import type { Environment } from './env';
import { apiSpecification, storeSwaggerObject } from './rules';
import { parseTarget, runVerification } from './run';
import { type ApiProbeEvidence, collectTelemetry, type TelemetryResult, telemetryWindow } from './telemetry';
import type { SuiteVerdict } from './verify';
import { hostOnly, resolveLoadBalancer, type XcClient, type XcObject } from './xc';

export const CAMPAIGN_TRAFFIC_PAUSE = 700;
export const CAMPAIGN_TRAFFIC_CEILING = 1_000;
export const CAMPAIGN_MAX_ROUNDS = 3;
export const CAMPAIGN_TASK_SECONDS = 1_800;
export const CAMPAIGN_SPEND_USD = 25;
export const CAMPAIGN_POLL_MS = 5_000;

export type CampaignMode = 'guided' | 'autonomous';
export type CampaignStatus = 'active' | 'paused' | 'stopped';
export interface ModelPrice {
  model: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  cacheReadUsdPerMillion: number;
  cacheWriteUsdPerMillion: number;
  source: string;
  verifiedAt: string;
}
export interface CampaignRound {
  number: number;
  taskId: string;
  startedAt: string;
  endedAt?: string;
  observedRequests: number;
  captureComplete: boolean;
  partial?: string;
  spendUsd?: number;
}
export interface CampaignProposal {
  id: string;
  kind: 'waf' | 'api';
  reason: string;
  beforeHash: string;
  before: XcObject;
  afterSpec: Record<string, unknown>;
  documents?: { name: string; prefix: string; source: string; document: MappedContract }[];
  definitionName?: string;
  firewallName?: string;
  firewallBefore?: XcObject;
  firewallAfterSpec?: Record<string, unknown>;
  baseline: Record<string, number>;
  beforeRunId: string;
  beforeVerdicts: SuiteVerdict[];
  createdAt: string;
}
/** Only run the constrained-path probe when the reviewed contract actually declares it. */
export function campaignPayloads(kind: 'waf' | 'api', documents?: CampaignProposal['documents']): PayloadSpec[] {
  const selected = PAYLOADS.filter((payload) => payload.suite === kind);
  if (kind !== 'api') return selected;
  const constrained = documents?.some((entry) =>
    entry.document.paths['/httpbin/bytes/{n}']?.get?.parameters?.some(
      (parameter) =>
        parameter.name === 'n' &&
        parameter.in === 'path' &&
        parameter.required === true &&
        record(parameter.schema).type === 'integer',
    ),
  );
  return constrained ? selected : selected.filter((payload) => payload.id !== API_INTEGER_PATH_PROBE_ID);
}

export interface CampaignReceipt {
  createdAt: string;
  proposalId: string;
  lbBefore: XcObject;
  lbAfter?: XcObject;
  objects: {
    kind: 'swagger' | 'api_definitions' | 'app_firewalls';
    name: string;
    before?: XcObject;
    after?: XcObject;
    path: string;
    version?: string;
  }[];
  state: 'pending' | 'applied' | 'restored' | 'drift' | 'restore_failed';
  detail?: string;
  afterRunId?: string;
  afterVerdicts?: SuiteVerdict[];
  enforcement: 'verified' | 'unverified';
  /** Independent safe GET and its request-specific XC OpenAPI violation. */
  enforcementEvidence?: ApiProbeEvidence;
}
export interface Campaign {
  version: 1;
  id: string;
  mode: CampaignMode;
  status: CampaignStatus;
  host: string;
  origin: string;
  namespace: string;
  lb: { name: string; uid?: string };
  startedAt: string;
  rounds: CampaignRound[];
  price?: ModelPrice;
  originalNoise?: string;
  proposal?: CampaignProposal;
  receipt?: CampaignReceipt;
  reason?: string;
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
function identity(object: XcObject): string | undefined {
  return typeof object.system_metadata?.uid === 'string' ? object.system_metadata.uid : undefined;
}
function sameObject(left: XcObject | undefined, right: XcObject | undefined): boolean {
  return isDeepStrictEqual(
    { metadata: left?.metadata, spec: left?.spec, uid: left && identity(left) },
    { metadata: right?.metadata, spec: right?.spec, uid: right && identity(right) },
  );
}

/** XC populates the bound tenant on an API definition reference during LB writes. */
function acceptedLbSpec(served: XcObject, proposed: Record<string, unknown>, tenant: unknown): boolean {
  if (!served.spec) return false;
  const actual = structuredClone(served.spec);
  const reference = record(record(actual.api_specification).api_definition);
  if ('tenant' in reference) {
    if (typeof tenant !== 'string' || reference.tenant !== tenant) return false;
    delete reference.tenant;
  }
  return isDeepStrictEqual(actual, proposed);
}

/** XC may populate only the elements of its generated API groups after creation. */
function sameCampaignDefinition(current: XcObject | undefined, written: XcObject | undefined): boolean {
  if (!current || !written || !identity(current) || identity(current) !== identity(written)) return false;
  if (!isDeepStrictEqual(current.metadata, written.metadata)) return false;
  const currentSpec = structuredClone(current.spec);
  const writtenSpec = structuredClone(written.spec);
  if (!currentSpec || !writtenSpec) return false;
  const currentGroups = currentSpec.api_groups;
  const writtenGroups = writtenSpec.api_groups;
  if (!Array.isArray(currentGroups) || !Array.isArray(writtenGroups)) return false;
  const names = (groups: unknown[]) =>
    groups
      .map((group) => {
        const value = record(group);
        return typeof value.name === 'string' &&
          Array.isArray(value.elements) &&
          Object.keys(value).every((key) => key === 'name' || key === 'elements')
          ? value.name
          : undefined;
      })
      .sort();
  const expectedNames = names(writtenGroups);
  if (expectedNames.some((name) => !name) || !isDeepStrictEqual(names(currentGroups), expectedNames)) return false;
  delete currentSpec.api_groups;
  delete writtenSpec.api_groups;
  return isDeepStrictEqual(currentSpec, writtenSpec);
}
function boundedId(id: string): string {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('invalid campaign id');
  return id;
}

export class CampaignStore {
  constructor(readonly root = join(homedir(), '.xcsh', 'state', 'artex', 'campaigns')) {}
  file(id: string): string {
    return join(this.root, `${boundedId(id)}.json`);
  }
  save(campaign: Campaign): void {
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    const path = this.file(campaign.id);
    const temp = join(this.root, `.${campaign.id}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      writeFileSync(temp, `${JSON.stringify(campaign, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      renameSync(temp, path);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  load(id: string): Campaign {
    const path = this.file(id);
    if (!existsSync(path)) throw new Error(`campaign ${id} was not found`);
    const value = JSON.parse(readFileSync(path, 'utf8')) as Campaign;
    if (value.version !== 1 || value.id !== id) throw new Error(`campaign ${id} has invalid state`);
    return value;
  }
  active(): Campaign[] {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root)
      .filter((name) => /^[a-f0-9]{16}\.json$/.test(name))
      .map((name) => this.load(name.slice(0, -5)))
      .filter((value) => value.status !== 'stopped');
  }
}

export interface CampaignObservation {
  campaign: Campaign;
  task: Record<string, unknown>;
  findings: unknown[];
  outcome?: Record<string, unknown>;
  coverage?: Record<string, unknown>;
  pendingApprovals: Record<string, unknown>[];
  spendUsd?: number;
  spendState: 'priced' | 'unpriced' | 'unavailable';
  traffic: { observed: number; total: number; captureComplete: boolean; overshoot: number; otherHosts: string[] };
  telemetry: TelemetryResult;
}

export interface CampaignOptions {
  now?: () => Date;
  fetchImpl?: FetchLike;
  store?: CampaignStore;
  telemetry?: typeof collectTelemetry;
  verify?: typeof runVerification;
}

/** Each method is one operator-visible transition; state is saved after every mutation. */
export class CampaignController {
  private readonly now: () => Date;
  private readonly fetchImpl: FetchLike;
  private readonly store: CampaignStore;
  private readonly telemetry: typeof collectTelemetry;
  private readonly verify: typeof runVerification;
  constructor(
    private readonly artex: ArtexClient,
    private readonly xc: XcClient,
    private readonly environment: Environment,
    options: CampaignOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.fetchImpl = options.fetchImpl ?? ((url) => fetchCapturedContract(this.artex, url));
    this.store = options.store ?? new CampaignStore();
    this.telemetry = options.telemetry ?? collectTelemetry;
    this.verify = options.verify ?? runVerification;
  }

  private async task(campaign: Campaign): Promise<CampaignRound> {
    const current = campaign.rounds.at(-1);
    if (!current) throw new Error('campaign has no round');
    return current;
  }

  private async requireBoundLb(campaign: Campaign): Promise<XcObject> {
    const resolved = await resolveLoadBalancer({ client: this.xc, namespace: campaign.namespace, host: campaign.host });
    if (resolved.name !== campaign.lb.name || resolved.uid !== campaign.lb.uid)
      throw new Error('load balancer identity drift; campaign stopped before a write');
    return resolved.object;
  }

  private async noise(): Promise<string> {
    const response = await this.artex.requestJson<Record<string, unknown>>('GET', '/api/settings/noise');
    return typeof response.profile === 'string' ? response.profile : 'unknown';
  }

  private async ensureQuiet(campaign: Campaign): Promise<void> {
    const profile = await this.noise();
    if (profile === 'quiet') return;
    if (!['off', 'balanced', 'aggressive'].includes(profile))
      throw new Error(`ARTEX noise profile ${profile} is unknown`);
    const other = this.store.active().filter((entry) => entry.id !== campaign.id);
    if (other.length) throw new Error('another campaign is active; cannot change ARTEX global noise profile');
    campaign.originalNoise = profile;
    this.store.save(campaign);
    await this.artex.requestJson('PUT', '/api/settings', { noise_profile: 'quiet' });
    if ((await this.noise()) !== 'quiet') throw new Error('ARTEX quiet profile did not take effect');
  }

  private async launch(campaign: Campaign, goal: string): Promise<CampaignRound> {
    if (campaign.rounds.length >= CAMPAIGN_MAX_ROUNDS) throw new Error('three-round campaign limit reached');
    const startedAt = this.now().toISOString();
    const task = await this.artex.createTask({
      description: `xcsh campaign ${campaign.id} round ${campaign.rounds.length + 1}: ${campaign.host}`,
      goal: `${goal}\nOnly test https://${campaign.host}. Do not delete data, leave persistent records, or extract data. Use benign lab POST/PUT only. Stop after 30 minutes or when told to pause.`,
      timeout_seconds: CAMPAIGN_TASK_SECONDS,
      target_gate: true,
      seed_first_intent: true,
      intercept_rules: [
        {
          enabled: true,
          action: 'allow',
          kind: 'exact_domain',
          pattern: campaign.host,
          note: `xcsh campaign ${campaign.id} exact target`,
        },
      ],
    });
    const taskId = String(task.id ?? '');
    if (!/^\d+$/.test(taskId))
      throw new Error('ARTEX returned no numeric task id; inspect and pause the task manually');
    const round: CampaignRound = {
      number: campaign.rounds.length + 1,
      taskId,
      startedAt,
      observedRequests: 0,
      captureComplete: true,
    };
    campaign.rounds.push(round);
    this.store.save(campaign);
    return round;
  }

  async start(input: {
    target: string;
    namespace?: string;
    mode?: CampaignMode;
    goal: string;
    price?: ModelPrice;
  }): Promise<Campaign> {
    const target = parseTarget(input.target);
    if (
      (input.target.trim() !== target.host && input.target.trim() !== target.origin) ||
      !/^https:\/\//.test(target.origin) ||
      target.origin !== `https://${target.host}` ||
      hostOnly(target.host) !== target.host
    )
      throw new Error('campaign target must be one HTTPS hostname without a port or path');
    const namespace = input.namespace ?? this.xc.namespace;
    if (!namespace) throw new Error('XC namespace is required');
    const mode = input.mode ?? 'guided';
    if (mode !== 'guided' && mode !== 'autonomous') throw new Error('mode must be guided or autonomous');
    if (mode === 'autonomous' || input.price) {
      const price = input.price;
      if (
        !price?.model ||
        !price.source ||
        !Number.isFinite(Date.parse(price.verifiedAt)) ||
        this.now().getTime() - Date.parse(price.verifiedAt) > 30 * 86_400_000 ||
        this.now().getTime() < Date.parse(price.verifiedAt) ||
        [
          price.inputUsdPerMillion,
          price.outputUsdPerMillion,
          price.cacheReadUsdPerMillion,
          price.cacheWriteUsdPerMillion,
        ].some((v) => !Number.isFinite(v) || v < 0)
      )
        throw new Error('campaign needs verified model pricing dated within 30 days');
    }
    const stats = await this.artex.stats();
    if (stats.traffic_enabled !== true) throw new Error('ARTEX traffic capture must be enabled before campaign start');
    const lb = await resolveLoadBalancer({ client: this.xc, namespace, host: target.host });
    if (this.store.active().length) throw new Error('another ARTEX campaign is active on this ARTEX service');
    const campaign: Campaign = {
      version: 1,
      id: randomBytes(8).toString('hex'),
      mode,
      status: 'active',
      host: target.host,
      origin: target.origin,
      namespace,
      lb: { name: lb.name, ...(lb.uid ? { uid: lb.uid } : {}) },
      startedAt: this.now().toISOString(),
      rounds: [],
      ...(input.price ? { price: input.price } : {}),
    };
    this.store.save(campaign);
    try {
      await this.ensureQuiet(campaign);
      await this.launch(campaign, input.goal);
    } catch (error) {
      campaign.status = 'paused';
      campaign.reason = `start incomplete: ${(error as Error).message}`;
      this.store.save(campaign);
      throw error;
    }
    return campaign;
  }

  private async traffic(campaign: Campaign, round: CampaignRound): Promise<CampaignObservation['traffic']> {
    const exchanges: TrafficExchange[] = [];
    let total = 0;
    let captureComplete = true;
    // ARTEX exposes exchange timestamps only to the second. Round the start
    // down so immediate requests in its first second are counted conservatively.
    const start = Math.floor(Date.parse(round.startedAt) / 1_000) * 1_000;
    for (let page = 0; page < 20; page += 1) {
      const batch = await this.artex.traffic('', 500, page);
      if (!batch.enabled) captureComplete = false;
      total = batch.total;
      exchanges.push(...batch.exchanges);
      // ARTEX sorts by timestamp descending by default. Once an entire page
      // ends before this round, older pages cannot contain round traffic.
      if (batch.exchanges.length && batch.exchanges.every((entry) => Date.parse(entry.ts) < start)) break;
      if (exchanges.length >= total) break;
      if (page === 19) captureComplete = false;
    }
    const otherHosts = new Set<string>();
    let observed = 0;
    for (const exchange of exchanges) {
      const stamp = Date.parse(exchange.ts);
      if (!Number.isFinite(stamp)) {
        captureComplete = false;
        continue;
      }
      if (stamp < start) continue;
      let host = exchange.host;
      try {
        host = new URL(exchange.url).hostname;
      } catch {
        captureComplete = false;
      }
      if (hostOnly(host) !== campaign.host) otherHosts.add(host);
      else observed += 1;
    }
    return {
      observed,
      total,
      captureComplete,
      overshoot: Math.max(0, observed - CAMPAIGN_TRAFFIC_CEILING),
      otherHosts: [...otherHosts],
    };
  }

  private async spending(
    campaign: Campaign,
    taskId: string,
  ): Promise<{ usd?: number; state: CampaignObservation['spendState'] }> {
    try {
      const usage = await this.artex.requestJson<{ models?: unknown[] }>(
        'GET',
        `/api/llm/records/by-model?task=${encodeURIComponent(taskId)}`,
      );
      if (!Array.isArray(usage.models)) return { state: 'unavailable' };
      if (usage.models.length === 0) return { usd: 0, state: 'priced' };
      let usd = 0;
      for (const raw of usage.models) {
        const model = record(raw);
        if (!campaign.price || model.model !== campaign.price.model) return { state: 'unpriced' };
        const price = campaign.price;
        usd +=
          (Number(model.input_tokens) * price.inputUsdPerMillion +
            Number(model.output_tokens) * price.outputUsdPerMillion +
            Number(model.cache_read_tokens) * price.cacheReadUsdPerMillion +
            Number(model.cache_write_tokens) * price.cacheWriteUsdPerMillion) /
          1_000_000;
      }
      return Number.isFinite(usd) ? { usd, state: 'priced' } : { state: 'unavailable' };
    } catch {
      return { state: 'unavailable' };
    }
  }

  async observe(id: string): Promise<CampaignObservation> {
    const campaign = this.store.load(id);
    const round = await this.task(campaign);
    const [task, findingsRaw, outcome, coverage, pendingRaw, traffic, spending] = await Promise.all([
      this.artex.task(round.taskId),
      this.artex.findings(round.taskId).catch(() => []),
      this.artex.outcome(round.taskId).catch(() => undefined),
      this.artex
        .requestJson<Record<string, unknown>>('GET', `/api/tasks/${round.taskId}/coverage`)
        .catch(() => undefined),
      this.artex
        .requestJson<{ items?: unknown[] }>('GET', `/api/intercept/task/${round.taskId}`)
        .catch(() => ({ items: [] })),
      this.traffic(campaign, round),
      this.spending(campaign, round.taskId),
    ]);
    round.observedRequests = traffic.observed;
    if (spending.usd !== undefined) round.spendUsd = spending.usd;
    round.captureComplete = traffic.captureComplete;
    const pendingApprovals = Array.isArray(pendingRaw.items)
      ? pendingRaw.items
          .filter((item) => record(item).status === 'pending' && /target/i.test(String(record(item).reason ?? '')))
          .map(record)
      : [];
    const telemetry = await this.telemetry({
      environment: {
        ...this.environment,
        XCSH_API_URL: this.xc.context.apiUrl,
        XCSH_API_TOKEN: this.xc.context.token,
        XCSH_NAMESPACE: campaign.namespace,
      },
      namespace: campaign.namespace,
      host: campaign.host,
      vhName: `ves-io-http-loadbalancer-${campaign.lb.name}`,
      window: telemetryWindow(new Date(round.startedAt), this.now()),
      events: true,
    });
    const reasons: string[] = [];
    if (!traffic.captureComplete) reasons.push('ARTEX traffic capture is incomplete');
    if (traffic.observed >= CAMPAIGN_TRAFFIC_PAUSE)
      reasons.push(`observed traffic reached ${traffic.observed}/${CAMPAIGN_TRAFFIC_CEILING}`);
    if (traffic.otherHosts.length) reasons.push(`traffic reached other hosts: ${traffic.otherHosts.join(', ')}`);
    if (this.now().getTime() - Date.parse(round.startedAt) >= CAMPAIGN_TASK_SECONDS * 1_000)
      reasons.push('30-minute task budget elapsed');
    if (spending.state !== 'priced')
      reasons.push(`model spend ${spending.state}; verified pricing is required to enforce the $25 stop`);
    const campaignSpend = campaign.rounds.reduce((total, entry) => total + (entry.spendUsd ?? 0), 0);
    if (campaignSpend >= CAMPAIGN_SPEND_USD) reasons.push(`estimated model spend reached $${campaignSpend.toFixed(2)}`);
    if (reasons.length && campaign.status === 'active') {
      const status = String(task.status ?? task.state ?? '').toLowerCase();
      if (!['completed', 'done', 'failed', 'paused', 'stopped', 'timeout', 'timed_out'].includes(status))
        await this.artex.requestJson('POST', `/api/tasks/${round.taskId}/control`, { action: 'pause' });
      campaign.status = 'paused';
      campaign.reason = reasons.join('; ');
      round.partial = campaign.reason;
    }
    this.store.save(campaign);
    return {
      campaign,
      task,
      findings: Array.isArray(findingsRaw) ? findingsRaw : [],
      ...(outcome ? { outcome } : {}),
      ...(coverage ? { coverage } : {}),
      pendingApprovals,
      ...(spending.usd === undefined ? {} : { spendUsd: spending.usd }),
      spendState: spending.state,
      traffic,
      telemetry,
    };
  }

  async watch(id: string, seconds = 60): Promise<CampaignObservation> {
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 60) throw new Error('watch seconds must be 0 to 60');
    let observed = await this.observe(id);
    const deadline = Date.now() + seconds * 1_000;
    while (observed.campaign.status === 'active' && Date.now() + CAMPAIGN_POLL_MS <= deadline) {
      const status = String(observed.task.status ?? observed.task.state ?? '').toLowerCase();
      if (['completed', 'done', 'failed', 'paused', 'stopped', 'timeout', 'timed_out'].includes(status)) break;
      await Bun.sleep(CAMPAIGN_POLL_MS);
      observed = await this.observe(id);
    }
    return observed;
  }

  async nextRound(id: string, goal: string, operatorCommand = false): Promise<Campaign> {
    const observed = await this.observe(id);
    const campaign = observed.campaign;
    if (campaign.status === 'stopped') throw new Error('campaign is stopped');
    if (campaign.mode === 'guided' && !operatorCommand)
      throw new Error('guided mode requires an operator command for a new round');
    if (campaign.rounds.length >= CAMPAIGN_MAX_ROUNDS) throw new Error('three-round campaign limit reached');
    if (campaign.status === 'paused' && campaign.reason && !/observed traffic reached/.test(campaign.reason))
      throw new Error(`campaign paused: ${campaign.reason}`);
    if (
      observed.traffic.overshoot ||
      campaign.rounds.reduce((total, entry) => total + (entry.spendUsd ?? 0), 0) >= CAMPAIGN_SPEND_USD
    )
      throw new Error('traffic or model spend ceiling was reached');
    const previous = await this.task(campaign);
    const status = String(observed.task.status ?? observed.task.state ?? '').toLowerCase();
    if (!['completed', 'done', 'failed', 'paused', 'stopped', 'timeout', 'timed_out'].includes(status))
      await this.artex.requestJson('POST', `/api/tasks/${previous.taskId}/control`, { action: 'pause' });
    previous.endedAt = this.now().toISOString();
    await this.requireBoundLb(campaign);
    campaign.status = 'active';
    campaign.reason = undefined;
    this.store.save(campaign);
    await this.launch(campaign, goal);
    return campaign;
  }

  private async safeBaseline(campaign: Campaign): Promise<Record<string, number>> {
    const baseline: Record<string, number> = {};
    for (const path of ['/health', '/httpbin/get', '/vampi/']) {
      const result = await this.artex.testHttp({ method: 'GET', url: `${campaign.origin}${path}`, timeout_ms: 10_000 });
      if (result.failed || result.status === undefined)
        throw new Error(`normal endpoint ${path} could not be measured`);
      baseline[path] = result.status;
    }
    return baseline;
  }

  private async maybeObject(
    resource: 'app_firewalls' | 'api_definitions',
    campaign: Campaign,
    name: string,
  ): Promise<XcObject | undefined> {
    try {
      return await this.xc.object(campaign.namespace, resource, name);
    } catch (error) {
      if ((error as { status?: number }).status === 404) return undefined;
      throw error;
    }
  }

  async propose(
    id: string,
    input: { kind: 'waf' | 'api'; reason: string; contracts?: ContractSource[] },
  ): Promise<CampaignProposal> {
    const observed = await this.observe(id);
    const campaign = observed.campaign;
    if (campaign.status !== 'active') throw new Error(`campaign is ${campaign.status}: ${campaign.reason ?? ''}`);
    if (observed.traffic.observed >= CAMPAIGN_TRAFFIC_PAUSE - 50)
      throw new Error('traffic is too close to the observed stop threshold for proposal checks');
    if (!input.reason?.trim()) throw new Error('a finding or coverage gap must be described before proposing a write');
    const before = await this.requireBoundLb(campaign);
    const spec = structuredClone(record(before.spec)) as Record<string, unknown>;
    const proposal: CampaignProposal = {
      id: randomBytes(8).toString('hex'),
      kind: input.kind,
      reason: input.reason.trim(),
      beforeHash: digest({ metadata: before.metadata, spec: before.spec, uid: identity(before) }),
      before,
      afterSpec: spec,
      baseline: {},
      beforeRunId: '',
      beforeVerdicts: [],
      createdAt: this.now().toISOString(),
    };
    if (input.kind === 'waf') {
      const ref = record(spec.app_firewall);
      if (typeof ref.name !== 'string' || !ref.name || (ref.namespace && ref.namespace !== campaign.namespace))
        throw new Error('WAF has no load-balancer-local firewall to tune; refusing a generic rewrite');
      const firewall = await this.maybeObject('app_firewalls', campaign, ref.name);
      if (!firewall) throw new Error(`referenced app firewall ${ref.name} is absent`);
      const firewallSpec = record(firewall.spec);
      if (firewallSpec.blocking && !firewallSpec.monitoring)
        throw new Error(
          'WAF is already in blocking mode; a finding needs a specific reviewed rule, not a blind rewrite',
        );
      if (!firewallSpec.monitoring) throw new Error('app firewall is not in a known monitoring state');
      const next = structuredClone(firewallSpec);
      delete next.monitoring;
      next.blocking = {};
      proposal.firewallName = ref.name;
      proposal.firewallBefore = firewall;
      proposal.firewallAfterSpec = next;
    } else if (input.kind === 'api') {
      if (spec.api_specification)
        throw new Error('API enforcement is already configured; review the existing contract before a replacement');
      const sources = input.contracts ?? [];
      const documents = await loadMappedContracts(campaign.host, sources, this.fetchImpl);
      proposal.documents = documents.map((document, index) => {
        const source = sources[index];
        if (!source) throw new Error('contract source and mapped document count differ');
        return { name: `artex-c${campaign.id}-${index + 1}`, prefix: source.prefix, source: source.url, document };
      });
      proposal.definitionName = `artex-c${campaign.id}-api`;
      if (await this.maybeObject('api_definitions', campaign, proposal.definitionName))
        throw new Error('campaign API definition name already exists');
      spec.api_specification = apiSpecification(proposal.definitionName, campaign.namespace);
      delete spec.disable_api_definition;
    } else throw new Error('only WAF/API campaign proposals are supported');
    proposal.baseline = await this.safeBaseline(campaign);
    const beforeRun = await this.verify({
      client: this.artex,
      environment: {
        ...this.environment,
        XCSH_API_URL: this.xc.context.apiUrl,
        XCSH_API_TOKEN: this.xc.context.token,
        XCSH_NAMESPACE: campaign.namespace,
      },
      target: campaign.origin,
      payloads: campaignPayloads(input.kind, proposal.documents),
      suites: [input.kind],
      namespace: campaign.namespace,
      vhName: `ves-io-http-loadbalancer-${campaign.lb.name}`,
      xcTelemetry: true,
    });
    proposal.beforeRunId = beforeRun.runId;
    proposal.beforeVerdicts = beforeRun.suiteVerdicts;
    const afterChecks = await this.observe(id);
    if (afterChecks.campaign.status !== 'active')
      throw new Error(`proposal checks paused the campaign: ${afterChecks.campaign.reason ?? ''}`);
    afterChecks.campaign.proposal = proposal;
    this.store.save(afterChecks.campaign);
    return proposal;
  }

  private async restore(campaign: Campaign, receipt: CampaignReceipt): Promise<void> {
    try {
      // Older receipts used a name URL that XC does not serve. Stop before
      // changing anything when a stored version cannot be identified safely.
      for (const changed of receipt.objects) {
        if (changed.kind !== 'swagger') continue;
        const expectedPath = changed.version
          ? `${this.xc.storedObjectPath(campaign.namespace, changed.name)}/${encodeURIComponent(changed.version)}`
          : undefined;
        if (!expectedPath || changed.path !== expectedPath)
          throw new Error(`stored contract ${changed.name} is missing a recorded versioned path`);
      }
      if (receipt.lbAfter) {
        const current = await this.requireBoundLb(campaign);
        if (!sameObject(current, receipt.lbAfter)) throw new Error('load balancer changed after campaign write');
        await this.xc.replace(campaign.namespace, 'http_loadbalancers', campaign.lb.name, {
          metadata: receipt.lbBefore.metadata,
          spec: receipt.lbBefore.spec,
        });
      }
      for (const changed of [...receipt.objects].reverse()) {
        if (changed.kind === 'swagger') {
          // Stored Swagger objects are campaign-unique. A GET must confirm that
          // the content still matches before deletion; unsupported reads stop.
          let current: Record<string, unknown> | undefined;
          try {
            current = await this.xc.get<Record<string, unknown>>(changed.path);
          } catch (error) {
            if ((error as { status?: number }).status === 404) continue;
            throw error;
          }
          const expected = campaign.proposal?.documents?.find((entry) => entry.name === changed.name);
          const content = record(current).string_value ?? record(record(current).spec).string_value;
          if (!expected || typeof content !== 'string' || digest(JSON.parse(content)) !== digest(expected.document))
            throw new Error(`stored contract ${changed.name} changed or could not be verified`);
          await this.xc.remove(changed.path);
          try {
            await this.xc.get(changed.path);
            throw new Error(`stored contract ${changed.name} remains after deletion`);
          } catch (error) {
            if ((error as { status?: number }).status !== 404) throw error;
          }
          continue;
        }
        const current = await this.maybeObject(changed.kind, campaign, changed.name);
        const matches =
          changed.kind === 'api_definitions'
            ? sameCampaignDefinition(current, changed.after)
            : sameObject(current, changed.after);
        if (!matches) throw new Error(`${changed.kind}/${changed.name} changed after campaign write`);
        if (changed.before)
          await this.xc.replace(campaign.namespace, changed.kind, changed.name, {
            metadata: changed.before.metadata,
            spec: changed.before.spec,
          });
        else await this.xc.delete(campaign.namespace, changed.kind, changed.name);
      }
      receipt.state = 'restored';
    } catch (error) {
      receipt.state = /changed|drift|verified/.test((error as Error).message) ? 'drift' : 'restore_failed';
      receipt.detail = (error as Error).message;
      throw error;
    } finally {
      this.store.save(campaign);
    }
  }

  async rollback(id: string): Promise<CampaignReceipt> {
    const campaign = this.store.load(id);
    const receipt = campaign.receipt;
    if (!receipt) throw new Error('campaign has no XC write receipt');
    if (receipt.state === 'restored') return receipt;
    await this.restore(campaign, receipt);
    campaign.status = 'paused';
    campaign.reason = 'campaign change restored by operator';
    this.store.save(campaign);
    return receipt;
  }

  async apply(id: string, proposalId: string, operatorCommand = false): Promise<CampaignReceipt> {
    const observed = await this.observe(id);
    const campaign = observed.campaign;
    const proposal = campaign.proposal;
    if (!proposal || proposal.id !== proposalId)
      throw new Error('proposal id does not match the reviewed campaign diff');
    if (campaign.status !== 'active') throw new Error(`campaign is ${campaign.status}: ${campaign.reason ?? ''}`);
    if (campaign.mode === 'guided' && !operatorCommand)
      throw new Error('guided mode requires an operator command for each XC write');
    if (observed.traffic.observed >= CAMPAIGN_TRAFFIC_PAUSE - 50)
      throw new Error('insufficient observed traffic headroom for retest');
    const current = await this.requireBoundLb(campaign);
    if (digest({ metadata: current.metadata, spec: current.spec, uid: identity(current) }) !== proposal.beforeHash)
      throw new Error('load balancer configuration drift since proposal; preview again');
    if (proposal.firewallName) {
      const firewall = await this.maybeObject('app_firewalls', campaign, proposal.firewallName);
      if (!sameObject(firewall, proposal.firewallBefore))
        throw new Error('app firewall drift since proposal; preview again');
    }
    if (proposal.definitionName && (await this.maybeObject('api_definitions', campaign, proposal.definitionName)))
      throw new Error('API definition appeared since proposal; preview again');

    const receipt: CampaignReceipt = {
      createdAt: this.now().toISOString(),
      proposalId,
      lbBefore: proposal.before,
      objects: [],
      state: 'pending',
      enforcement: 'unverified',
    };
    campaign.receipt = receipt;
    this.store.save(campaign);
    try {
      if (proposal.firewallName && proposal.firewallAfterSpec && proposal.firewallBefore) {
        const name = proposal.firewallName;
        await this.xc.replace(campaign.namespace, 'app_firewalls', name, {
          metadata: proposal.firewallBefore.metadata,
          spec: proposal.firewallAfterSpec,
        });
        receipt.objects.push({
          kind: 'app_firewalls',
          name,
          before: proposal.firewallBefore,
          after: await this.xc.object(campaign.namespace, 'app_firewalls', name),
          path: this.xc.configPath(campaign.namespace, 'app_firewalls', name),
        });
        this.store.save(campaign);
      }
      const urls: string[] = [];
      for (const document of proposal.documents ?? []) {
        const path = this.xc.storedObjectPath(campaign.namespace, document.name);
        const listed = await this.xc.get<Record<string, unknown>>(
          `${this.xc.storedObjectPath(campaign.namespace)}?name=${encodeURIComponent(document.name)}`,
        );
        if (Array.isArray(listed.items) && listed.items.some((item) => record(item).name === document.name))
          throw new Error(`stored contract ${document.name} appeared since proposal`);
        const stored = await storeSwaggerObject({
          xc: this.xc,
          namespace: campaign.namespace,
          name: document.name,
          document: JSON.stringify(document.document),
        });
        urls.push(stored.url);
        receipt.objects.push({
          kind: 'swagger',
          name: document.name,
          version: stored.version,
          path: `${path}/${encodeURIComponent(stored.version)}`,
        });
        this.store.save(campaign);
      }
      if (proposal.definitionName) {
        const name = proposal.definitionName;
        await this.xc.create(campaign.namespace, 'api_definitions', {
          metadata: {
            name,
            namespace: campaign.namespace,
            description: `ARTEX campaign ${campaign.id} validated contracts`,
          },
          spec: { swagger_specs: urls },
        });
        receipt.objects.push({
          kind: 'api_definitions',
          name,
          after: await this.xc.object(campaign.namespace, 'api_definitions', name),
          path: this.xc.configPath(campaign.namespace, 'api_definitions', name),
        });
        this.store.save(campaign);
      }
      if (!sameObject(current, { ...current, spec: proposal.afterSpec })) {
        await this.xc.replace(campaign.namespace, 'http_loadbalancers', campaign.lb.name, {
          metadata: current.metadata,
          spec: proposal.afterSpec,
        });
        receipt.lbAfter = await this.xc.object(campaign.namespace, 'http_loadbalancers', campaign.lb.name);
        if (!acceptedLbSpec(receipt.lbAfter, proposal.afterSpec, proposal.before.system_metadata?.tenant))
          throw new Error('XC did not store the proposed load balancer spec');
        this.store.save(campaign);
      }
      const normal = await this.safeBaseline(campaign);
      for (const [path, status] of Object.entries(proposal.baseline))
        if (normal[path] !== status)
          throw new Error(`normal endpoint ${path} regressed from ${status} to ${normal[path]}`);
      const after = await this.verify({
        client: this.artex,
        environment: {
          ...this.environment,
          XCSH_API_URL: this.xc.context.apiUrl,
          XCSH_API_TOKEN: this.xc.context.token,
          XCSH_NAMESPACE: campaign.namespace,
        },
        target: campaign.origin,
        payloads: campaignPayloads(proposal.kind, proposal.documents),
        suites: [proposal.kind],
        namespace: campaign.namespace,
        vhName: `ves-io-http-loadbalancer-${campaign.lb.name}`,
        xcTelemetry: true,
      });
      receipt.afterRunId = after.runId;
      receipt.afterVerdicts = after.suiteVerdicts;
      if (after.apiEnforcementEvidence) receipt.enforcementEvidence = after.apiEnforcementEvidence;
      const layerVerified =
        proposal.kind === 'api'
          ? Boolean(after.apiEnforcementEvidence)
          : after.suiteVerdicts.some(
              (verdict) =>
                verdict.suite === proposal.kind &&
                verdict.verdict === 'blocked' &&
                verdict.actingLayer === proposal.kind,
            );
      receipt.enforcement = layerVerified ? 'verified' : 'unverified';
      receipt.state = 'applied';
      this.store.save(campaign);
      await this.observe(id);
      return receipt;
    } catch (error) {
      const failure = (error as Error).message;
      try {
        await this.restore(campaign, receipt);
      } catch (restoreError) {
        campaign.status = 'paused';
        campaign.reason = `${failure}; restore blocked: ${(restoreError as Error).message}`;
        this.store.save(campaign);
        throw new Error(campaign.reason);
      }
      campaign.status = 'paused';
      campaign.reason = `${failure}; campaign changes restored`;
      this.store.save(campaign);
      throw new Error(campaign.reason);
    }
  }

  async stop(id: string): Promise<Campaign> {
    const campaign = this.store.load(id);
    if (campaign.status === 'stopped') return campaign;
    const round = campaign.rounds.at(-1);
    if (round) {
      const task = await this.artex.task(round.taskId);
      const status = String(task.status ?? task.state ?? '').toLowerCase();
      if (!['completed', 'done', 'failed', 'paused', 'stopped', 'timeout', 'timed_out'].includes(status))
        await this.artex.requestJson('POST', `/api/tasks/${round.taskId}/control`, { action: 'pause' });
      round.endedAt = this.now().toISOString();
    }
    campaign.status = 'stopped';
    campaign.reason = 'operator stopped campaign';
    this.store.save(campaign);
    if (campaign.originalNoise && (await this.noise()) === 'quiet' && this.store.active().length === 0)
      await this.artex.requestJson('PUT', '/api/settings', { noise_profile: campaign.originalNoise });
    return campaign;
  }
}
