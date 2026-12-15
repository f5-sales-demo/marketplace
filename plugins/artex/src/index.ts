import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { createInstalledClient } from './campaign-auth';
import { registerCampaignTools } from './campaign-tools';
import { ALL_SUITES, PAYLOADS, SUITE_KEYS, type SuiteKey, selectedSuites } from './catalog/v3';
import { ArtexClient, ArtexError, resolveCredentials } from './client';
import { type Environment, resolveEnvironment } from './env';
import { presentTool as enrichTool } from './presentation';
import { type RemediateResult, remediate, suitesFromFindings } from './remediate';
import { renderReport, suiteTable } from './report';
import { readRunResults } from './results';
import { runVerification } from './run';
import { RunStore } from './runs';
import { artexHome, consumePendingModelKey, type ModelKeyStore, resolvePassword } from './setup/credentials';
import { type CommandRunner, detectHost, type HostDetection } from './setup/engine';
import {
  ABLITERATION_BASE_URL,
  ABLITERATION_DEFAULT_MODEL,
  buildConfigurationPlan,
  buildSetupPlan,
  composeCommand,
  defaultSetupPlan,
} from './setup/plan';
import {
  type ProviderConfig,
  probeReadiness,
  type ReadinessReport,
  renderStages,
  resolveEndpoints,
} from './setup/readiness';
import { archiveKind, SetupError } from './setup/source';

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

interface ToolContext {
  cwd?: string;
  settings?: SettingsLike;
}

interface AuthStorageLike {
  getApiKey(provider: string): Promise<string | undefined>;
  set(provider: string, credential: { type: 'api_key'; key: string }): Promise<void>;
  close?(): void;
}

interface ExtensionApi {
  presentation: PresentationAPI;
  settings?: SettingsLike;
  /** The runtime module namespace: the supported path to native credential resolution. */
  pi?: { discoverAuthStorage?: () => Promise<AuthStorageLike> };
  typebox: { Type: TypeFactory };
  setLabel(label: string): void;
  registerTool(tool: unknown): void;
  integrations: { register(definition: unknown): unknown };
}

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
  details?: unknown;
};

function errorResult(tool: string, error: unknown): ToolResult {
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'ToolAbortError')) throw error;
  const message = error instanceof Error ? error.message : 'the operation could not be completed';
  return {
    content: [{ type: 'text', text: `${tool} failed: ${message}` }],
    isError: true,
    details: { tool, ok: false, errorCategory: error instanceof ArtexError ? 'artex' : 'io' },
  };
}

function text(value: string, details: unknown): ToolResult {
  return { content: [{ type: 'text', text: value }], details };
}

function numberField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value ? value : undefined;
}

/** Suite rows for a before/after table. */
function comparisonTable(
  before: readonly { suite: string; verdict: string }[],
  after: readonly { suite: string; verdict: string }[],
): string[] {
  const lines = ['| Suite | Before | After |', '| --- | --- | --- |'];
  for (const recorded of before) {
    const observed = after.find((entry) => entry.suite === recorded.suite);
    lines.push(`| ${recorded.suite} | ${recorded.verdict} | ${observed?.verdict ?? 'not re-verified'} |`);
  }
  return lines;
}

function renderRemediation(result: RemediateResult): string {
  const lines = [
    `# ARTEX remediation — ${result.host}`,
    '',
    `Run \`${result.runId}\` → after \`${result.afterRunId}\` · namespace \`${result.namespace}\` · load balancer \`${result.loadBalancer.name}\`${
      result.loadBalancer.uid ? ` (${result.loadBalancer.uid})` : ''
    } · evidence ${result.evidence}`,
    '',
    ...comparisonTable(result.before, result.after),
    '',
    '## Applied templates',
    '',
    '| Suite | Template | Result | Note |',
    '| --- | --- | --- | --- |',
  ];
  for (const entry of result.applied) {
    lines.push(`| ${entry.suite} | ${entry.group} | ${entry.status} | ${entry.note ?? ''} |`);
  }
  if (result.convergence.length) {
    lines.push(
      '',
      '## Convergence',
      '',
      '| Suite | Probe | Converged | Attempts | Waited | Observed |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const entry of result.convergence) {
      lines.push(
        `| ${entry.suite} | ${entry.probed ? 'suite payload' : 're-verification'} | ${
          entry.converged ? 'yes' : 'no'
        } | ${entry.attempts} | ${Math.round(entry.waitedMs / 1000)} s | ${entry.observed ?? '—'} |`,
      );
    }
    if (result.attribution)
      lines.push(
        '',
        result.attribution.layer
          ? `Telemetry named ${result.attribution.layer} after ${Math.round(result.attribution.waitedMs / 1000)} s.`
          : `No layer was named within ${Math.round(result.attribution.waitedMs / 1000)} s; the after-verdicts say so.`,
      );
  }
  if (result.objects.length) {
    lines.push('', '## Objects written');
    for (const object of result.objects) {
      lines.push(
        `- \`${object.resource}/${object.name}\` (${object.existedBefore ? 'replaced' : 'created'})${object.uid ? ` uid ${object.uid}` : ''}`,
      );
    }
  }
  if (result.receiptPath)
    lines.push('', `Receipt: ${result.receiptPath}`, 'It records the prior spec of every object written.');
  else lines.push('', 'Plan only: nothing was written; re-run with apply=true to write it.');
  lines.push('', ...suiteTable(result.after));
  return lines.join('\n');
}

