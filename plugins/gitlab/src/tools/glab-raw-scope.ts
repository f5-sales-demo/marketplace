import { parse } from 'node:path';
import { gitLabConfig, resolveProject } from '../glab/config';
import { GitLabScopeError, gitLabHost, gitLabRepoUrl } from '../glab/scope';
import { glabApiEndpoint, glabPositionals } from './glab-exec-guard';

const projectCommands = new Set(['ci', 'issue', 'job', 'label', 'milestone', 'mr', 'release', 'repo']);

export async function bindRawGlabScope(original: string[], cwd: string, signal?: AbortSignal) {
  await gitLabConfig(cwd);
  signal?.throwIfAborted();
  const [group, verb] = glabPositionals(original);
  if (group === 'config' || group === 'securefile' || (group === 'variable' && verb === 'get')) {
    throw new GitLabScopeError('Use GitLab CLI directly for local settings and credential-bearing commands.');
  }
  const auth = group === 'auth' && verb === 'status';
  const api = group === 'api';
  const endpoint = api ? glabApiEndpoint(original) : undefined;
  const args = [...original];
  let explicitHost = false;
  let explicitRepo = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (auth && (/^--(?:all|show-token)(?:=|$)/.test(arg) || /^-[A-Za-z]*[at]/.test(arg))) {
      throw new GitLabScopeError('Credential display and multi-host status are unavailable through this tool.');
    }
    if (arg === '--hostname' || arg.startsWith('--hostname=')) {
      const inline = arg.includes('=');
      const value = inline ? arg.slice('--hostname='.length) : args[++index];
      if (value !== gitLabHost) throw new GitLabScopeError('Use the GitLab.com host for GitLab CLI commands.');
      explicitHost = true;
      continue;
    }
    if (arg === '--repo' || arg.startsWith('--repo=') || /^-R/.test(arg)) {
      const prefix = arg.startsWith('--repo=') ? '--repo=' : arg.length > 2 && arg.startsWith('-R') ? '-R' : '';
      const remainder = prefix ? arg.slice(prefix.length) : args[++index];
      if (!remainder) throw new GitLabScopeError('Provide a GitLab.com project path.');
      const equals = prefix === '-R' && remainder.startsWith('=');
      const repository = gitLabRepoUrl(equals ? remainder.slice(1) : remainder);
      args[index] = prefix + (equals ? '=' : '') + repository;
      explicitRepo = true;
    }
  }
  if (api && (!endpoint || endpoint.includes('://') || endpoint.startsWith('//'))) {
    throw new GitLabScopeError('Use a relative GitLab API endpoint.');
  }
  if (group === 'repo' && verb === 'view') {
    const repository = glabPositionals(args)[2];
    if (repository) {
      args[args.indexOf(repository)] = gitLabRepoUrl(repository);
      explicitRepo = true;
    }
  }
  if ((group === 'issue' || group === 'mr') && (verb === 'view' || verb === 'diff')) {
    const item = glabPositionals(args)[2];
    if (item?.includes('://')) {
      const url = new URL(item);
      if (url.origin !== `https://${gitLabHost}` || url.username || url.password) {
        throw new GitLabScopeError('Use an item URL on GitLab.com.');
      }
    }
  }
  if ((api || auth) && !explicitHost) {
    if (args.includes('--')) throw new GitLabScopeError('Supply --hostname gitlab.com before the argument separator.');
    args.push('--hostname', gitLabHost);
  }
  if (!explicitRepo && projectCommands.has(group)) {
    const project = await resolveProject(undefined, cwd, signal);
    if (project && !args.includes('--')) args.push('--repo', gitLabRepoUrl(project));
  }
  // A relative API endpoint may ask glab to expand Git's checkout placeholders.
  const usesRepository = api && /:(?:branch|fullpath|group|id|namespace|repo|user|username)\b/.test(endpoint ?? '');
  return { args, cwd: usesRepository ? cwd : parse(cwd).root || cwd };
}
