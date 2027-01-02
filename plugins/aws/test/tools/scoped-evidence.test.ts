import { expect, it } from 'bun:test';
import { Type } from '@sinclair/typebox';
import { awsArgvEvidence, sanitizeAwsOutput } from '../../src/aws/evidence';
import type { AwsExecApi } from '../../src/aws/exec';
import { createAwsEc2DescribeInstancesTool } from '../../src/tools/aws-ec2-describe-instances';
import { createAwsExecTool } from '../../src/tools/aws-exec';
import { createAwsS3LsTool } from '../../src/tools/aws-s3-ls';

const mockPi = { typebox: { Type } };
const cwd = '/tmp';
const account = '123456789012';
const principal = JSON.stringify({ Account: account, Arn: 'arn:aws:iam::123456789012:user/fixture' });

it('typed EC2 and S3 verify the same explicit profile and region used to obtain their scoped evidence', async () => {
  const calls: string[][] = [];
  const api: AwsExecApi = {
    async exec(_command, args) {
      calls.push(args);
      const stdout =
        args[0] === 'sts'
          ? principal
          : args[0] === 'ec2'
            ? '{"Reservations":[],"NextToken":"continue-fixture"}'
            : '{"Buckets":[{"Name":"fixture-bucket","CreationDate":"2026-01-01"}]}';
      return { stdout, stderr: '', exitCode: 0 };
    },
  };
  const scope = { profile: 'fixture-profile', region: 'us-gov-west-1' };
  const ec2 = await createAwsEc2DescribeInstancesTool(mockPi, () => api).execute('id', scope, undefined, undefined, {
    cwd,
  });
  const s3 = await createAwsS3LsTool(mockPi, () => api).execute('id', scope, undefined, undefined, { cwd });
  expect(calls).toEqual([
    ['sts', 'get-caller-identity', '--profile', scope.profile, '--region', scope.region, '--output', 'json'],
    ['ec2', 'describe-instances', '--profile', scope.profile, '--region', scope.region, '--output', 'json'],
    ['sts', 'get-caller-identity', '--profile', scope.profile, '--region', scope.region, '--output', 'json'],
    ['s3api', 'list-buckets', '--profile', scope.profile, '--region', scope.region, '--output', 'json'],
  ]);
  expect(ec2.details).toMatchObject({ scope: { ...scope, accountId: account }, partial: true, instances: [] });
  expect(s3.details).toMatchObject({
    scope: { ...scope, accountId: account },
    partial: false,
    buckets: [{ name: 'fixture-bucket' }],
  });
  expect(ec2.content[0].text).toContain('No instances found');
  expect(s3.content[0].text).toContain('fixture-bucket');
});

it('raw execution preserves literal input and renders sanitized partial stdout, stderr, and argv', async () => {
  const values = ['fixture-private-one', 'fixture-private-two'];
  const args = [
    'ec2',
    'describe-instances',
    '--client-secret',
    values[0],
    `--session-token=${values[1]}`,
    '--profile=fixture-profile',
    '--region',
    'ca-central-1',
    '--query',
    'Reservations[] | length(@) && `0`',
  ];
  const tool = createAwsExecTool(mockPi, () => ({
    async exec(_command, argv) {
      if (argv[0] === 'sts') return { stdout: principal, stderr: '', exitCode: 0 };
      expect(argv).toEqual([...args, '--output', 'json']);
      return {
        stdout: JSON.stringify({ nested: [{ SessionToken: 'fixture-private-three', rows: 0 }], echo: values[0] }),
        stderr: `RequestLimitExceeded\nA diagnostic echoed ${values[1]}`,
        exitCode: 255,
      };
    },
  }));
  const result = await tool.execute('id', { args }, undefined, undefined, { cwd });
  expect(result.isError).toBe(true);
  expect(result.details).toMatchObject({
    errorType: 'throttled',
    scope: { accountId: account, profile: 'fixture-profile', region: 'ca-central-1' },
  });
  expect(JSON.parse(result.details.fullOutput ?? '')).toEqual({
    nested: [{ SessionToken: '[redacted]', rows: 0 }],
    echo: '[redacted]',
  });
  expect(result.details.stderr).toContain('RequestLimitExceeded');
  expect(result.details.command).toContain('--session-token=[redacted]');
  expect(JSON.stringify(result)).not.toMatch(/fixture-private-(one|two|three)/);
});

it('cancellation prevents a scoped read after the identity probe is interrupted', async () => {
  const calls: string[][] = [];
  const controller = new AbortController();
  const reason = new Error('fixture cancelled');
  const api: AwsExecApi = {
    async exec(_cmd, args, options) {
      expect(options?.signal).toBe(controller.signal);
      calls.push(args);
      controller.abort(reason);
      return { stdout: principal, stderr: '', exitCode: 0 };
    },
  };
  const tool = createAwsS3LsTool(mockPi, () => api);
  await expect(tool.execute('id', { region: 'ca-central-1' }, controller.signal, undefined, { cwd })).rejects.toBe(
    reason,
  );
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[0]).toBe('sts');
});

it('sanitizes provider signature material and AWS JSON without corrupting adjacent fields', () => {
  expect(awsArgvEvidence(['--access-key-id', 'fixture-key', '--secret-access-key=fixture-key2']).command).toEqual([
    '--access-key-id',
    '[redacted]',
    '--secret-access-key=[redacted]',
  ]);
  const authorization = ['Authorization: AWS4-HMAC-SHA256', 'Credential=fixture-key,', 'Signature=fixture-sig'].join(
    ' ',
  );
  expect(sanitizeAwsOutput(authorization)).not.toMatch(/fixture-key|fixture-sig/);
  expect(JSON.parse(sanitizeAwsOutput('{"PrivateKeyMaterial":"fixture","Count":0}'))).toEqual({
    PrivateKeyMaterial: '[redacted]',
    Count: 0,
  });
});
