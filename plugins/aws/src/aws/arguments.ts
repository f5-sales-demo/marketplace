import type { AwsScope } from './scope';

export function scopeArgs({ profile, region }: AwsScope): string[] {
  return [...(profile ? ['--profile', profile] : []), ...(region ? ['--region', region] : [])];
}

/** Pure argv builders shared by execution and command presentation. */
export const normalizeProfile = (profile?: string) =>
  profile !== undefined && /^ *$/.test(profile) ? undefined : profile;
export const jsonArgs = (args: readonly string[]) => [...args, '--output', 'json'];
export function identityArgs(profile?: string, region?: string): string[] {
  return ['sts', 'get-caller-identity', ...scopeArgs({ profile: normalizeProfile(profile), region })];
}
export function instanceArgs(params: AwsScope & { instanceIds?: string[]; filters?: string[] }): string[] {
  return [
    'ec2',
    'describe-instances',
    ...scopeArgs(params),
    ...(params.instanceIds?.length ? ['--instance-ids', ...params.instanceIds] : []),
    ...(params.filters?.length ? ['--filters', ...params.filters] : []),
  ];
}
export const s3Args = (target?: string, scope: AwsScope = {}) => [
  ...(target ? ['s3', 'ls', target] : ['s3api', 'list-buckets']),
  ...scopeArgs(scope),
];
export const helpArgs = (path?: string) => [...(path?.trim().split(' ').filter(Boolean) ?? []), 'help'];
