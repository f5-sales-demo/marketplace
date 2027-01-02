import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  type AttachedStep,
  guardScenarioTool,
  guidanceArgsMatch,
  resolveShippedPath,
  type Scenario,
} from './marketplace-qualification';

const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function reviewedSequence(scenario: Scenario, plugin: string): AttachedStep[] {
  if (scenario.commands?.length || scenario.shellCalls || scenario.fixtureReads || scenario.guidanceRanges)
    throw new Error('Attached service supports exact typed tools and full shipped guidance only');
  if (!Array.isArray(scenario.sequence) || !scenario.sequence.length)
    throw new Error('Attached service requires an ordered reviewed sequence');

  const remainingTools = new Set(scenario.calls.map(({ tool }) => tool));
  const remainingGuidance = new Set(scenario.guidance);
  for (const step of scenario.sequence) {
    if (!step || typeof step !== 'object' || Array.isArray(step))
      throw new Error('Invalid attached service sequence step');
    if (step.kind === 'tool') {
      if (Object.keys(step).length !== 2 || !remainingTools.delete(step.tool))
        throw new Error('Each reviewed tool must appear once in the attached sequence');
      continue;
    }
    if (
      step.kind !== 'guidance' ||
      Object.keys(step).length !== 3 ||
      !remainingGuidance.delete(step.path) ||
      typeof step.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(step.sha256) ||
      digest(readFileSync(resolveShippedPath(plugin, step.path))) !== step.sha256
    )
      throw new Error('Each attached guidance step requires the exact reviewed shipped path and digest');
  }
  if (remainingTools.size || remainingGuidance.size)
    throw new Error('Attached sequence must cover every reviewed tool and guidance path');
  return scenario.sequence;
}

interface ToolEvent {
  toolName: string;
  toolCallId: string;
}

interface Dispatch {
  toolName: string;
  args: Record<string, unknown>;
}

interface ObserverAPI {
  getAllTools(): string[];
  getActiveTools(): string[];
  setActiveTools(names: string[]): Promise<void>;
  registerCommand(name: string, command: { description: string; handler: (args: string) => Promise<void> }): void;
  on(name: 'session_start', handler: (event: unknown, ctx: { hasUI: boolean }) => Promise<void>): void;
  on(
    name: 'agent_start' | 'agent_end' | 'session_shutdown' | 'session_switch' | 'session_branch',
    handler: () => void,
  ): void;
  on(name: 'message_end', handler: (event: { message: { role: string } }) => void): void;
  on(
    name: 'tool_call',
    handler: (event: ToolEvent & { input: Record<string, unknown> }) => { block: true; reason: string } | undefined,
  ): void;
  on(name: 'tool_execution_start', handler: (event: ToolEvent & Dispatch) => void): void;
  on(
    name: 'tool_execution_end',
    handler: (
      event: ToolEvent & {
        result?: { content?: { type: string; text?: string }[]; isError?: boolean };
        isError?: boolean;
      },
    ) => void,
  ): void;
}

