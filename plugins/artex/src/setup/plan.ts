import type {
  IntegrationConfigurationAnswers,
  IntegrationConfigurationPlan,
  IntegrationSetupPlan,
} from '@f5-sales-demo/xcsh';

type SetupStepKind = 'install' | 'login' | 'archive-install';
interface SetupStep {
  kind: SetupStepKind;
  argv: readonly string[];
  timeoutMs: number;
  environment?: readonly string[];
  stdin?: 'inherit';
}

import type { HostDetection } from './engine';
import type { ProviderConfig } from './readiness';
import type { SourceCandidate } from './source';

export const ABLITERATION_BASE_URL = 'https://api.abliteration.ai/v1';
export const ABLITERATION_DEFAULT_MODEL = 'abliterated-model-large-v2';

const STAGE_TIMEOUT_MS = 10 * 60_000;
const PREPARE_TIMEOUT_MS = 45 * 60_000;
const AUTH_TIMEOUT_MS = 5 * 60_000;
const PROVIDER_TIMEOUT_MS = 5 * 60_000;

export interface PlanInput {
  scriptPath: string;
  source?: SourceCandidate;
  detection: HostDetection;
  home: string;
  provider: ProviderConfig;
  /** Digest recorded with the staged archive, when the source is an archive. */
  sourceSha256?: string;
}

/** `ARTEX_COMPOSE` is the argv prefix the script runs, e.g. "podman compose". */
export function composeCommand(detection: HostDetection): string {
  return (detection.compose ?? []).join(' ');
}

export function setupNotes(input: PlanInput): string[] {
  const notes = [
    input.source
      ? `Source: ${input.source.kind} ${input.source.path}${input.sourceSha256 ? ` (sha256 ${input.sourceSha256})` : ''}`
      : 'Source: enter one ARTEX directory or archive path in the setup terminal',
    `Service directory: ${input.home}/service · credential: ${input.home}/credentials.json (0600)`,
    `Engine: ${input.detection.engineVersion ?? input.detection.engine ?? 'none'}${
      input.detection.rootless === false ? ' (not rootless)' : ''
    } · Compose: ${input.detection.composeVersion ?? input.detection.compose?.join(' ') ?? 'none'}`,
    `Provider: ${input.provider.provider} / ${input.provider.model} at ${input.provider.baseUrl}`,
  ];
  notes.push(...input.detection.notes);
  if (input.detection.missing.length) notes.push(`Missing: ${input.detection.missing.join('; ')}`);
  return notes;
}

function step(
  kind: SetupStepKind,
  argv: readonly string[],
  timeoutMs: number,
  environment: readonly string[],
  stdin?: 'inherit',
): SetupStep {
  return { kind, argv, timeoutMs, environment, ...(stdin ? { stdin } : {}) };
}

/**
 * The reviewed install plan. Setup installs the distribution Compose helper only when it
 * is missing, stages the source, builds and starts the service, initialises
 * authentication, then configures and proves the provider.
 */
export function buildSetupPlan(input: PlanInput): IntegrationSetupPlan {
  const env = ['ARTEX_HOME', 'ARTEX_COMPOSE', 'ARTEX_ENGINE', 'ARTEX_SOURCE', 'ARTEX_SOURCE_SHA256'];
  const steps: SetupStep[] = [];
  if (input.detection.composeInstall) {
    steps.push(step('install', input.detection.composeInstall, 15 * 60_000, []));
  }
  steps.push(
    step('install', ['bash', input.scriptPath, 'stage'], STAGE_TIMEOUT_MS, env, 'inherit'),
    step('install', ['bash', input.scriptPath, 'prepare'], PREPARE_TIMEOUT_MS, [...env, 'ARTEX_BIND_ADDR']),
    step('login', ['bash', input.scriptPath, 'init'], AUTH_TIMEOUT_MS, ['ARTEX_HOME', 'ARTEX_COMPOSE'], 'inherit'),
    step(
      'install',
      ['bash', input.scriptPath, 'provider'],
      PROVIDER_TIMEOUT_MS,
      [
        'ARTEX_HOME',
        'ARTEX_COMPOSE',
        'ARTEX_LLM_PROVIDER',
        'ARTEX_LLM_MODEL',
        'ARTEX_LLM_BASE_URL',
        'ARTEX_LLM_API_KEY',
        'ARTEX_KEY_PROMPT',
      ],
      'inherit',
    ),
  );

  const engineArgv = input.detection.engine === 'docker' ? ['docker', '--version'] : ['podman', '--version'];
  const composeArgv = [...(input.detection.compose ?? ['podman', 'compose']), 'version'];
  return {
    pluginDependencies: [],
    // The password and the provider key are stored or resolved by name only.
    requiredEnvironment: [],
    profileFields: [],
    notes: setupNotes(input),
    steps,
    verification: [
      { argv: engineArgv, timeoutMs: 15_000 },
      { argv: composeArgv, timeoutMs: 20_000 },
    ],
  };
}

