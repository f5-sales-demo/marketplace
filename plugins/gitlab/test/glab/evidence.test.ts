import { expect, test } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import { Type } from '@sinclair/typebox';
import { glabArgvEvidence, sanitizeGlabOutput } from '../../src/glab/evidence';
import { withErrorType } from '../../src/index';
import { presentTool } from '../../src/presentation';
import { createGlabExecTool } from '../../src/tools/glab-exec';

test('redacts inline, separate, header, nested, and plain output credentials', () => {
  const args = [
    'api',
    'user',
    '--private-token=private-inline-placeholder',
    '--password',
    'separate-fixture',
    '-H',
    'Authorization: Bearer header-secret-fixture',
    '-iHPrivate-Token: joined-secret-fixture',
  ];
  const { safe, secrets } = glabArgvEvidence(args);
  expect(safe).toEqual([
    'api',
    'user',
    '--private-token=[redacted]',
    '--password',
    '[redacted]',
    '-H',
    'Authorization: [redacted]',
    '-iHPrivate-Token: [redacted]',
  ]);
  expect(secrets).toEqual([
    'private-inline-placeholder',
    'separate-fixture',
    'header-secret-fixture',
    'joined-secret-fixture',
  ]);
  const safeOutput = sanitizeGlabOutput(
    JSON.stringify({ value: [{ nested: { password: 'nested-fixture', useful: 'domain output' } }] }),
    secrets,
  );
  expect(JSON.parse(safeOutput)).toEqual({ value: [{ nested: { password: '[redacted]', useful: 'domain output' } }] });
  const text = sanitizeGlabOutput(
    'private-inline-placeholder; password=placeholder-stdout; access_token: placeholder-stderr',
    secrets,
  );
  expect(text).toBe('[redacted]; password=[redacted]; access_token: [redacted]'); // Expected redaction placeholder.
  expect(sanitizeGlabOutput(text)).toEqual(text);
});

test('raw GitLab.com reads execute literal argv while model and UI get only safe evidence', async () => {
  const credential = 'echoed-placeholder';
  const args = ['api', 'projects/fixture%2Fgroup?search=literal%20%24%28%29', '-H', `PRIVATE-TOKEN: ${credential}`];
  const calls: string[][] = [];
  const tool = presentTool(
    withErrorType(
      createGlabExecTool({ typebox: { Type } }, (cwd) => ({
        cwd,
        exec: async (_command, argv) => {
          calls.push(argv);
          return {
            code: 0,
            killed: false,
            stdout: JSON.stringify({
              nested: { secret: 'nested-fixture', result: 'safe evidence' },
              trace: credential,
            }),
            stderr: `Echoed ${credential}\npassword=stderr-placeholder`,
          };
        },
      })),
    ),
    presentation,
  );
  const options = { expanded: true, isPartial: false };
  const response = await tool.execute('fixture', { args }, undefined, undefined, { cwd: '/tmp' });
  expect(JSON.parse(response.details?.fullOutput ?? '{}')).toEqual({
    nested: { secret: '[redacted]', result: 'safe evidence' },
    trace: '[redacted]',
  });
  expect(calls).toEqual([[...args, '--hostname', 'gitlab.com']]);
  const evidence = JSON.stringify([
    response,
    tool.presentation.call({ args }, options),
    tool.presentation.result(response, options, { args }),
  ]);
  for (const privateValue of [credential, 'nested-fixture', 'stderr-placeholder'])
    expect(evidence).not.toContain(privateValue);
  expect(evidence).toContain('safe evidence');
  expect(evidence).toContain('gitlab.com');
});

test('raw unsupported hosts are rejected before any glab call', async () => {
  let calls = 0;
  const tool = withErrorType(
    createGlabExecTool({ typebox: { Type } }, (cwd) => ({
      cwd,
      exec: async () => {
        calls++;
        return { code: 0, killed: false, stdout: '{}', stderr: '' };
      },
    })),
  );
  for (const args of [
    ['api', 'user', '--hostname', 'fixture.invalid'],
    ['issue', 'list', '--repo=https://fixture.invalid/a/b'],
    ['mr', 'view', 'https://fixture.invalid/a/b/-/merge_requests/1'],
  ]) {
    expect((await tool.execute('fixture', { args }, undefined, undefined, { cwd: '/tmp' })).details).toMatchObject({
      errorType: 'scope_error',
    });
  }
  expect(calls).toBe(0);
});
