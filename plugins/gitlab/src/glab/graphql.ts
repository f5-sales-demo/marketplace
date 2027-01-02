import type { GlabExecApi } from './exec';
import { execGlabJson } from './exec';
import { gitLabHost } from './scope';
import type { GraphQLIssueNode, GraphQLSearchResponse } from './types';

export function buildSearchQuery(includeState: boolean): string {
  const stateVar = includeState ? ', $state: IssuableState' : '';
  const stateArg = includeState ? ', state: $state' : '';
  return `
query SearchIssues($projectPath: ID!, $search: String!, $first: Int!${stateVar}) {
  project(fullPath: $projectPath) {
    issues(search: $search, first: $first${stateArg}) {
      nodes {
        iid
        title
        state
        labels { nodes { title } }
        assignees { nodes { username } }
        updatedAt
        notes(first: 20) {
          nodes {
            body
            author { username }
            createdAt
          }
        }
      }
    }
  }
}`.trim();
}

export function graphqlSearchArgs(project: string, search: string, limit: number, state?: string): string[] {
  const includeState = Boolean(state && state !== 'all');
  const args = [
    'api',
    'graphql',
    '--hostname',
    gitLabHost,
    '-f',
    `query=${buildSearchQuery(includeState)}`,
    '-f',
    `projectPath=${project}`,
    '-f',
    `search=${search}`,
    '-F',
    `first=${limit}`,
  ];
  if (includeState) args.push('-f', `state=${state === 'closed' ? 'closed' : 'opened'}`);
  return args;
}

export async function executeGraphQL(
  api: GlabExecApi,
  args: string[],
  signal?: AbortSignal,
): Promise<{ nodes: GraphQLIssueNode[]; partial: boolean }> {
  const response = await execGlabJson<GraphQLSearchResponse>(api, args, signal);
  const nodes = response?.data?.project?.issues?.nodes;
  if (!Array.isArray(nodes)) throw new Error('GitLab GraphQL did not return project issues.');
  return { nodes, partial: Boolean(response.errors?.length) };
}
