import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');
const json = (path: string): Record<string, unknown> => JSON.parse(read(path)) as Record<string, unknown>;

test('manifest versions and public names agree', () => {
  const packageJson = json('package.json') as { version: string; xcsh: { version: string; extensions: string[] } };
  const plugin = json('.xcsh-plugin/plugin.json') as {
    name: string;
    version: string;
    xcsh: { version: string; name: string };
    extensions: string[];
    lifecycle: {
      mode: string;
      integrations: string[];
      pluginDependencies: string[];
      setupAuthorization?: string;
      setupInput?: string[];
    };
  };
  const marketplace = (plugin as unknown as { marketplace: { order: number; catalog: { category: string } } })
    .marketplace;
  expect(packageJson.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(plugin.version).toBe(packageJson.version);
  expect(packageJson.xcsh.version).toBe(packageJson.version);
  expect(plugin.xcsh.version).toBe(plugin.version);
  expect(plugin.name).toBe('artex');
  expect(plugin.lifecycle.mode).toBe('integrated');
  expect(plugin.lifecycle.integrations).toEqual(['artex']);
  expect(plugin.lifecycle.pluginDependencies).toEqual([]);
  expect(plugin.lifecycle.setupAuthorization).toBe('install');
  expect(plugin.lifecycle.setupInput?.some((item) => /admin password/i.test(item))).toBe(true);
  expect(plugin.extensions).toEqual(['src/index.ts']);
  expect(packageJson.xcsh.extensions).toEqual(plugin.extensions);
  expect(marketplace.order).toBeGreaterThan(0);
  expect(marketplace.catalog.category).toBe('security');
});

test('the runtime registers exactly the manifest integrations and required environment', () => {
  const source = read('src/index.ts');
  const manifest = json('.xcsh-plugin/plugin.json') as { lifecycle: { integrations: string[] } };
  const registered = [...source.matchAll(/integrations\.register\(\{[\s\S]*?\bid:\s*'([a-z][a-z0-9_]*)'/g)].map(
    (match) => match[1],
  );
  expect(registered).toEqual(manifest.lifecycle.integrations);
  // Setup owns its own credentials: no exported variable gates the plan.
  expect(source).not.toContain('requiredEnvironment:');
  expect(source).toContain('prepareSetup');
  expect(source).toContain('prepareConfiguration');
  expect(source).toContain('setup: defaultSetupPlan(SETUP_SCRIPT)');
  expect(source).toContain('kind:');
  for (const name of [
    'artex_status',
    'artex_verify',
    'artex_verify_results',
    'artex_remediate',
    'artex_attack',
    'artex_results',
  ])
    expect(source).toContain(`name: '${name}'`);
});

test('skills and commands carry the frontmatter the marketplace validates', () => {
  const skills = readdirSync(resolve(root, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `skills/${entry.name}/SKILL.md`);
  expect(skills.sort()).toEqual([
    'skills/artex-campaign/SKILL.md',
    'skills/artex-index/SKILL.md',
    'skills/artex-operations/SKILL.md',
    'skills/artex-pentest/SKILL.md',
    'skills/artex-verify/SKILL.md',
  ]);
  for (const path of skills) {
    const frontmatter = read(path).split('---')[1] ?? '';
    expect(frontmatter).toMatch(/^name:\s*\S+/m);
    expect(frontmatter).toMatch(/^description:\s*\S+/m);
  }
  for (const path of ['commands/verify.md', 'commands/remediate.md', 'commands/pentest.md', 'commands/campaign.md'])
    expect(read(path).split('---')[1] ?? '').toMatch(/^description:\s*\S+/m);
});

test('the operations skill ships every conversation with a matching evaluation section', () => {
  const folder = 'skills/artex-operations/references';
  const conversations = read(`${folder}/conversations.md`);
  const evaluation = read(`${folder}/evaluation.md`);
  const headings = (markdown: string) => Array.from(markdown.matchAll(/^## (.+)$/gm), (match) => match[1]);
  const groups = conversations.split(/^## /m).slice(1);

  expect(groups).toHaveLength(8);
  expect(headings(evaluation)).toEqual(headings(conversations));
  for (const group of groups) expect(group.match(/^```text$/gm)).toHaveLength(3);
  for (const filename of ['conversations.md', 'evaluation.md', 'fixture.md']) {
    expect(read('skills/artex-operations/SKILL.md')).toContain(`(references/${filename})`);
  }
});

test('the shipped guidance sends pentests to an explicit human request', () => {
  const index = read('skills/artex-index/SKILL.md');
  expect(index).toContain('artex_verify');
  expect(index).toMatch(/explicit/);
  const verify = read('skills/artex-verify/SKILL.md');
  expect(verify).toContain('artex_verify');
  expect(verify).toMatch(/authorized/i);
  const map = read('skills/artex-verify/references/xc-protection-map.md');
  for (const suite of ['waf', 'api', 'bot', 'rate_limit', 'ddos_l7', 'csd', 'malicious_user', 'malware'])
    expect(map).toContain(suite);
});

test('the shipped commands are the ones the manifest registers', () => {
  const packageJson = json('package.json') as { xcsh: { commands: string[] } };
  expect(packageJson.xcsh.commands.sort()).toEqual([
    'commands/campaign.md',
    'commands/pentest.md',
    'commands/remediate.md',
    'commands/verify.md',
  ]);
  for (const path of packageJson.xcsh.commands) expect(read(path)).toContain('artex_');
});

test('the catalog version the runtime ships is the one the docs describe', () => {
  const catalog = read('src/catalog/v3.ts');
  expect(catalog).toContain("export const CATALOG_VERSION = '3';");
  const readme = read('README.md');
  expect(readme).toContain('catalog/v3.ts');
  for (const verdict of ['masked', 'inconclusive', 'partial', 'blocked-prerequisite'])
    expect(readme).toContain(verdict);
  expect(readme).not.toContain('origin-fixture-required');
});

test('the plugin documents its environment and never recommends the retired CLI', () => {
  const readme = read('README.md');
  expect(readme).toContain('ARTEX_URL');
  expect(readme).toContain('ARTEX_PASSWORD');
  expect(readme).toContain('ARTEX_TOKEN');
  const sources = ['src/index.ts', 'src/client.ts', 'src/run.ts', 'src/telemetry.ts'].map(read).join('\n');
  expect(sources).not.toContain('vesctl');
});
