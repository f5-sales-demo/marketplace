export const gitLabHost = 'gitlab.com';

export class GitLabScopeError extends Error {}

function projectPath(value: string): string | undefined {
  const path = value
    .replace(/^\//, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '');
  const segments = path.split('/');
  if (segments.length < 2 || !segments.every((segment) => /^[a-z0-9_][a-z0-9_.-]*$/i.test(segment))) return;
  return path;
}

function hostedPath(value: string): string | undefined {
  const ssh = /^(?:[^@/]+@)?gitlab\.com:(?!\/)(.+)$/i.exec(value);
  if (ssh) return ssh[1];
  try {
    const url = new URL(value);
    if (
      url.hostname === gitLabHost &&
      !url.port &&
      !url.search &&
      !url.hash &&
      ['https:', 'ssh:', 'git+ssh:'].includes(url.protocol)
    )
      return url.pathname;
  } catch {
    return;
  }
}

export function gitLabProjectFromRemote(value: string): string | undefined {
  const path = hostedPath(value.trim());
  return path === undefined ? undefined : projectPath(path);
}

export function gitLabProject(value: string): string {
  const candidate = value.trim();
  const project = gitLabProjectFromRemote(candidate) ?? projectPath(candidate);
  if (!project) throw new GitLabScopeError('Use a GitLab.com project path such as group/project.');
  return project;
}

export function gitLabRepoUrl(project: string): string {
  return `https://${gitLabHost}/${gitLabProject(project)}`;
}

export function environmentHostMatches(environment = process.env): boolean {
  return [environment.GITLAB_HOST, environment.GL_HOST, environment.GITLAB_URI].every((value) => {
    const host = value
      ?.trim()
      .toLowerCase()
      .replace(/^https:\/\//, '')
      .replace(/\/$/, '');
    return !host || host === gitLabHost;
  });
}

export function gitLabIssueIid(issue: number | string, project: string): string {
  const expected = /^(?:[1-9][0-9]*)$/;
  const input = String(issue);
  if (expected.test(input) && Number.isSafeInteger(Number(input))) return input;
  const path = hostedPath(input);
  const full = path?.match(/^\/(.+)\/-\/issues\/([1-9][0-9]*)$/);
  if (full?.[1] === project && Number.isSafeInteger(Number(full[2]))) return full[2];
  throw new GitLabScopeError('Use an issue number or a GitLab.com issue URL in the selected project.');
}
