import { expect, test } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import { Type } from '@sinclair/typebox';
import { withErrorType } from '../../src/index';
import { presentTool } from '../../src/presentation';
import { createGlabProjectReadTool } from '../../src/tools/glab-project-read';

const pi = { typebox: { Type } };
const ctx = { cwd: '/fixture-gitlab-project-read' };
const project = 'fixture/group/project';
const response = (value: unknown, status = 0, stderr = '') => ({
  stdout: JSON.stringify(value),
  stderr,
  code: status,
  killed: false,
});
const options = { expanded: false, isPartial: false };

test('merge request and pipeline details stay bound to literal project and record IDs', async () => {
  for (const [resource, endpoint, data] of [
    [
      'mr',
      'merge_requests',
      { iid: 15, title: 'Fix build', state: 'opened', web_url: 'https://gitlab.com/fixture/mr' },
    ],
    [
      'pipeline',
      'pipelines',
      { id: 15, ref: 'feature/fixture', status: 'success', web_url: 'https://gitlab.com/fixture/pipeline' },
    ],
  ] as const) {
    const calls: string[][] = [];
    const tool = presentTool(
      createGlabProjectReadTool(pi, resource, 'view', (cwd) => ({
        cwd,
        exec: async (_command, args) => {
          calls.push(args);
          return response({ ...data, nested: { access_token: 'fixture-private-value', marker: 'expanded-evidence' } });
        },
      })),
      presentation,
    );
    const input = { project, id: 15 };
    const result = await tool.execute('fixture', input, undefined, undefined, ctx);
    expect(calls).toEqual([['api', `projects/fixture%2Fgroup%2Fproject/${endpoint}/15`, '--hostname', 'gitlab.com']]);
    expect(result.details).toMatchObject({ host: 'gitlab.com', project, record: data });
    expect(JSON.stringify(result)).not.toContain('fixture-private-value');
    const preview = tool.presentation.result(result, options, input);
    expect(
      preview.sections.find((section) => section.kind === 'fields' && section.title?.endsWith('details')),
    ).toMatchObject({ values: { Host: 'gitlab.com', Project: project, URL: data.web_url } });
    expect(JSON.stringify(preview)).not.toContain('expanded-evidence');
    expect(JSON.stringify(tool.presentation.result(result, { ...options, expanded: true }, input))).toContain(
      'expanded-evidence',
    );
  }
});

test('bounded pagination keeps verified pages when a later page is throttled', async () => {
  const calls: string[][] = [];
  const records = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, status: 'success', ref: 'main' }));
  const tool = presentTool(
    createGlabProjectReadTool(pi, 'pipeline', 'list', (cwd) => ({
      cwd,
      exec: async (_command, args) => {
        calls.push(args);
        return args[1].endsWith('&page=1') ? response(records) : response([], 1, 'HTTP 429 Too Many Requests');
      },
    })),
    presentation,
  );
  const input = { project, limit: 180 };
  const result = await tool.execute('fixture', input, undefined, undefined, ctx);
  expect(calls.map((args) => args[1])).toEqual([
    'projects/fixture%2Fgroup%2Fproject/pipelines?per_page=100&page=1',
    'projects/fixture%2Fgroup%2Fproject/pipelines?per_page=100&page=2',
  ]);
  expect(result.details).toMatchObject({ records, limit: 180, partial: true, errorType: 'rate_limited' });
  const preview = tool.presentation.result(result, options, input);
  expect(preview.summary).toBe('Partial results');
  expect(preview.sections.find((section) => section.kind === 'table')).toMatchObject({ previewRows: 12 });
});

test('complete, empty and denied results preserve their status', async () => {
  const cases = [
    { reply: response([{ iid: 1, state: 'opened', title: 'Fixture' }]), want: { partial: false, possiblyMore: false } },
    { reply: response([]), want: { records: [], partial: false, possiblyMore: false } },
    { reply: response([], 1, 'HTTP 403 Forbidden'), want: { errorType: 'permission_denied' } },
  ];
  for (const { reply, want } of cases) {
    const tool = createGlabProjectReadTool(pi, 'mr', 'list', (cwd) => ({ cwd, exec: async () => reply }));
    expect((await tool.execute('fixture', { project }, undefined, undefined, ctx)).details).toMatchObject(want);
  }
});

test('unsupported project host is rejected before any glab call', async () => {
  let calls = 0;
  const tool = withErrorType(
    createGlabProjectReadTool(pi, 'pipeline', 'list', (cwd) => ({
      cwd,
      exec: async () => {
        calls++;
        return response([]);
      },
    })),
  );
  const result = await tool.execute('fixture', { project: 'https://fixture.invalid/a/b' }, undefined, undefined, ctx);
  expect(result.details).toMatchObject({ errorType: 'scope_error' });
  expect(calls).toBe(0);
});

test('cancellation after a page prevents further reads and rejects instead of returning partial success', async () => {
  const controller = new AbortController();
  let calls = 0;
  const tool = withErrorType(
    createGlabProjectReadTool(pi, 'pipeline', 'list', (cwd) => ({
      cwd,
      exec: async (_command, _args, options) => {
        expect(options?.signal).toBe(controller.signal);
        calls++;
        controller.abort();
        return response(Array.from({ length: 100 }, (_, index) => ({ id: index + 1 })));
      },
    })),
  );
  await expect(tool.execute('fixture', { project, limit: 120 }, controller.signal, undefined, ctx)).rejects.toThrow(
    'Command was cancelled',
  );
  expect(calls).toBe(1);
});
