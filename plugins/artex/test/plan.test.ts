import { expect, test } from 'bun:test';
import type { HostDetection } from '../src/setup/engine';
import {
  ABLITERATION_BASE_URL,
  ABLITERATION_DEFAULT_MODEL,
  buildConfigurationPlan,
  buildSetupPlan,
  composeCommand,
  defaultSetupPlan,
  setupNotes,
} from '../src/setup/plan';

const host: HostDetection = {
  engine: 'podman',
  compose: ['podman', 'compose'],
  engineVersion: 'podman version 4.9.3',
  composeVersion: 'Docker Compose version v2.3.3',
  rootless: true,
  missing: [],
  notes: [],
  composeInstallable: false,
  tools: { curl: true, python3: true, bash: true, tar: true },
};

const provider = { provider: 'openai', model: ABLITERATION_DEFAULT_MODEL, baseUrl: ABLITERATION_BASE_URL };

test('the reviewed plan runs stage, prepare, init and provider in order', () => {
  const plan = buildSetupPlan({
    scriptPath: '/plugin/scripts/artex-setup.sh',
    source: { kind: 'archive', path: '/inbox/artex.tar.gz' },
    detection: host,
    home: '/home/robin/.xcsh/artex',
    provider,
  });
  expect(plan.steps.map((step) => step.argv[2])).toEqual(['stage', 'prepare', 'init', 'provider']);
  expect(plan.steps.map((step) => step.kind)).toEqual(['install', 'install', 'login', 'install']);
  expect(plan.steps[2]?.stdin).toBe('inherit');
  expect(plan.steps[0]?.stdin).toBe('inherit');
  expect(plan.steps[3]?.stdin).toBe('inherit');
  expect(plan.steps[0]?.environment).toContain('ARTEX_SOURCE');
  expect(plan.steps[3]?.environment).toContain('ARTEX_LLM_API_KEY');
  expect(plan.requiredEnvironment).toEqual([]);
  expect(plan.verification.map((step) => step.argv.join(' '))).toEqual(['podman --version', 'podman compose version']);
});

test('a missing Compose provider adds the distribution install step first', () => {
  const plan = buildSetupPlan({
    scriptPath: '/plugin/scripts/artex-setup.sh',
    source: { kind: 'directory', path: '/src/ARTEX' },
    detection: {
      ...host,
      compose: undefined,
      composeInstall: ['brew', 'install', 'docker-compose'],
      composeInstallable: true,
      missing: ['no Compose provider'],
    },
    home: '/home/robin/.xcsh/artex',
    provider,
  });
  expect(plan.steps[0]?.argv).toEqual(['brew', 'install', 'docker-compose']);
  expect(plan.steps[0]?.argv).not.toContain('ARTEX_SOURCE');
  expect(plan.steps).toHaveLength(5);
});

test('notes carry the source, digest, engine and provider but no secret', () => {
  const notes = setupNotes({
    scriptPath: '/s.sh',
    source: { kind: 'archive', path: '/inbox/artex.tar.gz' },
    detection: host,
    home: '/home/robin/.xcsh/artex',
    provider,
    sourceSha256: 'a'.repeat(64),
  }).join('\n');
  expect(notes).toContain('/inbox/artex.tar.gz');
  expect(notes).toContain('a'.repeat(64));
  expect(notes).toContain('podman version 4.9.3');
  expect(notes).toContain(ABLITERATION_DEFAULT_MODEL);
});

test('a Docker host is described with its own argv', () => {
  expect(
    composeCommand({
      ...host,
      engine: 'docker',
      compose: ['docker', 'compose'],
    }),
  ).toBe('docker compose');
});

test('the registration plan is valid without discovery and needs no environment', () => {
  const plan = defaultSetupPlan('/plugin/scripts/artex-setup.sh');
  expect(plan.steps.map((step) => step.argv[2])).toEqual(['stage', 'prepare', 'init', 'provider']);
  expect(plan.steps[0]?.stdin).toBe('inherit');
  expect(plan.requiredEnvironment).toEqual([]);
  expect(JSON.stringify(plan)).not.toContain('password');
});

test('an interactive plan asks for a source in the setup terminal', () => {
  const plan = buildSetupPlan({
    scriptPath: '/plugin/scripts/artex-setup.sh',
    detection: host,
    home: '/home/robin/.xcsh/artex',
    provider,
  });
  expect(plan.steps[0]?.stdin).toBe('inherit');
  expect(plan.notes?.join(' ')).toContain('enter one ARTEX directory or archive path');
});

test('configuration review validates the base URL and applies then proves', async () => {
  const calls: string[] = [];
  const plan = buildConfigurationPlan({
    current: provider,
    apply: async (next) => {
      calls.push(`apply:${next.model}:${next.baseUrl}`);
    },
    verify: async (next) => {
      calls.push(`verify:${next.model}`);
    },
  });
  expect(plan.questions.map((question) => question.id)).toEqual(['model', 'base_url']);
  await expect(plan.validate({ model: 'm', base_url: 'not-a-url' })).rejects.toThrow('not a valid URL');
  await expect(plan.validate({ model: 'm', base_url: 'ftp://x' })).rejects.toThrow('http or https');
  await plan.validate({ model: 'm', base_url: 'https://api.example/v1' });
  await plan.apply({ model: 'abliterated-model-large-flash', base_url: 'https://api.example/v1' });
  expect(calls).toEqual([
    'apply:abliterated-model-large-flash:https://api.example/v1',
    'verify:abliterated-model-large-flash',
  ]);
});

test('an empty answer keeps the current value', async () => {
  const applied: string[] = [];
  const plan = buildConfigurationPlan({
    current: provider,
    apply: async (next) => {
      applied.push(next.model);
    },
    verify: async () => undefined,
  });
  await plan.apply({ model: '', base_url: '' });
  expect(applied).toEqual([provider.model]);
});
