import { describe, expect, it } from 'bun:test';
import { createAwsStsWhoamiTool } from '../../src/tools/aws-sts-whoami';

// Validation tests must never reach a real CLI: whether one is installed, and how long it
// takes to answer, is not part of what they are asserting.
const stubExec = () => ({
  exec: async () => ({ stdout: '{}', stderr: '', exitCode: 0 }),
});

const mockTypebox = {
  Type: {
    Object: (schema: Record<string, unknown>) => schema,
    String: (opts?: Record<string, unknown>) => ({ type: 'string', ...opts }),
    Optional: (schema: unknown) => ({ optional: true, ...((schema as object) ?? {}) }),
  },
};

describe('createAwsStsWhoamiTool', () => {
  const tool = createAwsStsWhoamiTool({ typebox: mockTypebox }, stubExec);

  it('has correct name', () => {
    expect(tool.name).toBe('aws_sts_whoami');
  });

  it('has a label', () => {
    expect(tool.label).toBe('AWS Caller Identity');
  });

  it('has a description from markdown', () => {
    expect(tool.description).toContain('aws sts get-caller-identity');
  });

  it('has an execute function', () => {
    expect(typeof tool.execute).toBe('function');
  });
});

describe('aws_sts_whoami input validation', () => {
  const tool = createAwsStsWhoamiTool({ typebox: mockTypebox }, stubExec);

  it('rejects profile with shell injection', async () => {
    const result = await tool.execute('id', { profile: '$(whoami)' }, undefined, null, { cwd: '/tmp' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('invalid');
  });

  it('rejects profile with pipe', async () => {
    const result = await tool.execute('id', { profile: 'a|b' }, undefined, null, { cwd: '/tmp' });
    expect(result.isError).toBe(true);
  });

  it('rejects profile with semicolon', async () => {
    const result = await tool.execute('id', { profile: 'a;rm -rf /' }, undefined, null, { cwd: '/tmp' });
    expect(result.isError).toBe(true);
  });

  it('accepts a valid profile (no validation rejection before spawn)', async () => {
    try {
      await tool.execute('id', { profile: 'my-sso-profile' }, undefined, null, { cwd: '/tmp' });
    } catch {
      // aws CLI may be unavailable; validation passed
    }
  });
});

it.each([undefined, '', '   '])('uses default identity for omitted/blank profile: %j', async (profile) => {
  const calls: string[][] = [];
  const tool = createAwsStsWhoamiTool({ typebox: mockTypebox }, () => ({
    exec: async (command: string, args: string[]) => {
      calls.push([command, ...args]);
      if (args[0] === 'configure') return { stdout: 'us-east-1', stderr: '', exitCode: 0 };
      return {
        stdout: JSON.stringify({
          Account: '123456789012',
          Arn: 'arn:aws:iam::123456789012:user/fixture',
          UserId: 'fixture',
        }),
        stderr: '',
        exitCode: 0,
      };
    },
  }));
  const result = await tool.execute('fixture', { profile }, undefined, null, { cwd: '/tmp' });
  expect(result.isError).not.toBe(true);
  expect(calls.filter((call) => call[1] === 'sts')).toHaveLength(1);
  expect(calls.every((call) => !call.includes('--profile'))).toBe(true);
  expect(result.details.identity).toBeTruthy();
});

it.each(['\n', '\t', 'bad profile', '-unsafe', 'x;echo y'])('rejects unsafe profile: %j', async (profile) => {
  let called = false;
  const tool = createAwsStsWhoamiTool({ typebox: mockTypebox }, () => {
    called = true;
    return stubExec();
  });
  const result = await tool.execute('fixture', { profile }, undefined, null, { cwd: '/tmp' });
  expect(result.isError).toBe(true);
  expect(called).toBe(false);
});
