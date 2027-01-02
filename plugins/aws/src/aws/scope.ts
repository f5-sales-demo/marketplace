import { scopeArgs } from './arguments';
import type { AwsExecApi } from './exec';
import { detectAwsError, parseAwsJsonOutput } from './exec';
import type { AwsIdentity } from './types';
import { REGION_PATTERN } from './types';

export interface AwsScope {
  profile?: string;
  region?: string;
}

export function selectedAwsScope(env = process.env): AwsScope {
  const profile = env.AWS_PROFILE || env.AWS_DEFAULT_PROFILE;
  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION;
  return { ...(profile ? { profile } : {}), ...(region ? { region } : {}) };
}

export async function configuredAwsRegion(
  api: AwsExecApi,
  explicit: AwsScope,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const region = explicit.region || selectedAwsScope().region;
  if (region) return region;
  const result = await api.exec('aws', ['configure', 'get', 'region', ...scopeArgs({ profile: explicit.profile })], {
    signal,
  });
  signal?.throwIfAborted();
  if (result.exitCode !== 0) return undefined;
  const configured = result.stdout.trim();
  return REGION_PATTERN.test(configured) ? configured : undefined;
}

export function decodeAwsIdentity(stdout: string): AwsIdentity {
  const raw = parseAwsJsonOutput<Record<string, unknown>>(stdout);
  const { Account, Arn, UserId } = raw ?? {};
  if (
    typeof Account !== 'string' ||
    !/^\d{12}$/.test(Account) ||
    typeof Arn !== 'string' ||
    !/^arn:[a-z0-9-]+:[a-z0-9-]+::\d{12}:[A-Za-z0-9_+=,.@:/-]+$/.test(Arn) ||
    Arn.split(':')[4] !== Account
  ) {
    throw new Error('AWS STS returned an invalid account or principal ARN.');
  }
  return { Account, Arn, UserId: typeof UserId === 'string' ? UserId : '' };
}

export async function readAwsIdentity(api: AwsExecApi, scope: AwsScope, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const result = await api.exec('aws', ['sts', 'get-caller-identity', ...scopeArgs(scope), '--output', 'json'], {
    signal,
  });
  signal?.throwIfAborted();
  if (result.exitCode !== 0) throw detectAwsError(result.stderr, result.exitCode);
  return decodeAwsIdentity(result.stdout);
}

export function awsScopeFlag(args: string[], flag: '--profile' | '--region'): string | undefined {
  let value: string | undefined;
  for (const [index, arg] of args.entries()) {
    if (arg === flag) value = args[index + 1];
    else if (arg.startsWith(`${flag}=`)) value = arg.slice(flag.length + 1);
  }
  return value;
}
