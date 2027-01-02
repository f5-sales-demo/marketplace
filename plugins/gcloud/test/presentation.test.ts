import { expect, test } from 'bun:test';
import { presentation } from '@f5-sales-demo/xcsh/presentation';
import * as typebox from '@sinclair/typebox';
import { execGcloudJson } from '../src/gcloud/exec';
import { presentTool } from '../src/presentation';

function sections<T>(value: { sections?: readonly T[] }): readonly T[] {
  if (!value.sections) throw new Error('Expected presentation sections');
  return value.sections;
}
const options = { expanded: false, isPartial: false };
const result = (details: unknown, text = 'SYNTHETIC_CLI_MARKER') => ({ content: [{ type: 'text', text }], details });
test('project previews declare twelve rows, exact JSON argv and one expanded evidence copy', () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({
    projectId: ['example-project', String(i)].join('-'),
    name: '',
    projectNumber: String(i),
    lifecycleState: 'ACTIVE',
  }));
  const tool = presentTool({ name: 'gcloud_projects_list' }, presentation);
  const args = { filter: 'name="Example $literal"', limit: 13 };
  const view = tool.presentation.result(result({ projects: rows }), options, args);
  expect(sections(view).find((s) => s.kind === 'table')).toMatchObject({ previewRows: 12, rows });
  expect(sections(view).find((s) => s.kind === 'code')?.argv).toEqual([
    'gcloud',
    'projects',
    'list',
    '--filter=name="Example $literal"',
    '--limit=13',
    '--format=json',
  ]);
  const expanded = tool.presentation.result(result({ projects: rows }), { ...options, expanded: true }, args);
  expect(expanded.expandedEvidence).toBe('provided');
  expect(JSON.stringify(expanded).match(/example-project-12/g)).toHaveLength(1);
});
test('config identity keeps every field, empty strings, zero and false', () => {
  const values = { project: '', account: '', region: 'unknown', zone: '', zero: 0, enabled: false };
  const view = presentTool({ name: 'gcloud_config_list' }, presentation).presentation.result(
    result({ config: values }),
    options,
    {},
  );
  expect(sections(view).find((s) => s.kind === 'fields' && s.title === 'Configuration identity')).toMatchObject({
    values,
    previewFields: 'all',
  });
});
test('malformed and opaque results keep automatic evidence and literal guidance', () => {
  for (const name of ['gcloud_projects_list', 'gcp_ce_plan', 'gcp_ce_inventory', 'gcloud_exec']) {
    const view = presentTool({ name }, presentation).presentation.result(
      result(
        { projects: [null], plan: { wrong: true }, fullOutput: 'opaque' },
        'Run exactly: xcsh plugin setup gcloud',
      ),
      options,
      {},
    );
    expect(view.expandedEvidence).not.toBe('provided');
    expect(JSON.stringify(view)).toContain('Run exactly: xcsh plugin setup gcloud');
  }
});
test('JSON helper preserves projected JSON and rejects non-JSON formats before execution', async () => {
  const calls: string[][] = [];
  const api = {
    exec: async (_command: string, args: string[]) => {
      calls.push(args);
      return { stdout: '[]', stderr: '', exitCode: 0 };
    },
  };
  const args = ['compute', 'instances', 'list', '--format=json(id,name,zone,status,labels)'];
  await execGcloudJson(api, args);
  expect(calls[0]).toEqual(args);
  await expect(execGcloudJson(api, ['projects', 'list', '--format=csv'])).rejects.toThrow('JSON');
  expect(calls).toHaveLength(1);
});
test('discovery summarizes counts and units; unavailable plans retain false and prerequisites', () => {
  const discovery = {
    schemaVersion: 1,
    project: 'synthetic',
    region: 'us-central1',
    billingEnabled: false,
    images: [],
    machineTypes: [{ name: 'synthetic', zone: 'us-central1-a', guestCpus: 0, memoryMb: 0 }],
    enabledApis: [],
    quotas: [{ metric: 'CPUS', limit: 0, usage: 0 }],
    checks: { iam: 'unknown' },
    receipts: [],
  };
  const view = presentTool({ name: 'gcp_compute_discover' }, presentation).presentation.result(
    result({ discovery }),
    options,
    {},
  );
  expect(sections(view).find((s) => s.title === 'Compute readiness')).toMatchObject({
    previewFields: 'all',
    values: { 'Billing enabled': false, Images: 0, 'Machine types': 1, IAM: 'unknown' },
  });
  expect(sections(view).find((s) => s.title === 'Machine types')).toMatchObject({
    columns: expect.arrayContaining([{ key: 'memoryMb', label: 'Memory (MB)' }]),
  });
  const plan = {
    schemaVersion: 1,
    planHash: 'synthetic-hash',
    executable: false,
    approval: 'not-requested',
    unavailable: ['synthetic prerequisite'],
    actions: [],
    intent: { diskGiB: 0 },
    engine: 'native',
  };
  const planned = presentTool({ name: 'gcp_ce_plan' }, presentation).presentation.result(
    result({ availability: 'unavailable', plan }),
    options,
    {},
  );
  expect(sections(planned).find((s) => s.title === 'Customer Edge readiness plan')).toMatchObject({
    values: { Executable: false, 'Disk (GiB)': 0, Prerequisites: ['synthetic prerequisite'] },
  });
});
test('typed previews equal executed argv including help whitespace and literal filters', async () => {
  const typebox = await import('@sinclair/typebox');
  const { createGcloudProjectsListTool } = await import('../src/tools/gcloud-projects-list');
  const { createGcloudComputeInstancesListTool } = await import('../src/tools/gcloud-compute-instances-list');
  const { createGcloudStorageBucketsListTool } = await import('../src/tools/gcloud-storage-buckets-list');
  const { createGcloudHelpTool } = await import('../src/tools/gcloud-help');
  const calls: string[][] = [];
  const api = () => ({
    exec: async (_cmd: string, args: string[]) => {
      calls.push(args);
      return { stdout: '[]', stderr: '', exitCode: 0 };
    },
  });
  const cases = [
    [createGcloudProjectsListTool({ typebox }, api), { filter: 'name="$literal"', limit: 1 }],
    [createGcloudComputeInstancesListTool({ typebox }, api), { zone: 'us-central1-a', limit: 2 }],
    [createGcloudStorageBucketsListTool({ typebox }, api), { filter: 'location=US' }],
    [createGcloudHelpTool({ typebox }, api), { command_path: ' compute  instances ' }],
  ] as const;
  for (const [tool, input] of cases) {
    await tool.execute('synthetic', input as never, undefined, undefined, { cwd: '/synthetic' });
    const executed = calls.at(-1);
    if (!executed) throw new Error('Expected typed command execution');
    expect(
      presentTool(tool, presentation)
        .presentation.call(input, options)
        .sections?.find((s) => s.kind === 'code')?.argv,
    ).toEqual(['gcloud', ...executed]);
  }
});
for (const shell of ['bash', 'zsh']) {
  (Bun.which(shell) ? test : test.skip)(`literal argv reconstructs in ${shell}`, async () => {
    const { execFileSync } = await import('node:child_process');
    const args = ['', "quote'", '$literal', '`literal`', '|', ';', '☁', 'line\nbreak'];
    const command = presentation.command(['synthetic_harmless', ...args]).text;
    const bytes = execFileSync(shell, ['-c', `synthetic_harmless() { printf '%s\\0' "$@"; }; ${command}`]);
    expect(bytes.toString().split('\0').slice(0, -1)).toEqual(args);
  });
}
test('generic execution retains classified authentication corrective guidance', async () => {
  const typebox = await import('@sinclair/typebox');
  const { createGcloudExecTool } = await import('../src/tools/gcloud-exec');
  const tool = createGcloudExecTool({ typebox }, () => ({
    exec: async () => ({ stdout: '', stderr: 'invalid_grant: synthetic expired session', exitCode: 1 }),
  }));
  const outcome = await tool.execute('synthetic', { args: ['projects', 'list'] }, undefined, undefined, {
    cwd: '/synthetic',
  });
  expect(outcome.isError).toBe(true);
  expect(outcome.details?.errorType).toBe('session_expired');
  expect(outcome.content[0].text).toContain('Run: xcsh plugin setup gcloud');
});

