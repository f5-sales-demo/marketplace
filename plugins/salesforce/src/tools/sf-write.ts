import { type OrgIdentity, queryRecords, resolveIdentity, sameIdentity } from '../configuration';
import { normalizeDescribe } from '../sf/describe';
import { execSfJson, type SfExecApi, SfProcessNotStartedError } from '../sf/exec';
import { ORG_ALIAS_PATTERN, SOBJECT_NAME_PATTERN } from '../sf/types';
import type { PluginHost, ToolUpdateCallback } from './plugin-host';
import { errorResult, type SfToolDetails, textResult } from './shared';

type Operation = 'create' | 'update';
type Outcome = 'not_sent' | 'created' | 'updated' | 'rejected' | 'conflict' | 'unknown';
type Scalar = string | number | boolean | null;

interface WriteParams {
  target_org: string;
  sobject: string;
  fields: { name: string; value: Scalar }[];
}
type UpdateParams = WriteParams & { record_id: string };
export interface WriteReceipt {
  operation: Operation;
  outcome: Outcome;
  org?: string;
  object?: string;
  recordId?: string;
  status?: number;
}

interface WriteContext {
  cwd: string;
  hasUI: boolean;
  ui: {
    confirm(title: string, message: string, options: { signal: AbortSignal; initialIndex: number }): Promise<boolean>;
  };
}

const recordIdPattern = /^(?:[A-Za-z0-9]{15}|[A-Za-z0-9]{18})$/;
const apiVersion = 'v59.0';
const approvalTimeoutMs = 120_000;

function validTarget(value: unknown): value is string {
  return typeof value === 'string' && ORG_ALIAS_PATTERN.test(value) && /^[A-Za-z0-9]/.test(value);
}

function validIdentifier(value: unknown): value is string {
  return typeof value === 'string' && SOBJECT_NAME_PATTERN.test(value);
}

export function validRecordId(value: unknown): value is string {
  return typeof value === 'string' && recordIdPattern.test(value);
}

