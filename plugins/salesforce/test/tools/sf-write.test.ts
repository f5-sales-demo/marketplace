import { describe, expect, it } from 'bun:test';
import { Type } from '@sinclair/typebox';
import type { SfExecApi } from '../../src/sf/exec';
import { createSfWriteTools } from '../../src/tools/sf-write';
import { initTheme, plain, registered } from '../shared-runtime';

const org = 'fixture';
const username = 'user@example.test';
const id = '500000000000001AAA';
const marker = 'private-value-6718';
const timestamp = '2026-12-01T00:00:00.000+0000';
const json = (result: unknown, exitCode = 0) => ({
  stdout: JSON.stringify({ status: exitCode, result }),
  stderr: '',
  exitCode,
});

function fixture(object = 'Case') {
  const actions: { args: string[]; stdin?: string }[] = [];
  const state = {
    aliasReads: 0,
    changeOrg: false,
    timestamps: [timestamp, timestamp],
    objectAllowed: true,
    fieldAllowed: true,
    nillable: true,
    status: 201,
    response: { id, success: true } as unknown,
    malformed: false,
    abortAfterDispatch: false,
    interactive: true,
    reads: 0,
    supportsJson: true,
  };
  const cancel = new AbortController();
  const api: SfExecApi = {
    async exec(_command, args, options?: { signal?: AbortSignal; stdin?: string }) {
      state.reads++;
      if (args.includes('--help'))
        return { stdout: state.supportsJson ? '  --json   Format output as json.' : '', stderr: '', exitCode: 0 };
      const target = args[args.indexOf('--target-org') + 1];
      if (args[0] === 'org') {
        if (target === org) state.aliasReads++;
        return json({
          id: state.changeOrg && state.aliasReads > 1 ? '00D000000000002AAA' : '00D000000000001AAA',
          username,
          instanceUrl: 'https://fixture.example.test',
        });
      }
      expect(target).toBe(username);
      if (args[0] === 'data') {
        if (args.join(' ').includes('FROM User ')) return json({ done: true, records: [{ Id: '005000000000001AAA' }] });
        return json({ done: true, records: [{ Id: id, LastModifiedDate: state.timestamps.shift() }] });
      }
      if (args[0] === 'sobject') {
        return json({
          name: object,
          createable: state.objectAllowed, // codespell:ignore createable
          updateable: state.objectAllowed,
          fields: ['Subject', 'Count__c', 'Flag__c', 'Nullable__c', 'Other__c'].map((name) => ({
            name,
            createable: state.fieldAllowed, // codespell:ignore createable
            updateable: state.fieldAllowed,
            nillable: state.nillable,
          })),
        });
      }
      actions.push({ args, stdin: options?.stdin });
      if (state.abortAfterDispatch) cancel.abort();
      return state.malformed
        ? { stdout: marker, stderr: marker, exitCode: 0 }
        : json({ statusCode: state.status, body: state.response }, state.status >= 400 ? 1 : 0);
    },
  };
  const prompts: string[] = [];
  const ctx = {
    cwd: '/tmp',
    hasUI: true,
    ui: {
      async confirm(_title: string, message: string, options?: { initialIndex?: number }) {
        expect(options?.initialIndex).toBe(0);
        prompts.push(message);
        return true;
      },
    },
  };
  const writes = createSfWriteTools(
    { typebox: { Type } },
    () => api,
    () => state.interactive,
  );
  const fields = [
    { name: 'Subject', value: '' },
    { name: 'Count__c', value: 0 },
    { name: 'Flag__c', value: false },
    { name: 'Nullable__c', value: null },
    { name: 'Other__c', value: marker },
  ];
  const params = { target_org: org, sobject: object, fields };
  return {
    actions,
    state,
    prompts,
    cancel,
    ctx,
    writes,
    params,
    create: () => writes.create.execute('create', params, cancel.signal, undefined, ctx),
    update: () => writes.update.execute('update', { ...params, record_id: id }, cancel.signal, undefined, ctx),
  };
}