/** The plan used when discovery has not run: same install path, resolved by the script. */
export function defaultSetupPlan(scriptPath: string): IntegrationSetupPlan {
  return {
    pluginDependencies: [],
    requiredEnvironment: [],
    profileFields: [],
    notes: [
      'Run /plugin setup artex to review the engine and Compose provider.',
      'Enter an ARTEX directory or archive path in the setup terminal, or set ARTEX_SOURCE for scripted setup.',
    ],
    steps: [
      step(
        'install',
        ['bash', scriptPath, 'stage'],
        STAGE_TIMEOUT_MS,
        ['ARTEX_HOME', 'ARTEX_SOURCE', 'ARTEX_SOURCE_SHA256'],
        'inherit',
      ),
      step('install', ['bash', scriptPath, 'prepare'], PREPARE_TIMEOUT_MS, [
        'ARTEX_HOME',
        'ARTEX_COMPOSE',
        'ARTEX_ENGINE',
      ]),
      step('login', ['bash', scriptPath, 'init'], AUTH_TIMEOUT_MS, ['ARTEX_HOME', 'ARTEX_COMPOSE'], 'inherit'),
      step(
        'install',
        ['bash', scriptPath, 'provider'],
        PROVIDER_TIMEOUT_MS,
        [
          'ARTEX_HOME',
          'ARTEX_COMPOSE',
          'ARTEX_LLM_PROVIDER',
          'ARTEX_LLM_MODEL',
          'ARTEX_LLM_BASE_URL',
          'ARTEX_LLM_API_KEY',
          'ARTEX_KEY_PROMPT',
        ],
        'inherit',
      ),
    ],
    verification: [{ argv: ['bash', '--version'], timeoutMs: 15_000 }],
  };
}

export interface ConfigurationPlanInput {
  current: ProviderConfig;
  /** Apply the reviewed provider over ARTEX's supported transport. */
  apply: (next: ProviderConfig, answers: IntegrationConfigurationAnswers) => Promise<void>;
  /** The harmless request that proves the reviewed provider works. */
  verify: (next: ProviderConfig) => Promise<void>;
}

function urlError(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol)) return 'the base URL must use http or https';
    return undefined;
  } catch {
    return 'the base URL is not a valid URL';
  }
}

/** Reviewed private configuration: the provider, model and base URL ARTEX will use. */
export function buildConfigurationPlan(input: ConfigurationPlanInput): IntegrationConfigurationPlan {
  const read = (answers: IntegrationConfigurationAnswers): ProviderConfig => ({
    provider: input.current.provider,
    model: (answers.model ?? '').trim() || input.current.model,
    baseUrl: (answers.base_url ?? '').trim() || input.current.baseUrl,
  });
  return {
    title: 'ARTEX model transport',
    summary: [
      `Current: ${input.current.provider} / ${input.current.model} at ${input.current.baseUrl}`,
      'The key stays in the xcsh credential store; it is resolved again when the change is applied.',
      'The change is proven with a harmless model request before setup reports ready.',
    ],
    questions: [
      { id: 'model', prompt: 'Model', defaultValue: input.current.model },
      { id: 'base_url', prompt: 'OpenAI-compatible base URL', defaultValue: input.current.baseUrl },
    ],
    validate: async (answers) => {
      const next = read(answers);
      if (!next.model) throw new Error('a model is required');
      const problem = urlError(next.baseUrl);
      if (problem) throw new Error(problem);
    },
    apply: async (answers) => {
      const next = read(answers);
      await input.apply(next, answers);
      await input.verify(next);
    },
  };
}