function validValue(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function validateFields(fields: WriteParams['fields']) {
  if (!Array.isArray(fields) || !fields.length) return 'Provide at least one field and its value.';
  const names = new Set<string>();
  for (const field of fields) {
    if (!field || !validIdentifier(field.name) || !validValue(field.value))
      return 'Every field requires a Salesforce API name and a string, finite number, boolean, or null value.';
    const name = field.name.toLowerCase();
    if (names.has(name)) return 'Provide each field only once.';
    names.add(name);
  }
  return undefined;
}

async function readTimestamp(api: SfExecApi, identity: OrgIdentity, object: string, id: string, signal: AbortSignal) {
  const rows = await queryRecords(
    api,
    `SELECT Id, LastModifiedDate FROM ${object} WHERE Id = '${id}' LIMIT 2`,
    identity,
    signal,
  );
  const row = rows[0];
  const modified = row?.LastModifiedDate;
  if (
    rows.length !== 1 ||
    !validRecordId(row?.Id) ||
    row.Id.slice(0, id.length) !== id ||
    typeof modified !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(modified)
  )
    throw new Error('Invalid record baseline');
  const timestamp = Date.parse(modified);
  if (!Number.isFinite(timestamp)) throw new Error('Invalid record timestamp');
  return timestamp;
}

// JSON makes types visible and escapes newlines. Escape terminal and bidi controls too.
function displayValue(value: Scalar) {
  return JSON.stringify(value).replace(/[\p{Cf}\p{Cc}\p{Zl}\p{Zp}]/gu, (char) =>
    char.length === 1
      ? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
      : `\\u{${char.codePointAt(0)?.toString(16)}}`,
  );
}

function responseEnvelope(raw: string): { status?: unknown; result?: { statusCode?: unknown; body?: unknown } } {
  try {
    const json = JSON.parse(raw);
    return json && typeof json === 'object' ? json : {};
  } catch {
    return {};
  }
}

export function createSfWriteTools(
  pi: PluginHost,
  makeApi: (cwd: string) => SfExecApi,
  // xcsh disables raw input when it detaches a foreground session. Extension contexts
  // snapshot hasUI, so recheck the terminal itself up to the dispatch boundary.
  terminalAvailable = () => Boolean(process.stdin.isTTY && process.stdin.isRaw && process.stdout.isTTY),
) {
  const { Type } = pi.typebox;
  const properties = {
    target_org: Type.String({ description: 'Explicit authenticated Salesforce org alias or username' }),
    sobject: Type.String({ description: 'Object API name, for example Case or My_Object__c' }),
    fields: Type.Array(
      Type.Object(
        {
          name: Type.String({ description: 'Field API name' }),
          value: Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Null()]),
        },
        { additionalProperties: false },
      ),
      { minItems: 1 },
    ),
  };
  let pending: AbortController | undefined;
  let shuttingDown = false;

  async function execute(
    operation: Operation,
    params: WriteParams,
    id: unknown,
    signal: AbortSignal | undefined,
    ctx: WriteContext,
  ) {
    const receipt: Omit<WriteReceipt, 'outcome' | 'status'> = { operation };
    const tool = operation === 'create' ? 'sf_create_record' : 'sf_update_record';
    const finish = (outcome: Outcome, text: string, status?: number) => {
      const details: SfToolDetails = { tool, write: { ...receipt, outcome, status } };
      return outcome === 'created' || outcome === 'updated' ? textResult(text, details) : errorResult(text, details);
    };
    const notSent = (reason: string) => finish('not_sent', `Salesforce write was never sent. ${reason}`);
    const unknown = () =>
      finish(
        'unknown',
        'Salesforce write outcome is unknown. Read Salesforce to verify the record before trying again.',
      );
    if (!validTarget(params.target_org)) return notSent('Provide the intended org alias or username.');
    if (!validIdentifier(params.sobject)) return notSent('Provide a valid object API name.');
    receipt.object = params.sobject;
    if (operation === 'update' && !validRecordId(id)) return notSent('Provide an exact 15- or 18-character record ID.');
    const recordId = validRecordId(id) ? id : undefined;
    receipt.recordId = recordId;
    const invalid = validateFields(params.fields);
    if (invalid) return notSent(invalid);

    const interactive = () => ctx.hasUI && terminalAvailable() && typeof ctx.ui?.confirm === 'function';
    if (!interactive()) return notSent('Approve the operation in an interactive xcsh terminal.');
    if (pending) return notSent('Another Salesforce write is awaiting completion in this session.');
    if (shuttingDown || signal?.aborted) return notSent('The session or tool call was cancelled.');

    const attempt = new AbortController();
    pending = attempt;
    const active = signal ? AbortSignal.any([signal, attempt.signal]) : attempt.signal;
    let dispatched = false;
    let stage = 'Verify the selected Salesforce organization and user.';
    try {
      // Capture the requested values before any asynchronous work or confirmation.
      const target = params.target_org;
      const fields = params.fields.map(({ name, value }) => ({ name, value }));
      const stdin = JSON.stringify(Object.fromEntries(fields.map(({ name, value }) => [name, value])));
      const api = makeApi(ctx.cwd);
      stage = 'Use a Salesforce CLI with JSON support for sf api request rest.';
      const help = await api.exec('sf', ['api', 'request', 'rest', '--help'], { signal: active });
      if (help.exitCode !== 0 || !/^[ \t]*--json(?:[ \t]|$)/m.test(help.stdout)) return notSent(stage);
      stage = 'Verify the selected Salesforce organization and user.';
      const identity = await resolveIdentity(api, target, active);
      if (!validTarget(identity.username)) return notSent('The resolved Salesforce username is invalid.');
      receipt.org = identity.orgId;

      stage = 'Check object access and field permissions with sf_describe.';
      active.throwIfAborted();
      const describe = normalizeDescribe(
        (
          await execSfJson(
            api,
            ['sobject', 'describe', '--sobject', params.sobject, '--target-org', identity.username],
            active,
          )
        ).result,
      );
      const permission = operation === 'create' ? 'creatable' : 'updateable';
      if (
        !validIdentifier(describe.name) ||
        describe.name.toLowerCase() !== params.sobject.toLowerCase() ||
        describe[permission] !== true
      )
        return notSent('The selected user cannot perform this operation on the object.');
      const object = describe.name;
      receipt.object = object;
      const catalog = new Map(describe.fields.map((field) => [field.name, field]));
      for (const { name, value } of fields) {
        const field = catalog.get(name);
        if (field?.[permission] !== true) return notSent(`The selected user cannot write field ${name}.`);
        if (value === null && field.nillable !== true)
          return notSent(`Field ${name} has no verified permission to accept null.`);
      }

      stage = 'Read the exact record and its last modification time before requesting approval.';
      const timestamp = recordId ? await readTimestamp(api, identity, object, recordId, active) : undefined;
      if (active.aborted || !interactive()) return notSent('Interactive approval is no longer available.');

      stage = 'Interactive approval was interrupted.';
      const approval = AbortSignal.any([active, AbortSignal.timeout(approvalTimeoutMs)]);
      const approved = await ctx.ui.confirm(
        operation === 'create' ? 'Create Salesforce record?' : 'Update Salesforce record?',
        [
          `Org ${target} (${identity.orgId})`,
          `Salesforce instance ${displayValue(identity.instanceUrl)}`,
          `User ${identity.username} (${identity.userId})`,
          `Object ${object}`,
          ...(recordId ? [`Record ${recordId}`] : []),
          ...fields.map(({ name, value }) => `${name} = ${displayValue(value)}`),
        ].join('\n'),
        { signal: approval, initialIndex: 0 },
      );
      if (approved !== true || approval.aborted || !interactive())
        return notSent('Approval was declined, cancelled, or expired.');

      stage = 'The Salesforce identity could not be reverified. Review a fresh request.';
      const currentIdentity = await resolveIdentity(api, target, active);
      if (!sameIdentity(identity, currentIdentity))
        return notSent('The selected org or authenticated user changed. Review a fresh request.');
      if (recordId && timestamp !== undefined) {
        stage = 'The record could not be reverified. Read it again and request fresh approval.';
        if ((await readTimestamp(api, identity, object, recordId, active)) !== timestamp)
          return notSent('The record changed. Read it again and request fresh approval.');
      }

      if (active.aborted || !interactive()) return notSent('Interactive approval is no longer available.');
      const path = `/services/data/${apiVersion}/sobjects/${object}${recordId ? `/${recordId}` : ''}`;
      const argv = [
        'api',
        'request',
        'rest',
        path,
        '--method',
        operation === 'create' ? 'POST' : 'PATCH',
        '--target-org',
        identity.username,
        '--header',
        'Content-Type: application/json',
        ...(timestamp !== undefined ? ['--header', `If-Unmodified-Since: ${new Date(timestamp).toUTCString()}`] : []),
        '--body',
        '-',
        '--json',
      ];
      dispatched = true;
      const raw = await api.exec('sf', argv, { signal: active, stdin });
      if (active.aborted) return unknown();
      const response = responseEnvelope(raw.stdout);
      if (response.status !== 0 && response.status !== 1) return unknown();
      const status = response.result?.statusCode;
      const body = response.result?.body;
      if (status === 412 && operation === 'update')
        return finish(
          'conflict',
          'Salesforce reported a conflict. Read the record again and request fresh approval.',
          status,
        );
      if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500 && status !== 408)
        return finish(
          'rejected',
          `Salesforce rejected the write (HTTP ${status}). Review the org, record, fields and applicable Salesforce rules before trying again.`,
          status,
        );
      if (raw.exitCode !== 0 || response.status !== 0) return unknown();
      if (
        operation === 'create' &&
        status === 201 &&
        body &&
        typeof body === 'object' &&
        'id' in body &&
        validRecordId(body.id) &&
        'success' in body &&
        body.success === true
      ) {
        receipt.recordId = body.id;
        return finish('created', `Created ${object} ${body.id} in Salesforce org ${identity.orgId}.`, status);
      }
      if (operation === 'update' && status === 204 && body === '')
        return finish('updated', `Updated ${object} ${recordId} in Salesforce org ${identity.orgId}.`, status);
      return unknown();
    } catch (error) {
      if (error instanceof SfProcessNotStartedError)
        return notSent('The pinned Salesforce CLI process could not start.');
      if (dispatched) return unknown();
      return notSent(active.aborted ? 'The session or tool call was cancelled.' : stage);
    } finally {
      pending = undefined;
    }
  }

  return {
    shutdown() {
      shuttingDown = true;
      pending?.abort();
    },
    create: {
      name: 'sf_create_record',
      label: 'Salesforce Create Record',
      description:
        'Create one Salesforce record after interactive user approval. Ask for the intended org, object and field values when unresolved. Use sf_describe for API names and create permissions.',
      parameters: Type.Object(properties, { additionalProperties: false }),
      execute: (
        _callId: string,
        params: WriteParams,
        signal: AbortSignal | undefined,
        _update: ToolUpdateCallback | undefined,
        ctx: WriteContext,
      ) => execute('create', params, undefined, signal, ctx),
    },
    update: {
      name: 'sf_update_record',
      label: 'Salesforce Update Record',
      description:
        'Update one exact Salesforce record after interactive user approval. Ask for the intended org, record or field values when unresolved. Use sf_describe for API names and update permissions.',
      parameters: Type.Object(
        {
          ...properties,
          record_id: Type.String({ description: 'Exact 15- or 18-character Salesforce record ID' }),
        },
        { additionalProperties: false },
      ),
      execute: (
        _callId: string,
        params: UpdateParams,
        signal: AbortSignal | undefined,
        _update: ToolUpdateCallback | undefined,
        ctx: WriteContext,
      ) => execute('update', params, params.record_id, signal, ctx),
    },
  };
}
