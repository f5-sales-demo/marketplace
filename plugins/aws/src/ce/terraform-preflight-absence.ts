import type { AwsExecApi } from '../aws/exec';
import { verifyAwsCePlan } from './artifacts';
import { scopedAwsApi } from './scoped-exec';
import { siteBindings } from './topology';
import type { AwsCePlan } from './types';

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Malformed preflight absence evidence');
  return value as Record<string, unknown>;
};

/** Complete owner inventories for a rejected preflight. This is not a Terraform empty-state proof. */
export async function collectAwsTerraformPreflightAbsence(base: AwsCePlan, raw: AwsExecApi, signal?: AbortSignal) {
  const plan = structuredClone(base);
  verifyAwsCePlan(plan);
  if (plan.engine !== 'terraform' || plan.intent.operation !== 'deploy')
    throw Error('Preflight absence requires a Terraform deployment plan');
  const binding = {
    schemaVersion: 1 as const,
    source: 'authenticated-preflight-owner-inventories' as const,
    owner: siteBindings(plan)[0].binding.owner,
    sourcePlanSha256: plan.planSha256,
    startedAt: new Date().toISOString(),
  };
  const api = scopedAwsApi(raw, plan.intent.awsProfile, signal);
  const sources: string[] = [];
  const request = async (service: string, operation: string, args: Record<string, unknown>) => {
    signal?.throwIfAborted();
    const response = await api.exec('aws', [
      service,
      operation,
      '--cli-input-json',
      JSON.stringify(args),
      '--region',
      plan.region,
      '--output',
      'json',
      '--no-paginate',
    ]);
    signal?.throwIfAborted();
    if (response.exitCode !== 0) throw Error('Preflight absence query unavailable');
    const value = object(JSON.parse(response.stdout));
    sources.push(`${service}:${operation}`);
    return value;
  };
  const pages = async (
    service: string,
    operation: string,
    field: string,
    tokenField: string,
    args: Record<string, unknown>,
  ) => {
    const rows: Record<string, unknown>[] = [],
      tokens = new Set<string>();
    let token: string | undefined;
    for (let page = 0; page < 100; page++) {
      const value = await request(service, operation, { ...args, ...(token ? { [tokenField]: token } : {}) });
      if (
        ['NextToken', 'PaginationToken', 'NextMarker', 'nextToken', 'Marker'].some(
          (key) => key !== tokenField && value[key] !== undefined,
        )
      )
        throw Error('Unsupported preflight pagination');
      if (!Array.isArray(value[field])) throw Error('Missing preflight absence collection');
      rows.push(...(value[field] as unknown[]).map(object));
      if (rows.length > 10000) throw Error('Preflight inventory exceeds bound');
      const next = value[tokenField];
      if (next === undefined || next === null || (tokenField === 'PaginationToken' && next === '')) return rows;
      if (typeof next !== 'string' || !next || next.length > 4096 || tokens.has(next))
        throw Error('Incomplete preflight absence pagination');
      tokens.add(next);
      token = next;
    }
    throw Error('Incomplete preflight absence pagination');
  };
  try {
    const identity = await request('sts', 'get-caller-identity', {});
    if (
      identity.Account !== plan.accountId ||
      typeof identity.Arn !== 'string' ||
      !identity.Arn.startsWith(`arn:${plan.partition}:`) ||
      identity.Arn.split(':')[4] !== plan.accountId
    )
      throw Error('Preflight absence authenticated identity differs');
    const tags = await pages('ec2', 'describe-tags', 'Tags', 'NextToken', {
      Filters: [
        { Name: 'key', Values: ['xcsh-deployment-id'] },
        { Name: 'value', Values: [plan.deploymentName] },
      ],
    });
    const seen = new Set<string>();
    for (const row of tags) {
      if (
        row.Key !== 'xcsh-deployment-id' ||
        row.Value !== plan.deploymentName ||
        typeof row.ResourceId !== 'string' ||
        !row.ResourceId ||
        seen.has(row.ResourceId)
      )
        throw Error('Substituted or duplicate preflight owner tag');
      seen.add(row.ResourceId);
    }
    const mappings = await pages(
      'resourcegroupstaggingapi',
      'get-resources',
      'ResourceTagMappingList',
      'PaginationToken',
      { TagFilters: [{ Key: 'xcsh-deployment-id', Values: [plan.deploymentName] }] },
    );
    const arns = new Set<string>();
    for (const row of mappings) {
      if (
        typeof row.ResourceARN !== 'string' ||
        arns.has(row.ResourceARN) ||
        !row.ResourceARN.startsWith(`arn:${plan.partition}:`) ||
        row.ResourceARN.split(':')[3] !== plan.region ||
        row.ResourceARN.split(':')[4] !== plan.accountId ||
        !Array.isArray(row.Tags)
      )
        throw Error('Foreign or duplicate preflight tagged resource');
      arns.add(row.ResourceARN);
      const values = (row.Tags as unknown[]).map(object);
      if (
        values.some((tag) => typeof tag.Key !== 'string' || typeof tag.Value !== 'string') ||
        new Set(values.map((tag) => tag.Key)).size !== values.length ||
        values.filter((tag) => tag.Key === 'xcsh-deployment-id' && tag.Value === plan.deploymentName).length !== 1
      )
        throw Error('Malformed preflight ownership tags');
    }
    return {
      ...binding,
      status: tags.length || mappings.length ? ('pending' as const) : ('absent' as const),
      sources,
      observedAt: new Date().toISOString(),
    };
  } catch (error) {
    signal?.throwIfAborted();
    return {
      ...binding,
      status: 'unknown' as const,
      sources,
      observedAt: new Date().toISOString(),
      reason: error instanceof Error ? error.name : 'invalid-evidence',
    };
  }
}
