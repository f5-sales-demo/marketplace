#!/usr/bin/env node

import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const pluginsRoot = join(root, 'plugins');
const catalogPath = join(root, '.xcsh-plugin', 'marketplace.json');
const check = process.argv.includes('--check');
const previous = JSON.parse(await readFile(catalogPath, 'utf8'));
const registered = new Set(previous.plugins.map((plugin) => resolve(root, plugin.source)));

const directories = (await readdir(pluginsRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const plugins = [];
for (const directory of directories) {
  const manifestPath = join(pluginsRoot, directory, '.xcsh-plugin', 'plugin.json');
  try {
    await access(manifestPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (registered.has(join(pluginsRoot, directory))) throw error;
    try {
      await access(join(pluginsRoot, directory, '.xcsh-plugin'));
    } catch (declarationError) {
      if (declarationError.code === 'ENOENT') continue;
      throw declarationError;
    }
    throw error;
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!manifest.marketplace || !manifest.lifecycle) {
    throw new Error(`${directory}: manifest must declare marketplace and lifecycle metadata`);
  }
  const { marketplace, lifecycle, ...identity } = manifest;
  if (!['content', 'on_demand', 'integrated'].includes(lifecycle.mode)) {
    throw new Error(`${directory}: invalid lifecycle mode`);
  }
  if (!Array.isArray(lifecycle.integrations) || !Array.isArray(lifecycle.requirements)) {
    throw new Error(`${directory}: invalid lifecycle declaration`);
  }
  if (lifecycle.mode === 'content' && (lifecycle.integrations.length || lifecycle.setupRequired)) {
    throw new Error(`${directory}: content plugins cannot declare integrations or setup`);
  }
  const readiness = lifecycle.readiness;
  const supports = (values) =>
    Array.isArray(values) && values.every((value) => typeof value === 'string' && value.trim());
  if (
    !readiness ||
    typeof readiness.check !== 'string' ||
    !readiness.check.trim() ||
    (lifecycle.setupRequired
      ? readiness.kind !== 'integration' ||
        !lifecycle.integrations.includes(readiness.id) ||
        !['setup', 'verify'].includes(readiness.action)
      : readiness.kind !== 'installation')
  ) {
    throw new Error(`${directory}: declare how the installed plugin reaches Ready`);
  }
  for (const field of ['hosts', 'platforms', 'setupInput', 'setupNotes', 'persistentChanges']) {
    if (!supports(lifecycle[field])) throw new Error(`${directory}: invalid lifecycle.${field}`);
  }
  if (
    !lifecycle.hosts.length ||
    !lifecycle.platforms.length ||
    lifecycle.platforms.some((platform) => !['darwin', 'linux', 'win32'].includes(platform))
  ) {
    throw new Error(`${directory}: declare supported hosts and platforms`);
  }
  if (
    (lifecycle.setupEffects?.length || lifecycle.guidedSetup) &&
    (readiness.kind !== 'integration' || readiness.action !== 'setup')
  ) {
    throw new Error(`${directory}: setup effects require actionable integration readiness`);
  }
  if (readiness.action === 'setup' && !lifecycle.setupEffects?.length && !lifecycle.setupNotes.length) {
    throw new Error(`${directory}: describe the runtime-reviewed setup effects`);
  }
  for (const effect of lifecycle.setupEffects ?? []) {
    if (
      !['install', 'login'].includes(effect.kind) ||
      !supports(effect.argv) ||
      !effect.argv.length ||
      !effect.description?.trim() ||
      !effect.persists?.trim() ||
      (effect.platform && !lifecycle.platforms.includes(effect.platform))
    ) {
      throw new Error(`${directory}: invalid setup effect`);
    }
  }
  plugins.push({ order: marketplace.order, entry: { ...identity, ...marketplace.catalog, lifecycle } });
}

plugins.sort((left, right) => left.order - right.order);

const generated = { ...previous, plugins: plugins.map(({ entry }) => entry) };
const output = `${JSON.stringify(generated, null, 2)}\n`;
if (check) {
  const current = JSON.parse(await readFile(catalogPath, 'utf8'));
  if (JSON.stringify(current) !== JSON.stringify(generated)) {
    throw new Error('marketplace catalog is not generated from plugin manifests');
  }
} else {
  await writeFile(catalogPath, output);
}