test.each(['[{"name":"last-row"}]', 'leading line\nlast-row'])(
  'CLI expansion uses retained output and metadata without repeating the preview',
  (fullOutput) => {
    const tool = presentTool({ name: 'gcloud_exec' }, presentation);
    const view = tool.presentation.result(
      {
        content: [{ type: 'text', text: 'model-only-preview' }],
        details: { fullOutput, modelPreviewTruncated: true, receipt: 'run-receipt' },
      },
      { expanded: true, isPartial: false },
      { args: ['version'] },
    );
    expect(view.expandedEvidence).toBe('provided');
    expect(view.warnings?.join(' ')).toContain('Model preview was truncated');
    const evidence = JSON.stringify(view.sections);
    expect(evidence.match(/last-row/g)).toHaveLength(1);
    expect(evidence).toContain('run-receipt');
    expect(evidence).not.toContain('model-only-preview');
  },
);

test('raw command and expanded inputs hide inline and separate credential values', () => {
  const tool = presentTool({ name: 'gcloud_exec' }, presentation);
  const inline = 'fixture-inline';
  const separate = 'fixture-separate';
  const input = {
    args: ['projects', 'describe', 'sample-project', ['--client-secret', inline].join('='), '--trace-token', separate],
  };
  for (const expanded of [true, false]) {
    const view = JSON.stringify(tool.presentation.call(input, { expanded, isPartial: false }));
    expect(view).toContain('[redacted]');
    expect(view).not.toContain(inline);
    expect(view).not.toContain(separate);
  }
});

