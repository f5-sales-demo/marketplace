import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SalesforceContext } from '../plugins/salesforce/src/context/salesforce-context';

type Snapshot = { state: string; reason?: string; retryAfterMs?: number; value?: SalesforceContext };
type SetupStep = { kind: string; argv: string[]; stdin?: string };
type Plan = { steps: SetupStep[]; validate?: (signal?: AbortSignal) => Promise<void> };
type Definition = {
  probe(signal?: AbortSignal): Promise<Snapshot>;
  prepareSetup(): Promise<Plan>;
  profile(context: SalesforceContext): { facts: Record<string, unknown> };
};
type Handler = (...args: unknown[]) => unknown;
type Tool = {
  name: string;
  presentation: { result(result: unknown, options: unknown, args: unknown): unknown };
};

/** Qualify shipped registration behavior with injected synthetic responses, never service or login calls. */
export async function qualifySalesforceLifecycle(runtimeRoot: string, pluginRoot: string) {
  const load = (root: string, path: string) => import(pathToFileURL(resolve(root, path)).href);
  const { presentation } = await load(runtimeRoot, 'src/extensibility/presentation.ts');
  const { executeReviewedSetup } = await load(runtimeRoot, 'src/integrations/setup.ts');
  const { default: factory } = await load(pluginRoot, 'src/index.ts');
  const contextApi = await load(pluginRoot, 'src/context/salesforce-context.ts');
  const runtimeManifest = JSON.parse(await readFile(resolve(runtimeRoot, 'package.json'), 'utf8'));
  const pluginManifest = JSON.parse(await readFile(resolve(pluginRoot, '.xcsh-plugin/plugin.json'), 'utf8'));
  const { Type } = createRequire(resolve(runtimeRoot, 'package.json'))('@sinclair/typebox');
  const scenarios: string[] = [];
  const check = (condition: unknown, label: string) => {
    if (!condition) throw new Error(`Salesforce qualification failed: ${label}`);
  };
  const identity: SalesforceContext = {
    orgId: '00D000000000001',
    userId: '005000000000001',
    username: 'synthetic@example.com',
    userType: 'Standard',
    instanceUrl: 'https://salesforce.example.com',
    orgAlias: 'synthetic',
  };
  let available = true;
  let snapshot: Snapshot = { state: 'ready', value: identity };
  let getterFailed = false;
  let contextReads = 0;
  let response = { code: 0, stdout: '', stderr: '' };
  const calls: string[][] = [];
  const simulatedSetupEffects: string[][] = [];
  const expectedLogin = [
    'sf',
    'org',
    'login',
    'web',
    '--set-default',
    '--instance-url',
    'https://example.my.salesforce.com',
  ];
  const tools: Tool[] = [];
  const handlers = new Map<string, Handler>();
  let definition: Definition | undefined;
  let prepared: Plan | undefined;
  let validations = 0;
  const directory = await mkdtemp(join(tmpdir(), 'salesforce-lifecycle-fixture-'));
  const previousUrl = process.env.SF_ORG_INSTANCE_URL;
  const previousConfiguration = process.env.SF_PIPELINE_CONFIG;
  process.env.SF_ORG_INSTANCE_URL = 'https://example.my.salesforce.com';
  process.env.SF_PIPELINE_CONFIG = join(directory, 'config.json');
  try {
    await factory({
      presentation,
      typebox: { Type },
      host: { findExecutable: () => (available ? '/synthetic/sf' : undefined) },
      personProfile: { get: async () => ({ facts: {} }) },
      software: {
        prepareSetup: async (_recipe: unknown, plan: Plan) => {
          prepared = plan;
          return {
            ...plan,
            validate: async () => {
              validations++;
            },
          };
        },
      },
      integrations: {
        register: (value: Definition) => {
          definition = value;
          return {
            get: async () => {
              contextReads++;
              if (getterFailed) throw new Error('Synthetic unavailable integration getter');
              return snapshot;
            },
          };
        },
      },
      exec: async (_command: string, argv: string[], options: { signal?: AbortSignal }) => {
        check(
          (argv[0] === 'org' && argv[1] === 'display') || (argv[0] === 'data' && argv[1] === 'query'),
          'read-only argv',
        );
        check(options.signal && !options.signal.aborted, 'bounded discovery signal');
        calls.push(argv);
        if (response.code !== 0 || response.stdout) return response;
        const result =
          argv[0] === 'org'
            ? { ...identity, id: identity.orgId }
            : { records: [{ Id: identity.userId, UserType: identity.userType }], done: true };
        return { code: 0, stdout: JSON.stringify({ status: 0, result }), stderr: '' };
      },
      registerTool: (tool: Tool) => tools.push(tool),
      on: (event: string, handler: Handler) => handlers.set(event, handler),
      setLabel() {},
      logger: { debug() {} },
    });
    if (!definition) throw new Error('Missing Salesforce integration');
    check(tools.length === 8 && calls.length === 0 && prepared === undefined, 'registration has no side effects');
    check(
      [...handlers.keys()].sort().join(',') === 'before_agent_start,context,session_shutdown,session_start,tool_result',
      'current lifecycle ownership',
    );
    available = false;
    check(
      (await definition.probe(AbortSignal.timeout(30000))).reason === 'cli_missing' && calls.length === 0,
      'cli-missing',
    );
    scenarios.push('cli-missing');
    available = true;
    for (const [label, stderr, state, reason] of [
      ['expired', 'Session expired', 'setup_required', 'expired'],
      ['permission-denied', 'Access forbidden', 'unavailable', 'permission_denied'],
      ['network', 'Network connection failed', 'unavailable', 'network'],
      ['rate-limited', 'Too many requests 429\nRetry-After: 7', 'rate_limited', 'rate_limited'],
      ['not-authenticated', 'No default org', 'setup_required', 'not_authenticated'],
    ]) {
      response = { code: 1, stdout: '', stderr };
      const actual = await definition.probe(AbortSignal.timeout(30000));
      check(actual.state === state && actual.reason === reason, label);
      if (label === 'rate-limited') check(actual.retryAfterMs === 7000, 'retry evidence');
      scenarios.push(label);
    }
    response = { code: 0, stdout: '{"status":0,"result":{}}', stderr: '' };
    check((await definition.probe(AbortSignal.timeout(30000))).reason === 'invalid_response', 'invalid-response');
    scenarios.push('invalid-response');
    response = { code: 0, stdout: '', stderr: '' };
    check((await definition.probe(AbortSignal.timeout(30000))).value?.userId === identity.userId, 'ready');
    scenarios.push('ready');

    const integration = definition;
    const executePlan = (reviewedPlan: Plan) =>
      executeReviewedSetup(
        {
          setupPlan: reviewedPlan,
          verifyAfterSetup: (_plan: Plan, signal?: AbortSignal) => integration.probe(signal),
        },
        reviewedPlan,
        async (step: SetupStep) => {
          check(
            step.kind === 'login' &&
              step.stdin === 'inherit' &&
              JSON.stringify(step.argv) === JSON.stringify(expectedLogin),
            'only the reviewed Salesforce CLI browser login can reach the simulated runner',
          );
          check(response.code !== 0, 'the simulated runner never logs in with valid credentials');
          simulatedSetupEffects.push([...step.argv]);
          response = { code: 0, stdout: '', stderr: '' };
          return 0;
        },
        AbortSignal.timeout(30000),
      );

    for (let cycle = 0; cycle < 2; cycle++) {
      const readyPlan = await integration.prepareSetup();
      check(readyPlan.steps.length === 0, 'ready setup has no effects');
      check((await executePlan(readyPlan)).state === 'ready', 'ready setup verifies the existing org');
    }
    check(
      prepared === undefined && validations === 0 && simulatedSetupEffects.length === 0,
      'ready setup bypasses browser preparation',
    );
    scenarios.push('ready-setup-zero-effects');

    response = { code: 1, stdout: '', stderr: 'No default org' };
    const loginPlan = await integration.prepareSetup();
    check(validations === 0 && simulatedSetupEffects.length === 0, 'preparing a login never executes setup');
    check(
      loginPlan.steps.length === 1 &&
        loginPlan.steps[0].kind === 'login' &&
        loginPlan.steps[0].stdin === 'inherit' &&
        JSON.stringify(loginPlan.steps[0].argv) === JSON.stringify(expectedLogin),
      'unauthenticated setup reviews one exact browser login',
    );
    const signedIn = await executePlan(loginPlan);
    check(signedIn.state === 'ready' && signedIn.value?.orgId === identity.orgId, 'setup verifies the resulting org');
    check(validations === 1 && simulatedSetupEffects.length === 1, 'one validated browser login');
    check(
      (await executePlan(await integration.prepareSetup())).state === 'ready',
      'authentication is reused after setup',
    );
    check(validations === 1 && simulatedSetupEffects.length === 1, 'verified credentials prevent a second login');
    scenarios.push('unauthenticated-reviewed-browser-login');

    const prompt = handlers.get('before_agent_start');
    const pipelineRequest = { prompt: 'Show my Salesforce pipeline' };
    const beforeHint = calls.length;
    const beforeContext = contextReads;
    check(
      prompt && (await prompt(pipelineRequest)) === undefined,
      'fresh pipeline request has no automatic identity hint',
    );
    const generated = new Date().toISOString();
    const pipelineReport = {
      generated,
      currencyBreakdown: [{ currency: 'CAD', netNew: { total: 1234567.89 }, forecast: {} }],
    };
    await contextApi.rememberSalesforceReport(identity, pipelineReport, 'synthetic');
    check(
      (await prompt?.({ prompt: 'Why is the sky blue?' })) === undefined,
      'unrelated request has no automatic identity hint',
    );
    check((await prompt?.(pipelineRequest)) === undefined, 'cached report is omitted from model context');
    scenarios.push('no-automatic-identity-hints');

    const userMessage = { role: 'user', content: pipelineRequest.prompt };
    const legacyHint = { role: 'custom', customType: 'salesforce_hint', content: 'Legacy Salesforce identity' };
    const context = (await handlers.get('context')?.({ messages: [userMessage, legacyHint] })) as
      | { messages: { customType?: string; content: string }[] }
      | undefined;
    check(
      context?.messages.includes(userMessage) &&
        !context.messages.some((message) => message.customType === legacyHint.customType) &&
        context.messages.some(
          (message) =>
            message.customType === 'salesforce_command_guidance' && message.content.includes('sf_pipeline_report'),
        ),
      'context removes historic identity hints and keeps explicit pipeline routing',
    );
    scenarios.push('legacy-hints-removed');

    snapshot = { state: 'unavailable' };
    check((await prompt?.(pipelineRequest)) === undefined, 'unavailable integration does not emit an identity hint');
    getterFailed = true;
    check(
      (await prompt?.(pipelineRequest)) === undefined,
      'pipeline prompt does not depend on a working identity getter',
    );
    getterFailed = false;
    check(
      calls.length === beforeHint && contextReads === beforeContext,
      'prompt and context handlers make no identity reads',
    );
    scenarios.push('no-automatic-identity-reads');

    const explicitReport = tools.find((tool) => tool.name === 'sf_pipeline_report');
    const reportView = JSON.stringify(
      explicitReport?.presentation.result(
        { content: [], details: { pipelineReport, pipelineEvidence: { orgAlias: identity.orgAlias } } },
        { expanded: false, isPartial: false },
        {},
      ),
    );
    check(
      reportView?.includes('Pipeline summary') &&
        reportView.includes('1,234,567.89') &&
        reportView.includes('synthetic'),
      'explicit pipeline tool still presents its report and scope',
    );
    scenarios.push('explicit-pipeline-result');
    for (const [label, userType, principalType] of [
      ['human-profile', 'Standard', 'user'],
      ['service-profile', 'AutomatedProcess', 'service'],
      ['unknown-profile', undefined, 'unknown'],
    ]) {
      const facts = definition.profile({ ...identity, userType }).facts;
      check((facts.accounts as { principalType: string }[])[0].principalType === principalType, label);
      check((facts.identifiers !== undefined) === (principalType === 'user'), 'personal identifiers boundary');
      scenarios.push(label as string);
    }
    let marker = 'first';
    const ctx = {
      hasUI: true,
      ui: {
        get theme() {
          return { symbol: (key: string) => `${marker}:${key}`, spinnerFrames: ['a', 'b'] };
        },
      },
    };
    handlers.get('session_start')?.({}, ctx);
    const query = tools.find((tool) => tool.name === 'sf_query');
    const render = () =>
      JSON.stringify(
        query?.presentation.result(
          { content: [], details: { queryResult: { records: [], done: false, totalSize: 0 } } },
          { expanded: false, isPartial: false },
          { query: 'SELECT Id FROM Task' },
        ),
      );
    check(render().includes('first:status.warning'), 'session theme binding');
    marker = 'second';
    check(render().includes('second:status.warning'), 'live theme getter');
    handlers.get('session_shutdown')?.({});
    check(!render().includes('second:'), 'shutdown clears context');
    scenarios.push('session-theme-and-shutdown');
    return {
      passed: true,
      scenarios,
      tools: tools.map((tool) => tool.name),
      runtimeVersion: runtimeManifest.version,
      pluginVersion: pluginManifest.version,
      evidenceTier: 'installed-plugin-module-with-injected-synthetic-responses',
      setupExecuted: false,
      simulatedSetupEffects,
      serviceProbed: false,
    };
  } finally {
    contextApi.configureSalesforceContext();
    contextApi.configureSalesforceExecutor();
    contextApi.configurePersonProfile();
    if (previousUrl === undefined) delete process.env.SF_ORG_INSTANCE_URL;
    else process.env.SF_ORG_INSTANCE_URL = previousUrl;
    if (previousConfiguration === undefined) delete process.env.SF_PIPELINE_CONFIG;
    else process.env.SF_PIPELINE_CONFIG = previousConfiguration;
    await rm(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [runtimeRoot, pluginRoot] = process.argv.slice(2);
  if (!runtimeRoot || !pluginRoot)
    throw new Error('Usage: bun qualify-salesforce-lifecycle.ts <runtime-root> <plugin-root>');
  console.log(JSON.stringify(await qualifySalesforceLifecycle(runtimeRoot, pluginRoot)));
}
