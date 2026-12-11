import type { PresentationAPI } from '@f5-sales-demo/xcsh/presentation';
import { ALL_SUITES, PAYLOADS, SUITE_KEYS, selectedSuites } from './catalog/v1';
import { ArtexClient, ArtexError, resolveCredentials } from './client';
import { resolveEnvironment } from './env';
import { presentTool as enrichTool } from './presentation';
import { renderReport } from './report';
import { runVerification } from './run';

interface TypeFactory {
  Object(properties: Record<string, unknown>): unknown;
  String(options?: Record<string, unknown>): unknown;
  Number(options?: Record<string, unknown>): unknown;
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

interface ExtensionApi {
  presentation: PresentationAPI;
  settings?: SettingsLike;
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

const factory = async (pi: ExtensionApi) => {
  const presentTool = <T extends { name: string; label?: string }>(tool: T) => enrichTool(tool, pi.presentation);
  pi.setLabel('ARTEX');

  pi.integrations.register({
    id: 'artex',
    name: 'ARTEX',
    plugin: 'artex',
    kind: 'local',
    dependencies: [],
    setup: {
      pluginDependencies: [],
      requiredEnvironment: ['ARTEX_URL', 'ARTEX_PASSWORD'],
      profileFields: [],
      steps: [],
      // The runtime is the only local dependency; reachability is the probe's job.
      verification: [{ argv: ['bun', '--version'], timeoutMs: 30_000 }],
    },
    async probe() {
      const environment = resolveEnvironment(pi);
      const credentials = resolveCredentials(environment);
      let response: Response;
      try {
        response = await fetch(`${credentials.url}/api/health`, {
          method: 'GET',
          signal: AbortSignal.timeout(4_000),
        });
      } catch {
        return { state: 'setup_required', reason: 'service_unreachable' };
      }
      if (!response.ok) return { state: 'setup_required', reason: `service_unreachable:http_${response.status}` };
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return { state: 'degraded', reason: 'invalid_response' };
      }
      if (!body || typeof body !== 'object' || (body as Record<string, unknown>).ok !== true) {
        return { state: 'degraded', reason: 'invalid_response' };
      }
      if (!credentials.password && !credentials.token) return { state: 'setup_required', reason: 'not_authenticated' };
      return { state: 'ready' };
    },
  });

  const Type = pi.typebox.Type;

  pi.registerTool(
    presentTool({
      name: 'artex_status',
      label: 'ARTEX Status',
      description:
        'Report ARTEX readiness: reachability and version, authentication, engine and LLM configuration, and traffic capture.',
      parameters: Type.Object({}),
      async execute(_id: string, _params: Record<string, never>, _signal: unknown, _update: unknown, ctx: ToolContext) {
        const environment = resolveEnvironment(pi, ctx?.settings);
        const credentials = resolveCredentials(environment);
        try {
          const client = new ArtexClient(credentials, { timeoutMs: 10_000 });
          const health = await client.health();
          const authStatus = await client.authStatus().catch(() => ({}) as { initialized?: boolean });
          const authenticated = Boolean(credentials.password || credentials.token);
          let stats: Record<string, unknown> = {};
          let statsError: string | undefined;
          if (authenticated) {
            try {
              stats = await client.stats();
            } catch (error) {
              statsError = (error as Error).message;
            }
          }
          const lines = [
            `ARTEX at ${credentials.url}: reachable${stringField(health, 'version') ? `, version ${stringField(health, 'version')}` : ''}.`,
            `Authentication: ${credentials.token ? 'ARTEX_TOKEN configured' : credentials.password ? 'ARTEX_PASSWORD configured' : 'not configured'}; admin password ${authStatus.initialized === true ? 'initialized' : authStatus.initialized === false ? 'not initialized' : 'unknown'}.`,
          ];
          if (statsError) lines.push(`Engine state unavailable: ${statsError}`);
          else if (authenticated) {
            lines.push(
              `Engine: LLM ${stats.llm_configured === true ? 'configured' : 'not configured'}${stringField(stats, 'engine_mode') ? `, mode ${stringField(stats, 'engine_mode')}` : ''}.`,
              `Traffic capture: ${stats.traffic_enabled === true ? 'on' : 'off'}${numberField(stats, 'traffic') === undefined ? '' : `, ${numberField(stats, 'traffic')} recorded exchanges`}.`,
            );
          } else lines.push('Engine state requires ARTEX_PASSWORD or ARTEX_TOKEN.');
          return text(lines.join('\n'), {
            tool: 'artex_status',
            ok: true,
            url: credentials.url,
            health,
            authStatus,
            stats,
            ...(statsError ? { statsError } : {}),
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
        'Send a fixed, versioned attack catalog through ARTEX to the target, classify each response against a baseline, and report XC telemetry. Deterministic: no model chooses the requests.',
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
          const client = new ArtexClient(resolveCredentials(environment));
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
          return text(renderReport(result), { tool: 'artex_verify', ok: true, ...result });
        } catch (error) {
          return errorResult('artex_verify', error);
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
          const client = new ArtexClient(resolveCredentials(environment));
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
      description: 'Read an ARTEX task status, outcome, and findings. Safe to call repeatedly.',
      parameters: Type.Object({
        task_id: Type.String({ description: 'Task id returned by artex_attack' }),
      }),
      async execute(_id: string, params: { task_id: string }, _signal: unknown, _update: unknown, ctx: ToolContext) {
        try {
          const environment = resolveEnvironment(pi, ctx?.settings);
          const client = new ArtexClient(resolveCredentials(environment));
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
            `Status: ${status}. Findings: ${Array.isArray(findings) ? findingRows.length : 'unavailable'}.`,
          ];
          const endReason = stringField(task, 'end_reason');
          if (endReason) lines.push(`End reason: ${endReason}`);
          if (outcome && typeof outcome === 'object' && 'error' in outcome) {
            lines.push(`Outcome unavailable: ${String((outcome as { error: unknown }).error)}`);
          } else if (outcome && typeof outcome === 'object') {
            const summary = stringField(outcome as Record<string, unknown>, 'summary');
            if (summary) lines.push(`Outcome: ${summary}`);
          }
          lines.push(`ARTEX UI: ${client.baseUrl}`);
          return text(lines.join('\n'), { tool: 'artex_results', ok: true, taskId, task, outcome, findings });
        } catch (error) {
          return errorResult('artex_results', error);
        }
      },
    }),
  );
};

export default factory;