describe('confirmed Salesforce record writes', () => {
  for (const object of ['Account', 'ns__Widget__c', 'Case']) {
    it(`creates one ${object} with exact typed stdin and a value-free receipt`, async () => {
      const f = fixture(object);
      const result = await f.create();
      expect(result.details.write?.outcome).toBe('created');
      expect(f.actions).toHaveLength(1);
      expect(f.actions[0].args.join(' ')).toContain(`/sobjects/${object} --method POST`);
      expect(f.actions[0].args).toContain('--body');
      expect(f.actions[0].args).toContain('-');
      expect(f.actions[0].stdin).toBe(
        `{"Subject":"","Count__c":0,"Flag__c":false,"Nullable__c":null,"Other__c":"${marker}"}`,
      );
      expect(f.prompts[0]).toContain(marker);
      expect(f.prompts[0]).toContain(username);
      expect(JSON.stringify({ result, args: f.actions[0].args })).not.toContain(marker);
    });
  }

  it('rechecks the update baseline and dispatches a single conditional PATCH', async () => {
    const f = fixture();
    f.state.status = 204;
    f.state.response = '';
    expect((await f.update()).details.write?.outcome).toBe('updated');
    expect(f.state.timestamps).toHaveLength(0);
    expect(f.actions).toHaveLength(1);
    expect(f.actions[0].args.join(' ')).toContain(`/sobjects/Case/${id} --method PATCH`);
    expect(f.actions[0].args).toContain('If-Unmodified-Since: Tue, 01 Dec 2026 00:00:00 GMT');
  });

  it.each(['object', 'field', 'null', 'headless', 'stale', 'org', 'declined', 'cancel', 'unsupported-cli'])(
    'never dispatches after %s',
    async (reason) => {
      const f = fixture();
      if (reason === 'object') f.state.objectAllowed = false;
      if (reason === 'field') f.state.fieldAllowed = false;
      if (reason === 'null') f.state.nillable = false;
      if (reason === 'headless') f.ctx.hasUI = false;
      if (reason === 'stale') f.state.timestamps[1] = '2026-12-01T00:00:00.001+0000';
      if (reason === 'org') f.state.changeOrg = true;
      if (reason === 'declined') f.ctx.ui.confirm = async () => false;
      if (reason === 'cancel')
        f.ctx.ui.confirm = async () => {
          f.cancel.abort();
          return true;
        };
      if (reason === 'unsupported-cli') f.state.supportsJson = false;
      const result = await f.update();
      expect(result.details.write?.outcome).toBe('not_sent');
      expect(f.actions).toHaveLength(0);
    },
  );

  it.each([400, 412, 503])('reports HTTP %i without copying server diagnostics or retrying', async (status) => {
    const f = fixture();
    f.state.status = status;
    f.state.response = [{ errorCode: 'DUPLICATES_DETECTED', message: marker }];
    const result = await f.update();
    expect(result.details.write?.outcome).toBe(status === 412 ? 'conflict' : status === 400 ? 'rejected' : 'unknown');
    expect(f.actions).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it.each(['malformed', 'abortAfterDispatch'] as const)('reports %s as unknown without retrying', async (reason) => {
    const f = fixture();
    f.state[reason] = true;
    const result = await f.create();
    expect(result.details.write?.outcome).toBe('unknown');
    expect(result.content[0].text).toContain('verify');
    expect(f.actions).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain(marker);
  });

  it.each([
    { target_org: '' },
    { target_org: '--json' },
    { sobject: 'Case/Other' },
    { record_id: '500' },
    { fields: [] },
    { fields: [{ name: 'Bad.Name', value: true }] },
    {
      fields: [
        { name: 'Subject', value: marker },
        { name: 'subject', value: '' },
      ],
    },
    { fields: [{ name: 'Subject', value: { text: marker } }] },
    { fields: [{ name: 'Subject', value: Number.POSITIVE_INFINITY }] },
  ])('blocks malformed inputs before any CLI call', async (invalid) => {
    const f = fixture();
    const result = await f.writes.update.execute(
      'update',
      {
        ...f.params,
        record_id: id,
        ...invalid,
      } as never,
      undefined,
      undefined,
      f.ctx,
    );
    expect(result.details.write?.outcome).toBe('not_sent');
    expect(f.state.reads).toBe(0);
    expect(f.prompts).toHaveLength(0);
  });

  it.each(['shutdown', 'detached'])('fails closed when the approved session is %s', async (reason) => {
    const f = fixture();
    f.ctx.ui.confirm = async () => {
      if (reason === 'shutdown') f.writes.shutdown();
      if (reason === 'detached') f.state.interactive = false;
      return true;
    };
    expect((await f.create()).details.write?.outcome).toBe('not_sent');
    expect(f.actions).toHaveLength(0);
  });

  it('uses one lock for create and update until the current attempt finishes', async () => {
    const f = fixture();
    const opened = Promise.withResolvers<void>();
    const approved = Promise.withResolvers<boolean>();
    f.ctx.ui.confirm = async () => {
      opened.resolve();
      return approved.promise;
    };
    const first = f.create();
    await opened.promise;
    expect((await f.update()).details.write?.outcome).toBe('not_sent');
    approved.resolve(true);
    expect((await first).details.write?.outcome).toBe('created');
    expect(f.actions).toHaveLength(1);
  });

  it.each([40, 100])('keeps values out of normal and expanded tool output at %i columns', async (width) => {
    await initTheme();
    const f = fixture();
    const rendered = await registered('sf_create_record', f.params);
    expect(plain(rendered.render(width))).not.toContain(marker);
    rendered.updateResult(await f.create(), false);
    for (const expanded of [false, true]) {
      rendered.setExpanded(expanded);
      const output = plain(rendered.render(width));
      expect(output).toContain('Created');
      expect(output).toContain(id);
      expect(output).not.toContain(marker);
    }
  });
});
