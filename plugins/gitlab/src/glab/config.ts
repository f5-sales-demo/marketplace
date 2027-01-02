import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { environmentHostMatches, GitLabScopeError, gitLabHost, gitLabProject, gitLabProjectFromRemote } from './scope';
import type { GlabConfig } from './types';

const CONFIG_FILENAME = 'glab-config.json';
const XCSH_DIR = '.xcsh';
const execFileAsync = promisify(execFile);

async function readConfig(filename: string): Promise<GlabConfig | null> {
  const raw = await fs.readFile(filename, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    return null;
  });
  if (raw === null) return null;
  try {
    const config: unknown = JSON.parse(raw);
    if (config && typeof config === 'object' && !Array.isArray(config)) return config as GlabConfig;
  } catch {
    // The parsing error may contain local configuration contents.
  }
  throw new Error('Correct the GitLab project configuration before retrying.');
}

function projectConfigPath(cwd: string): string {
  return path.join(cwd, XCSH_DIR, CONFIG_FILENAME);
}

export async function loadConfig(cwd: string): Promise<GlabConfig | null> {
  const local = await readConfig(projectConfigPath(cwd));
  if (local) return local;

  const defaults = await readConfig(path.join(os.homedir(), XCSH_DIR, 'agent', CONFIG_FILENAME));
  if (!defaults) return null;
  // Older versions copied project selections to user configuration.
  // Keep host/default preferences without applying that project in other workspaces.
  return { hostname: defaults.hostname, defaultState: defaults.defaultState, perPage: defaults.perPage };
}

export async function gitLabConfig(cwd: string): Promise<GlabConfig | null> {
  const config = await loadConfig(cwd);
  if (
    !environmentHostMatches() ||
    (config?.hostname !== undefined &&
      (typeof config.hostname !== 'string' || config.hostname.trim().toLowerCase() !== gitLabHost))
  ) {
    throw new GitLabScopeError(
      'This plugin supports GitLab.com. Select GitLab.com in the CLI environment and configuration.',
    );
  }
  return config;
}

export async function saveConfig(cwd: string, config: GlabConfig): Promise<void> {
  if (config.hostname !== gitLabHost) throw new GitLabScopeError('This plugin supports GitLab.com.');
  const filename = projectConfigPath(cwd);
  const project = config.project === undefined ? undefined : gitLabProject(config.project);
  await fs.mkdir(path.dirname(filename), { recursive: true });
  await fs.writeFile(filename, JSON.stringify({ ...config, project }, null, 2), { mode: 0o600 });
}

export async function resolveProject(
  explicit: string | undefined,
  cwd: string,
  signal?: AbortSignal,
): Promise<string | null> {
  signal?.throwIfAborted();
  const config = await gitLabConfig(cwd);
  signal?.throwIfAborted();
  if (explicit !== undefined) return gitLabProject(explicit);
  if (config?.project !== undefined) {
    if (typeof config.project !== 'string')
      throw new GitLabScopeError('Set a GitLab.com project in the project configuration.');
    return gitLabProject(config.project);
  }
  try {
    const { stdout } = await execFileAsync('git', ['config', '--local', '--get', 'remote.origin.url'], { cwd, signal });
    return gitLabProjectFromRemote(stdout) ?? null;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}
