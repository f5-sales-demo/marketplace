import { GitLabScopeError, gitLabHost } from './scope';

type ReadConfig = (args: string[]) => Promise<{ code: number; stdout: string }>;

export async function verifyGitLabTransport(read: ReadConfig): Promise<void> {
  const checks = [
    ['api_host', gitLabHost],
    ['api_protocol', 'https'],
    ['subfolder', ''],
  ] as const;
  const results = await Promise.all(checks.map(([key]) => read(['config', 'get', key, '--host', gitLabHost])));
  for (const [index, result] of results.entries()) {
    if (result.code !== 0) throw new Error('GitLab CLI configuration could not be read.');
    const value = result.stdout.trim().toLowerCase();
    if (value && value !== checks[index][1]) {
      throw new GitLabScopeError('The configured GitLab API endpoint must use https://gitlab.com.');
    }
  }
}