/** Observe the original tool execution and transcript without registering a plugin tool or integration. */
export function observeAttachedService(
  api: ObserverAPI,
  scenario: Scenario,
  plugin: string,
  activeTools: string[],
  provenance: { plugin: string; [key: string]: unknown },
  record: (event: Record<string, unknown>) => void,
) {
  const sequence = reviewedSequence(scenario, plugin);
  let state: 'loading' | 'unarmed' | 'arming' | 'armed' | 'running' | 'closed' = 'loading';
  let sessionStarted = false;
  let stepIndex = 0;
  let observingTurn = false;
  const calls = new Set<string>();
  const starts = new Map<string, Dispatch | undefined>();
  let pending: (Dispatch & { id: string; step: AttachedStep }) | undefined;

  const closeAdmission = (event: string) => {
    state = 'closed';
    observingTurn = false;
    pending = undefined;
    starts.clear();
    record({ event, completedSteps: stepIndex, expectedSteps: sequence.length });
  };
  api.on('session_start', async (_event, ctx) => {
    if (sessionStarted) closeAdmission('session_start_repeated');
    sessionStarted = true;
    await api.setActiveTools([]);
    if (state !== 'loading') return;
    const registered = api.getAllTools();
    if (!ctx.hasUI || !Array.isArray(registered) || !activeTools.every((name) => registered.includes(name)))
      throw new Error('Attached service requires the selected installed tools and an interactive session');
    record({ event: 'observer_loaded', hasUI: true, ...provenance });
    state = 'unarmed';
  });
  api.registerCommand('marketplace-campaign-arm', {
    description: 'Arm one attached service turn after verifying same-session plugin readiness',
    handler: async (args: string) => {
      if (state !== 'unarmed' || args !== provenance.plugin)
        throw new Error('Attached service arming requires the selected plugin and a fresh session');
      state = 'arming';
      await api.setActiveTools(activeTools);
      const actual = api.getActiveTools();
      if (
        state !== 'arming' ||
        !Array.isArray(actual) ||
        !isDeepStrictEqual([...actual].sort(), [...activeTools].sort())
      )
        throw new Error('Attached service active tools differ from the reviewed scenario');
      record({ event: 'ready', ...provenance, activeTools: actual, readiness: 'operator-attested-in-session' });
      state = 'armed';
    },
  });
  api.on('agent_start', () => {
    const admitted = state === 'armed';
    state = 'closed';
    observingTurn = false;
    record({ event: 'agent_start', admitted });
    if (admitted) {
      state = 'running';
      observingTurn = true;
    }
  });
  for (const name of ['agent_end', 'session_shutdown', 'session_switch', 'session_branch'] as const)
    api.on(name, () => closeAdmission(name));
  api.on('message_end', (event) => {
    if (observingTurn && event.message.role === 'assistant')
      record({ event: 'assistant_message', message: event.message });
  });

  api.on('tool_call', (event) => {
    const { toolName, toolCallId: id, input } = event;
    const step = sequence[stepIndex];
    const inSequence =
      step?.kind === 'guidance' ? toolName === 'read' && typeof input?.path === 'string' : step?.tool === toolName;
    const fresh = typeof id === 'string' && id.length > 0 && !calls.has(id);
    if (fresh) calls.add(id);
    let admitted =
      state === 'running' && !pending && fresh && inSequence && !guardScenarioTool(event, scenario, plugin);
    if (admitted && step.kind === 'guidance') {
      const path = resolveShippedPath(plugin, step.path);
      admitted = input.path === path && digest(readFileSync(path)) === step.sha256;
    }
    record({ event: 'tool_call', toolName, toolCallId: id, blocked: !admitted, ...(admitted ? { input } : {}) });
    if (!admitted) return { block: true, reason: 'Tool call is outside the exact reviewed attached service step.' };
    pending = { id, step, toolName, args: structuredClone(input) };
  });

  api.on('tool_execution_start', (event) => {
    const { toolCallId: id, toolName, args } = event;
    if (state !== 'running' || typeof id !== 'string' || !id) return;
    // xcsh can emit start before wrapper admission. Duplicate starts are ambiguous.
    starts.set(id, starts.has(id) ? undefined : { toolName, args: structuredClone(args) });
  });
  api.on('tool_execution_end', (event) => {
    const id = event.toolCallId;
    const start = starts.get(id);
    starts.delete(id);
    if (state !== 'running' || !pending || pending.id !== id) return;
    // The tool has already executed. A validation or journal failure must not make its step reusable.
    state = 'closed';
    const { step, args, toolName: admittedTool } = pending;
    pending = undefined;
    const { toolName, result, isError } = event;
    const matches =
      start?.toolName === admittedTool &&
      toolName === admittedTool &&
      (step.kind === 'guidance' ? guidanceArgsMatch(args, start.args) : isDeepStrictEqual(args, start.args));
    const content = result?.content;
    const fullGuidance =
      step.kind !== 'guidance' ||
      (Array.isArray(content) &&
        content.length === 1 &&
        content[0]?.type === 'text' &&
        typeof content[0].text === 'string' &&
        digest(content[0].text) === step.sha256);

    if (!matches || (isError === false && !fullGuidance)) {
      record({ event: 'execution_rejected', toolName, toolCallId: id });
      return;
    }
    const succeeded = isError === false && result?.isError !== true;
    record({
      event: 'execution_result',
      toolName,
      toolCallId: id,
      args: start.args,
      result,
      isError,
      ...(step.kind === 'guidance' ? { guidancePath: step.path, guidanceSha256: step.sha256 } : {}),
    });
    if (succeeded) {
      stepIndex++;
      state = 'running';
    }
  });
}