test('raw execution sanitizes nested stdout, diagnostics and a failed partial result before presentation', async () => {
  const { createGcloudExecTool } = await import('../src/tools/gcloud-exec');
  const secretValue = 'fixture-hidden';
  const input = {
    args: ['projects', 'describe', 'sample-project', '--project=sample-project', '--client-secret', secretValue],
  };
  for (const exitCode of [0, 1]) {
    const tool = createGcloudExecTool({ typebox }, () => ({
      exec: async () => ({
        stdout: JSON.stringify({ projectId: 'sample-project', nested: [{ refresh_token: secretValue }] }),
        stderr: [exitCode ? 'HTTP 429' : 'Warning', 'response', secretValue].join(' '),
        exitCode,
      }),
    }));
    const output = await tool.execute('id', input, undefined, undefined, { cwd: '/tmp' });
    const outcome = JSON.stringify(output);
    expect(outcome).not.toContain(secretValue);
    expect(output.details?.fullOutput).toContain('sample-project');
    expect(output.details?.stderr).toContain('[redacted]');
    if (exitCode) expect(output.details?.errorType).toBe('rate_limited');
    const view = JSON.stringify(
      presentTool(tool, presentation).presentation.result(
        output,
        { expanded: true, isPartial: Boolean(exitCode) },
        input,
      ),
    );
    expect(view).not.toContain(secretValue);
    expect(view).toContain('sample-project');
    expect(view).toContain('CLI diagnostics');
    if (exitCode) expect(view).toContain('Partial result');
  }
});

test('compute and storage retain explicit project scope and literal filters', async () => {
  const { createGcloudComputeInstancesListTool } = await import('../src/tools/gcloud-compute-instances-list');
  const { createGcloudStorageBucketsListTool } = await import('../src/tools/gcloud-storage-buckets-list');
  const filter = 'name=("sample-*"); $literal';
  for (const create of [createGcloudComputeInstancesListTool, createGcloudStorageBucketsListTool]) {
    const input = { project: 'sample-project', filter };
    let observed: string[] | undefined;
    const tool = create({ typebox }, () => ({
      exec: async (_command, args) => {
        observed = args;
        return { stdout: '[]', stderr: '', exitCode: 0 };
      },
    }));
    const outcome = await tool.execute('id', input, undefined, undefined, { cwd: '/tmp' });
    expect(observed).toContain('--project=sample-project');
    expect(observed).toContain(`--filter=${filter}`);
    expect(outcome.content[0].text).toContain('sample-project');
    const view = JSON.stringify(
      presentTool(tool, presentation).presentation.result(outcome, { expanded: false, isPartial: false }, input),
    );
    expect(view).toContain('No matching results');
    expect(view).toContain('sample-project');
  }
});

test('raw and typed execution stop on cancellation, with no request for a cancelled tool', async () => {
  const { createGcloudExecTool } = await import('../src/tools/gcloud-exec');
  const { createGcloudProjectsListTool } = await import('../src/tools/gcloud-projects-list');
  const error = new Error('fixture cancelled');
  const controller = new AbortController();
  let calls = 0;
  const api = () => ({
    exec: async () => {
      calls++;
      controller.abort(error);
      return { stdout: '[]', stderr: '', exitCode: 0 };
    },
  });
  const raw = createGcloudExecTool({ typebox }, api);
  const projects = createGcloudProjectsListTool({ typebox }, api);
  await expect(
    raw.execute('id', { args: ['projects', 'list'] }, controller.signal, undefined, { cwd: '/tmp' }),
  ).rejects.toBe(error);
  await expect(projects.execute('id', {}, controller.signal, undefined, { cwd: '/tmp' })).rejects.toBe(error);
  expect(calls).toBe(1);
});