const SETUP_SCRIPT = `${import.meta.dir}/../scripts/artex-setup.sh`;
const DETECTION_TTL_MS = 60_000;
const READINESS_TTL_MS = 120_000;

let detectionCache: { at: number; value: HostDetection } | undefined;

/** Run a host command with a timeout; a spawn failure is a non-zero result, never a throw. */
const runCommand: CommandRunner = async (argv, timeoutMs = 15_000) => {
  try {
    const child = Bun.spawn([...argv], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, stdout, stderr };
  } catch (error) {
    return { code: -1, stdout: '', stderr: error instanceof Error ? error.message : 'spawn failed' };
  }
};

async function hostDetection(): Promise<HostDetection> {
  if (detectionCache && Date.now() - detectionCache.at < DETECTION_TTL_MS) return detectionCache.value;
  const value = await detectHost(runCommand);
  detectionCache = { at: Date.now(), value };
  return value;
}

function providerSettings(environment: Environment): ProviderConfig {
  return {
    provider: environment.ARTEX_LLM_PROVIDER?.trim() || 'openai',
    model: environment.ARTEX_LLM_MODEL?.trim() || ABLITERATION_DEFAULT_MODEL,
    baseUrl: environment.ARTEX_LLM_BASE_URL?.trim() || ABLITERATION_BASE_URL,
  };
}

/** The native abliteration credential: the process environment first, then xcsh's store. */
async function abliterationKey(pi: ExtensionApi, environment: Environment): Promise<string> {
  const fromEnvironment = environment.ABLITERATION_API_KEY?.trim() || environment.ABLIT_KEY?.trim();
  if (fromEnvironment) return fromEnvironment;
  const discover = pi.pi?.discoverAuthStorage;
  if (typeof discover === 'function') {
    try {
      const storage = await discover();
      try {
        const key = await storage.getApiKey('abliteration');
        if (typeof key === 'string' && key) return key;
      } finally {
        storage.close?.();
      }
    } catch {
      // Fall through to the actionable message below.
    }
  }
  throw new SetupError(
    'No Abliteration credential was resolved from the xcsh credential store. Select the native abliteration provider in xcsh, then run /plugin setup artex again.',
  );
}

async function setupClient(environment: Environment, home: string, password?: string): Promise<ArtexClient> {
  const resolved = await resolveEndpoints(home, environment);
  return new ArtexClient(
    {
      url: resolved.url,
      ...(environment.ARTEX_TOKEN ? { token: environment.ARTEX_TOKEN } : {}),
      ...(password ? { password } : {}),
    },
    { timeoutMs: 20_000 },
  );
}

/**
 * Values the plan needs reach the steps through the process environment because the
 * runtime resolves step variables from it. Only values this plugin introduced are
 * removed before the next discovery, so a user's exported value still wins.
 */
const published = new Set<string>();

function publish(name: string, value: string) {
  if (process.env[name] === undefined) published.add(name);
  process.env[name] = value;
}

function unpublish() {
  for (const name of published) delete process.env[name];
  published.clear();
}

/** A setup surface that cannot reach ARTEX says so in terms the next action can use. */
async function reachable<T>(client: ArtexClient, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ArtexError) throw error;
    throw new SetupError(
      `ARTEX at ${client.baseUrl} could not be reached (${error instanceof Error ? error.message : String(error)}). Start it, then run /plugin setup artex again.`,
    );
  }
}

