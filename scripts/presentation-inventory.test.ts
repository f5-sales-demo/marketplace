import { expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { clearXcshPluginRootsCache } from './agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/discovery/helpers';
import { discoverAndLoadExtensions } from './agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/src/extensibility/extensions/loader';
import { rendererOwnershipErrors, sourceOwnershipErrors } from './presentation-ownership.mjs';
import {
  existingSourcePaths,
  parseRetiredTasks,
  parseTasks,
  reconcileTasks,
  renderTracker,
  seedTasks,
  shippedFiles,
  stableName,
  validateTasks,
} from './presentation-tracker.mjs';

interface Surface {
  id: string;
  scope: string;
  fingerprint: string;
}
interface CatalogPlugin {
  name: string;
  source: string;
  version: string;
  lifecycle: { mode: string };
}
interface InventoryPlugin {
  name: string;
  source: string;
  version: string;
  mode: string;
  fingerprint: string;
  surfaces: Surface[];
}
const root = resolve(import.meta.dir, '..');
const trackerPath = join(root, 'docs/marketplace-presentation-todo.md');
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');

test('canonical presentation tracker covers actual registrations and every shipped content surface', async () => {
  const catalog = JSON.parse(readFileSync(join(root, '.xcsh-plugin/marketplace.json'), 'utf8')) as {
    plugins: CatalogPlugin[];
  };
  const runtime = JSON.parse(
    readFileSync(
      join(import.meta.dir, 'agent-validation-runtime/node_modules/@f5-sales-demo/xcsh/package.json'),
      'utf8',
    ),
  ).version;
  const selectedRuntimes = ['salesforce', 'ansible', 'chrome'].map((name) => {
    const runtimeRoot =
      (name === 'chrome' && process.env.XCSH_CHROME_RUNTIME_ROOT) ||
      join(root, 'plugins', name, 'node_modules/@f5-sales-demo/xcsh');
    const runtime = JSON.parse(readFileSync(join(runtimeRoot, 'package.json'), 'utf8'));
    const version = runtime.version;
    if (name === 'chrome') {
      const minimum = JSON.parse(
        readFileSync(join(root, 'plugins/chrome/.xcsh-plugin/plugin.json'), 'utf8'),
      ).minimumRuntimeVersion;
      expect(runtime.name).toBe('@f5-sales-demo/xcsh');
      expect(version).toBe(minimum);
    }
    return { name, runtimeRoot, version };
  });
  expect(catalog.plugins).toHaveLength(25);
  const registeredEntrypoints = new Set<string>();
  expect(new Set(catalog.plugins.map((p) => p.name)).size).toBe(catalog.plugins.length);
  const inventory: InventoryPlugin[] = catalog.plugins.map((plugin) => {
    const manifest = JSON.parse(readFileSync(join(root, plugin.source, '.xcsh-plugin/plugin.json'), 'utf8'));
    expect(manifest.name).toBe(plugin.name);
    expect(manifest.version).toBe(plugin.version);
    expect(manifest.lifecycle).toEqual(plugin.lifecycle);
    const paths = existingSourcePaths(
      root,
      execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', plugin.source], {
        cwd: root,
      })
        .toString()
        .split('\0')
        .filter(Boolean),
    );
    // Include all shipped dependencies/references; changes reopen acceptance conservatively.
    const fingerprint = hash(
      `${selectedRuntimes.find(({ name }) => name === plugin.name)?.version ?? runtime}\n${paths.map((path) => `${path}\n${hash(readFileSync(join(root, path)))}`).join('\n')}`,
    );
    const surfaces = shippedFiles(root, plugin).map((surface: Surface) => ({ ...surface, fingerprint }));
    surfaces.push({
      id: `${plugin.name}.lifecycle.status`,
      scope: `marketplace lifecycle status: ${plugin.source}/.xcsh-plugin/plugin.json (mode=${manifest.lifecycle.mode})`,
      fingerprint,
    });
    if (manifest.lifecycle.setupRequired)
      surfaces.push({
        id: `${plugin.name}.lifecycle.setup`,
        scope: `marketplace setup/review/verification: ${plugin.source}/.xcsh-plugin/plugin.json`,
        fingerprint,
      });
    return {
      name: plugin.name,
      source: plugin.source,
      version: plugin.version,
      mode: manifest.lifecycle.mode,
      fingerprint,
      surfaces,
    };
  });
  const home = await mkdtemp(join(tmpdir(), 'marketplace-tracker-inventory-'));
  await mkdir(join(home, '.xcsh/plugins'), { recursive: true });
  await writeFile(
    join(home, '.xcsh/plugins/installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: Object.fromEntries(
        catalog.plugins
          .filter((p) => !selectedRuntimes.some(({ name }) => p.name === name))
          .map((p) => [
            `${p.name}@fixture`,
            [{ scope: 'user', installPath: resolve(root, p.source), version: p.version }],
          ]),
      ),
    }),
  );
  const selectedSnapshots = [];
  for (const { name, runtimeRoot } of selectedRuntimes) {
    const pluginHome = join(home, `${name}-runtime`);
    await mkdir(join(pluginHome, '.xcsh/plugins'), { recursive: true });
    const plugin = catalog.plugins.find((entry) => entry.name === name);
    if (!plugin) throw new Error(`Missing catalog entry for ${name}`);
    await writeFile(
      join(pluginHome, '.xcsh/plugins/installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          [`${name}@fixture`]: [{ scope: 'user', installPath: resolve(root, plugin.source), version: plugin.version }],
        },
      }),
    );
    selectedSnapshots.push(
      ...JSON.parse(
        execFileSync(
          process.execPath,
          [join(root, 'scripts/presentation-inventory-selected-runtime.ts'), runtimeRoot, pluginHome, name],
          {
            cwd: root,
            encoding: 'utf8',
            env: { ...process.env, HOME: pluginHome, PI_CODING_AGENT_DIR: join(pluginHome, '.xcsh/agent') },
          },
        ),
      ),
    );
  }
  const which = spyOn(Bun, 'which');
  const sync = spyOn(Bun, 'spawnSync').mockReturnValue({
    exitCode: 0,
    stdout: new TextEncoder().encode('{}'),
    stderr: new Uint8Array(),
  } as never);
  const spawn = spyOn(Bun, 'spawn').mockImplementation(() => {
    throw new Error('Inventory cannot execute commands');
  });
  const fetch = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Inventory cannot access services'));
  try {
    for (const available of [true, false]) {
      clearXcshPluginRootsCache({ rewarm: false });
      which.mockImplementation((name) => (available ? `/synthetic/${name}` : null));
      const legacy = await discoverAndLoadExtensions([], home, undefined, [], home);
      const selected = selectedSnapshots
        .filter((entry) => entry.available === available)
        .map((snapshot) => ({
          errors: snapshot.errors,
          extensions: snapshot.extensions.map((entry: any) => ({
            path: entry.path,
            rendererErrors: entry.rendererErrors,
            ...Object.fromEntries(
              Object.entries(entry.collections).map(([key, names]) => [
                key,
                new Map((names as string[]).map((name) => [name, {}])),
              ]),
            ),
          })),
        }));
      const loaded = {
        errors: [...legacy.errors, ...selected.flatMap((entry) => entry.errors)],
        extensions: [...legacy.extensions, ...selected.flatMap((entry) => entry.extensions)],
      };
      expect(loaded.errors).toEqual([]);
      for (const extension of loaded.extensions.filter((e) => e.path.startsWith(`${root}/plugins/`))) {
        const plugin = inventory.find((p) => extension.path.startsWith(`${resolve(root, p.source)}/`));
        if (!plugin) throw new Error(`Unmapped registration: ${extension.path}`);
        const origin = relative(root, extension.path);
        registeredEntrypoints.add(extension.path);
        expect(
          (extension as any).rendererErrors ??
            rendererOwnershipErrors(
              plugin.name,
              [...extension.tools.values()].map((tool) => tool.definition),
            ),
        ).toEqual([]);
        for (const [collection, kind] of [
          ['tools', 'tool'],
          ['commands', 'command'],
          ['handlers', 'lifecycle'],
          ['integrations', 'lifecycle'],
          ['advisories', 'advisory'],
          ['messageRenderers', 'message'],
          ['flags', 'flag'],
          ['shortcuts', 'shortcut'],
        ] as const) {
          for (const name of extension[collection].keys()) {
            const qualifier =
              collection === 'integrations' ? 'integration.' : collection === 'handlers' ? 'event.' : '';
            const id = `${plugin.name}.${kind}.${qualifier}${stableName(name)}`;
            const scope = `registered ${kind} ${qualifier}${name === 'ansible' ? '`ansible`' : name}: ${origin}`;
            const existing = plugin.surfaces.find((s) => s.id === id);
            if (!existing) plugin.surfaces.push({ id, scope, fingerprint: plugin.fingerprint });
            else if (!existing.scope.includes(origin))
              throw new Error(`Ambiguous invocation ID ${id}: ${existing.scope}; ${scope}`);
          }
        }
      }
    }
  } finally {
    which.mockRestore();
    sync.mockRestore();
    spawn.mockRestore();
    fetch.mockRestore();
    clearXcshPluginRootsCache({ rewarm: false });
    await rm(home, { recursive: true, force: true });
  }
  expect(sourceOwnershipErrors(root, catalog, [...registeredEntrypoints])).toEqual([]);
  for (const plugin of inventory) {
    plugin.surfaces.sort((a, b) => a.id.localeCompare(b.id));
    expect(new Set(plugin.surfaces.map((s) => s.id)).size).toBe(plugin.surfaces.length);
  }
  expect(
    inventory.find((p) => p.name === 'salesforce')?.surfaces.filter((s) => s.id.startsWith('salesforce.tool.')),
  ).toHaveLength(8);
  const action = process.env.TRACKER_ACTION ?? 'check';
  if (!['check', 'init', 'update'].includes(action)) throw new Error('TRACKER_ACTION must be check, init or update');
  const existing = existsSync(trackerPath) ? readFileSync(trackerPath, 'utf8') : '';
  const metadata =
    action === 'init'
      ? JSON.parse(readFileSync(process.env.TRACKER_METADATA_FILE ?? '', 'utf8'))
      : JSON.parse(existing.match(/<!-- tracker-metadata\n([\s\S]+?)\n-->/)?.[1] ?? 'null');
  expect(metadata).toBeTruthy();
  metadata.startingRuntime ??= metadata.runtime;
  if (action === 'update') metadata.runtime = runtime;
  if (action === 'update')
    metadata.pluginRuntimes = {
      ...(metadata.pluginRuntimes ?? {}),
      ...Object.fromEntries(selectedRuntimes.map(({ name, version }) => [name, version])),
    };
  expect(metadata.runtime).toBe(runtime);
  for (const key of ['umbrella', 'tracking', 'shared', ...inventory.map((p) => p.name)])
    expect(metadata.links[key]).toMatch(/^https:\/\/github.com\/f5-sales-demo\/marketplace\/issues\/\d+$/);
  const retired = parseRetiredTasks(existing);
  const retirementPath = join(root, 'scripts/presentation-retirements.json');
  const retirements = existsSync(retirementPath) ? JSON.parse(readFileSync(retirementPath, 'utf8')) : {};
  const expected = seedTasks(inventory, metadata.links);
  const tasks =
    action === 'init'
      ? expected
      : action === 'update'
        ? reconcileTasks(expected, parseTasks(existing), { retirements, retired })
        : parseTasks(existing);
  expect(validateTasks(tasks, inventory, metadata.links, retired)).toEqual([]);
  if (action !== 'check') {
    if (action === 'init' && existing) throw new Error('Refusing to overwrite existing tracker; use update');
    writeFileSync(trackerPath, renderTracker(inventory, metadata, tasks, retired));
  }
  const final = readFileSync(trackerPath, 'utf8');
  expect(final.match(/^## Plugin /gm)).toHaveLength(inventory.length);
  expect(
    final
      .match(/^## Plugin (.+)$/gm)
      ?.map((line) => line.slice(10).toLowerCase())
      .sort(),
  ).toEqual(inventory.map((p) => p.name).sort());
  for (const plugin of inventory) for (const surface of plugin.surfaces) expect(final).toContain(`\`${surface.id}\``);
  console.log(
    `TRACKER_VALID: ${inventory.length} plugins; ${inventory.reduce((n, p) => n + p.surfaces.length, 0)} surfaces; ${tasks.length} tasks; runtime ${runtime}; action=${action}`,
  );
}, 120000);