/**
 * A fresh readiness report every call: the runtime caches a ready result for
 * `successTtlMs`, and a stale cached probe would hide the result of a setup that
 * just finished.
 */
async function readiness(environment: Environment, home: string): Promise<ReadinessReport> {
  return probeReadiness({
    environment,
    home,
    createClient: (credentials) => new ArtexClient(credentials, { timeoutMs: 10_000 }),
    detect: hostDetection,
  });
}

const factory = async (pi: ExtensionApi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('ARTEX');
  registerCampaignTools(pi);

  pi.integrations.register({
    id: 'artex',
    name: 'ARTEX',
    plugin: 'artex',
    kind: 'local',
    dependencies: [],
    // A ready report is proven by a model request and a proxy CONNECT; cache it briefly.
    successTtlMs: READINESS_TTL_MS,
    setup: defaultSetupPlan(SETUP_SCRIPT),
    async prepareSetup() {
      unpublish();
      const environment = resolveEnvironment(pi);
      const home = artexHome(environment);
      const sourcePath = environment.ARTEX_SOURCE;
      const source = sourcePath
        ? { kind: archiveKind(sourcePath) ?? ('directory' as const), path: sourcePath }
        : undefined;
      const detection = await hostDetection();
      const provider = providerSettings(environment);
      const promptForKey = Boolean(process.stdin.isTTY && !sourcePath);
      const key = await abliterationKey(pi, environment).catch((error: unknown) => {
        if (!promptForKey) throw error;
        return undefined;
      });
      const sourceSha256 = environment.ARTEX_SOURCE_SHA256;
      // The plan carries environment names only; values reach the steps from here.
      publish('ARTEX_HOME', home);
      if (sourcePath) publish('ARTEX_SOURCE', sourcePath);
      publish('ARTEX_ENGINE', detection.engine ?? 'podman');
      publish('ARTEX_COMPOSE', composeCommand(detection));
      publish('ARTEX_LLM_PROVIDER', provider.provider);
      publish('ARTEX_LLM_MODEL', provider.model);
      publish('ARTEX_LLM_BASE_URL', provider.baseUrl);
      if (key) publish('ARTEX_LLM_API_KEY', key);
      if (promptForKey) publish('ARTEX_KEY_PROMPT', '1');
      if (sourceSha256) publish('ARTEX_SOURCE_SHA256', sourceSha256);
      return buildSetupPlan({
        scriptPath: SETUP_SCRIPT,
        source,
        detection,
        home,
        provider,
        ...(sourceSha256 ? { sourceSha256 } : {}),
      });
    },
    async prepareConfiguration() {
      const environment = resolveEnvironment(pi);
      const home = artexHome(environment);
      const stored = await resolvePassword(home, environment);
      const client = await setupClient(environment, home, stored.password);
      await reachable(client, () => client.login());
      const record = await reachable(client, () => client.llm());
      const current: ProviderConfig = {
        provider: stringField(record, 'provider') ?? 'openai',
        model: stringField(record, 'model') ?? ABLITERATION_DEFAULT_MODEL,
        baseUrl: stringField(record, 'base_url') ?? ABLITERATION_BASE_URL,
      };
      return buildConfigurationPlan({
        current,
        apply: async (next) => {
          const key = await abliterationKey(pi, environment);
          const llmClient = await setupClient(environment, home, stored.password);
          await llmClient.setLlm({
            provider: next.provider,
            model: next.model,
            base_url: next.baseUrl,
            api_key: key,
          });
        },
        verify: async (next) => {
          const testClient = await setupClient(environment, home, stored.password);
          const result = await testClient.llmTest({
            provider: next.provider,
            model: next.model,
            base_url: next.baseUrl,
          });
          if (result.ok !== true) {
            const detail = stringField(result, 'error') ?? stringField(result, 'reply');
            throw new Error(`The harmless model request failed${detail ? `: ${detail}` : ''}`);
          }
        },
      });
    },
    async probe() {
      const environment = resolveEnvironment(pi);
      const home = artexHome(environment);
      await consumePendingModelKey(home, async (): Promise<ModelKeyStore> => {
        const discover = pi.pi?.discoverAuthStorage;
        if (typeof discover !== 'function') throw new SetupError('xcsh credential storage is unavailable.');
        return await discover();
      });
      const report = await readiness(environment, home);
      return {
        state: report.state,
        ...(report.reason ? { reason: report.reason } : {}),
        ...(report.value ? { value: report.value } : {}),
      };
    },
  });

  const Type = pi.typebox.Type;

  pi.registerTool(
    presentTool({
      name: 'artex_status',
      label: 'ARTEX Status',
      description:
        'Report ARTEX readiness in five stages: dependency, service, authentication, provider and recording proxy. Ready requires a harmless model request and a proxy CONNECT.',
      parameters: Type.Object({}),
      async execute(_id: string, _params: Record<string, never>, _signal: unknown, _update: unknown, ctx: ToolContext) {
        const environment = resolveEnvironment(pi, ctx?.settings);
        const home = artexHome(environment);
        try {
          const report = await readiness(environment, home);
          const lines = [`ARTEX at ${report.value?.url ?? 'unknown'}`, '', ...renderStages(report)];
          if (report.state === 'ready') {
            lines.push(
              '',
              `Version: ${report.value?.version ?? 'not reported'}`,
              `Provider: ${report.value?.provider?.provider} / ${report.value?.provider?.model} at ${report.value?.provider?.baseUrl} (${report.value?.modelLatencyMs} ms)`,
              `Recording proxy: ${report.value?.proxy}`,
              `Credential: ${report.value?.authentication}`,
            );
            try {
              const stored = await resolvePassword(home, environment);
              const stats = await new ArtexClient(
                {
                  ...resolveCredentials(environment),
                  ...(stored.password ? { password: stored.password } : {}),
                },
                { timeoutMs: 10_000 },
              ).stats();
              lines.push(
                `Engine: LLM ${stats.llm_configured === true ? 'configured' : 'not configured'}${
                  stringField(stats, 'engine_mode') ? `, mode ${stringField(stats, 'engine_mode')}` : ''
                }.`,
                `Traffic capture: ${stats.traffic_enabled === true ? 'on' : 'off'}${
                  numberField(stats, 'traffic') === undefined
                    ? ''
                    : `, ${numberField(stats, 'traffic')} recorded exchanges`
                }.`,
              );
            } catch (error) {
              lines.push(`Engine state unavailable: ${(error as Error).message}`);
            }
          }
          return text(lines.join('\n'), {
            tool: 'artex_status',
            ok: true,
            home,
            ...report,
          });
        } catch (error) {
          return errorResult('artex_status', error);
        }
      },
    }),
  );

  pi.registerTool(
    presentTool({
      name: 'artex_verify',
      label: 'Verify XC Protection',
      description:
        'Send a fixed, versioned attack catalog through ARTEX to the target, classify each response against a baseline, attribute blocks to the XC layer that acted, and report a per-suite verdict under a run id. Deterministic: no model chooses the requests.',
      parameters: Type.Object({
        target: Type.String({
          description: 'Protected host or URL, for example https://ai-waf-after.f5-sales-demo.com',
        }),
        suite: Type.Optional(
          Type.Union([...SUITE_KEYS.map((key) => Type.Literal(key)), Type.Literal(ALL_SUITES)], {
            description: 'Protection layer to verify; defaults to all',
            default: ALL_SUITES,
          }),
        ),
        namespace: Type.Optional(
          Type.String({ description: 'XC namespace for telemetry; defaults to XCSH_NAMESPACE' }),
        ),
        vh_name: Type.Optional(
          Type.String({ description: 'Virtual-host object name for the log filter, when it is known' }),
        ),
        xc_telemetry: Type.Optional(
          Type.Boolean({ description: 'Query XC access logs over the run window', default: true }),
        ),
      }),
      async execute(
        _id: string,
        params: { target: string; suite?: string; namespace?: string; vh_name?: string; xc_telemetry?: boolean },
        _signal: unknown,
        _update: unknown,
        ctx: ToolContext,
      ) {
        try {
          const suites = selectedSuites(params.suite ?? ALL_SUITES);
          const payloads = PAYLOADS.filter((payload) => suites.includes(payload.suite));
          const environment = resolveEnvironment(pi, ctx?.settings);
          const client = await createInstalledClient(environment);
          const result = await runVerification({
            client,
            environment,
            target: params.target,
            payloads,
            suites,
            ...(params.namespace ? { namespace: params.namespace } : {}),
            ...(params.vh_name ? { vhName: params.vh_name } : {}),
            xcTelemetry: params.xc_telemetry !== false,
          });
          new RunStore().save({
            ...result,
            savedAt: new Date().toISOString(),
            suiteVerdicts: result.suiteVerdicts,
            ...(result.namespace ? { namespace: result.namespace } : {}),
            ...(result.vhName ? { vhName: result.vhName } : {}),
          });
          return text(renderReport(result), { tool: 'artex_verify', ok: true, ...result });
        } catch (error) {
          return errorResult('artex_verify', error);
        }
      },
    }),
  );

  pi.registerTool(
    presentTool({
      name: 'artex_verify_results',
      label: 'ARTEX Run Results',
      description:
        'Re-read a stored verification run by run id and re-query XC telemetry over its recorded window. Never re-sends traffic.',
      parameters: Type.Object({
        run_id: Type.String({ description: 'Run id printed by artex_verify' }),
        namespace: Type.Optional(Type.String({ description: 'Override the namespace recorded with the run' })),
      }),
      async execute(
        _id: string,
        params: { run_id: string; namespace?: string },
        _signal: unknown,
        _update: unknown,
        ctx: ToolContext,
      ) {
        try {
          const environment = resolveEnvironment(pi, ctx?.settings);
          const results = await readRunResults({
            runId: String(params.run_id).trim(),
            environment,
            ...(params.namespace ? { namespace: params.namespace } : {}),
          });
          const report = renderReport({
            ...results.run,
            ...(results.telemetry ? { telemetry: results.telemetry } : {}),
            suiteVerdicts: results.suiteVerdicts,
          });
          return text(report, {
            tool: 'artex_verify_results',
            ok: true,
            runId: results.run.runId,
            run: results.run,
            telemetry: results.telemetry,
            suiteVerdicts: results.suiteVerdicts,
          });
        } catch (error) {
          return errorResult('artex_verify_results', error);
        }
      },
    }),
  );

  pi.registerTool(
    presentTool({
      name: 'artex_remediate',
      label: 'Remediate XC Protection',
      description:
        'Resolve the load balancer behind the host, verify the named suites, apply the one matching XC template to each failing suite, re-verify, and probe each change, re-verify, and return before/after verdicts under a receipt that records what it replaced.',
      parameters: Type.Object({
        target: Type.String({ description: 'Protected host or URL whose load balancer should be remediated' }),
        suites: Type.Optional(
          Type.Array(Type.Union(SUITE_KEYS.map((key) => Type.Literal(key))), {
            description: 'Suites to fix; the caller names them. task_id findings can add suites.',
          }),
        ),
        namespace: Type.Optional(
          Type.String({ description: 'XC namespace holding the load balancer; defaults to the context' }),
        ),
        spec_url: Type.Optional(
          Type.String({
            description: 'OpenAPI URL to use for the api suite instead of the generated document',
          }),
        ),
        task_id: Type.Optional(
          Type.String({
            description: 'Autonomous ARTEX task whose findings map onto suites, labelled evidence: autonomous',
          }),
        ),
        apply: Type.Optional(
          Type.Boolean({ description: 'Write the templates; false plans them without writing', default: true }),
        ),
      }),
      async execute(
        _id: string,
        params: {
          target: string;
          suites?: string[];
          namespace?: string;
          spec_url?: string;
          task_id?: string;
          apply?: boolean;
        },
        _signal: unknown,
        _update: unknown,
        ctx: ToolContext,
      ) {
        try {
          const environment = resolveEnvironment(pi, ctx?.settings);
          const client = await createInstalledClient(environment);
          const requested = (params.suites ?? []).filter((suite): suite is SuiteKey =>
            (SUITE_KEYS as readonly string[]).includes(suite),
          );
          let suites: readonly SuiteKey[] = [...new Set(requested)];
          let findings: unknown[] = [];
          if (params.task_id) {
            const raw = await client.findings(String(params.task_id)).catch(() => []);
            findings = Array.isArray(raw) ? raw : [];
            suites = suitesFromFindings(findings, suites);
          }
          if (suites.length === 0)
            throw new ArtexError(
              `list at least one suite to remediate (${SUITE_KEYS.join(', ')}) or pass task_id with findings that name one`,
            );
          const result = await remediate({
            client,
            environment,
            target: params.target,
            suites,
            apply: params.apply !== false,
            ...(params.namespace ? { namespace: params.namespace } : {}),
            ...(params.spec_url ? { specUrl: params.spec_url } : {}),
            ...(params.task_id ? { taskId: String(params.task_id) } : {}),
          });
          return text(renderRemediation(result), {
            tool: 'artex_remediate',
            ok: true,
            findings,
            ...result,
          });
        } catch (error) {
          return errorResult('artex_remediate', error);
        }
      },
    }),
  );

  pi.registerTool(
    presentTool({
      name: 'artex_attack',
      label: 'Launch ARTEX Pentest',
      description:
        'Start an autonomous ARTEX assessment task against an authorized target. Use only when the human explicitly asks for a pentest.',
      parameters: Type.Object({
        goal: Type.String({ description: 'What the autonomous agent should prove, in one or two sentences' }),
        target: Type.String({ description: 'Authorized target host or URL' }),
        description: Type.Optional(Type.String({ description: 'Task label shown in the ARTEX task list' })),
        timeout_seconds: Type.Optional(
          Type.Number({ description: 'Task timeout in seconds; defaults to 900', default: 900 }),
        ),
      }),
      async execute(
        _id: string,
        params: { goal: string; target: string; description?: string; timeout_seconds?: number },
        _signal: unknown,
        _update: unknown,
        ctx: ToolContext,
      ) {
        try {
          const environment = resolveEnvironment(pi, ctx?.settings);
          const client = await createInstalledClient(environment);
          const task = await client.createTask({
            description: params.description ?? `ARTEX verification of ${params.target}`,
            goal: params.goal,
            seed_first_intent: true,
            timeout_seconds: params.timeout_seconds ?? 900,
          });
          const id = stringField(task, 'id') ?? String(task.id ?? '');
          if (!id) throw new ArtexError('ARTEX created a task but returned no id');
          return text(
            `ARTEX task ${id} started for ${params.target}. Poll it with artex_results { task_id: "${id}" }. ARTEX UI: ${client.baseUrl}`,
            { tool: 'artex_attack', ok: true, taskId: id, task, artexUrl: client.baseUrl },
          );
        } catch (error) {
          return errorResult('artex_attack', error);
        }
      },
    }),
  );

  pi.registerTool(
    presentTool({
      name: 'artex_results',
      label: 'ARTEX Task Results',
      description:
        'Read an ARTEX task status, outcome, and findings. Findings are returned with the suites they name, so they can seed artex_remediate. Safe to call repeatedly.',
      parameters: Type.Object({
        task_id: Type.String({ description: 'Task id returned by artex_attack' }),
      }),
      async execute(_id: string, params: { task_id: string }, _signal: unknown, _update: unknown, ctx: ToolContext) {
        try {
          const environment = resolveEnvironment(pi, ctx?.settings);
          const client = await createInstalledClient(environment);
          const taskId = String(params.task_id).trim();
          if (!taskId) throw new ArtexError('task_id is required');
          const task = await client.task(taskId);
          const outcome = await client.outcome(taskId).catch((error: Error) => ({ error: error.message }));
          const findings = await client.findings(taskId).catch((error: Error) => ({ error: error.message }));
          const findingRows = Array.isArray(findings) ? findings : [];
          const status = stringField(task, 'status') ?? stringField(task, 'state') ?? 'unknown';
          const title = stringField(task, 'name') ?? stringField(task, 'description') ?? taskId;
          const lines = [
            `ARTEX task ${taskId} — ${title}`,
            `Status: ${status}. Findings: ${Array.isArray(findings) ? findingRows.length : 'unavailable'} (evidence: autonomous).`,
          ];
          const endReason = stringField(task, 'end_reason');
          if (endReason) lines.push(`End reason: ${endReason}`);
          if (outcome && typeof outcome === 'object' && 'error' in outcome) {
            lines.push(`Outcome unavailable: ${String((outcome as { error: unknown }).error)}`);
          } else if (outcome && typeof outcome === 'object') {
            const summary = stringField(outcome as Record<string, unknown>, 'summary');
            if (summary) lines.push(`Outcome: ${summary}`);
          }
          if (findingRows.length) {
            lines.push('', 'Findings:');
            for (const finding of findingRows.slice(0, 10)) {
              const record = (finding ?? {}) as Record<string, unknown>;
              const summary =
                stringField(record, 'summary') ?? stringField(record, 'title') ?? JSON.stringify(finding).slice(0, 160);
              lines.push(`- ${summary}`);
            }
            lines.push('', `Remediate from these findings with artex_remediate { target, task_id: "${taskId}" }.`);
          }
          lines.push(`ARTEX UI: ${client.baseUrl}`);
          return text(lines.join('\n'), {
            tool: 'artex_results',
            ok: true,
            taskId,
            task,
            outcome,
            findings,
            evidence: 'autonomous',
          });
        } catch (error) {
          return errorResult('artex_results', error);
        }
      },
    }),
  );
};

export default factory;
