import { describe, expect, it } from 'bun:test';
import manifest from '../.xcsh-plugin/plugin.json';
import factory from '../src/index';
import { gcloudPersonCollector, readGoogleUser } from '../src/person';
import { gcloudProbes, gcloudSetup } from '../src/setup';

const account = 'fixture@example.invalid';
const project = 'fixture-project';
const selection = { core: { project, account }, compute: { region: 'us-central1', zone: 'us-central1-a' } };
const identity = { projectId: project, projectNumber: '123456789012', lifecycleState: 'ACTIVE' };

function fixture() {
  let installed = true;
  let config: unknown = selection;
  let projectRecord: unknown = identity;
  let projectError = '';
  let beforeReturnIdentity: (() => void) | undefined;
  const calls: string[][] = [];
  const api = {
    async exec(_command: string, args: string[], opts: { signal: AbortSignal; env: Record<string, string> }) {
      calls.push(args);
      expect(opts.env.CLOUDSDK_CORE_DISABLE_PROMPTS).toBe('1');
      opts.signal.throwIfAborted();
      if (args[0] === 'config') return { code: 0, stdout: JSON.stringify(config), stderr: '' };
      expect(args).toContain(`--project=${project}`);
      beforeReturnIdentity?.();
      return projectError
        ? { code: 1, stdout: '', stderr: projectError }
        : { code: 0, stdout: JSON.stringify(projectRecord), stderr: '' };
    },
  };
  return {
    probes: gcloudProbes(
      api,
      () => (installed ? '/fixture/gcloud' : null),
      () => false,
    ),
    calls,
    set missing(value: boolean) {
      installed = !value;
    },
    set config(value: unknown) {
      config = value;
    },
    set project(value: unknown) {
      projectRecord = value;
    },
    set projectError(value: string) {
      projectError = value;
    },
    set onIdentity(callback: () => void) {
      beforeReturnIdentity = callback;
    },
  };
}

describe('Google Cloud setup and scope', () => {
  it('binds readiness to an explicit project with a numeric identity and no ready setup effects', async () => {
    const fake = fixture();
    const status = await fake.probes.readiness();
    expect(status).toEqual({
      state: 'ready',
      value: {
        project,
        projectNumber: identity.projectNumber,
        lifecycleState: 'ACTIVE',
        account,
        region: 'us-central1',
        zone: 'us-central1-a',
        impersonated: false,
      },
    });
    expect(fake.calls[1]).toEqual([
      'projects',
      'describe',
      project,
      `--project=${project}`,
      `--account=${account}`,
      '--format=json(projectId,projectNumber,lifecycleState)',
    ]);
    const setup = gcloudSetup(fake.probes, () => false);
    expect((await setup.prepare()).steps).toEqual([]);
    expect((await setup.prepare()).steps).toEqual([]);
    for (const step of setup.declared.steps) expect(await step.isSatisfied()).toBe(true);
    expect(setup.declared.profileFields).toEqual(manifest.lifecycle.collectedData);
  });

  it('separates setup, permission, network, and throttle outcomes', async () => {
    const fake = fixture();
    const setup = gcloudSetup(fake.probes, () => true);
    for (const [error, reason, state] of [
      ['permission denied', 'permission_denied', 'unavailable'],
      ['connection timed out', 'network', 'unavailable'],
      ['HTTP 429\nRetry-After: 12', 'rate_limited', 'rate_limited'],
      ['credential expired', 'expired', 'setup_required'],
      ['Please run: gcloud auth login', 'not_authenticated', 'setup_required'],
    ]) {
      fake.projectError = error;
      const status = await fake.probes.readiness();
      expect(status).toMatchObject({ state, reason });
      if (reason === 'rate_limited') expect(status).toMatchObject({ retryAfterMs: 12_000 });
      if (state === 'setup_required') {
        const plan = await setup.prepare();
        expect(plan.steps.map((step) => step.argv)).toEqual([['gcloud', 'auth', 'login']]);
        expect(await plan.steps[0].isSatisfied()).toBe(false);
      } else {
        await expect(setup.prepare()).rejects.toThrow();
      }
    }
  });

  it('rechecks prerequisites after install and refuses unattended sign-in', async () => {
    const fake = fixture();
    fake.missing = true;
    const unattended = gcloudSetup(fake.probes, () => false);
    const plan = await unattended.prepare();
    expect(plan.steps.map((step) => step.kind)).toEqual(['install', 'login']);
    expect(await plan.steps[0].isSatisfied()).toBe(false);
    fake.missing = false;
    fake.projectError = 'credential expired';
    await expect(plan.steps[1].isSatisfied()).rejects.toThrow('interactive terminal');
    fake.projectError = '';
    expect(await plan.steps[1].isSatisfied()).toBe(true);
  });

  it('rejects a mismatched project and a configuration change during the probe or review', async () => {
    const fake = fixture();
    fake.project = { ...identity, projectId: 'other-project' };
    expect(await fake.probes.readiness()).toEqual({ state: 'error', reason: 'invalid_response' });
    fake.project = identity;
    const plan = await gcloudSetup(fake.probes).prepare();
    fake.config = { core: { ...selection.core, account: 'other@example.invalid' } };
    await expect(plan.validate()).rejects.toThrow('configuration changed');
    fake.config = selection;
    fake.onIdentity = () => {
      fake.config = { ...selection, compute: { zone: 'us-east1-a' } };
    };
    expect(await fake.probes.readiness()).toEqual({ state: 'unavailable', reason: 'invalid_configuration' });
  });

  it('reports missing project separately and avoids browser login for an external credential', async () => {
    const fake = fixture();
    fake.config = { core: { account } };
    expect(await fake.probes.readiness()).toEqual({ state: 'degraded', reason: 'invalid_configuration' });
    fake.config = { ...selection, auth: { credential_file_override: '/private/fixture' } };
    fake.projectError = 'credential expired';
    const status = await fake.probes.readiness();
    expect(status).toEqual({ state: 'unavailable', reason: 'expired' });
    expect(fake.calls.at(-1)).not.toContain(`--account=${account}`);
  });

  it('preserves caller cancellation instead of reporting an authentication failure', async () => {
    const fake = fixture();
    const controller = new AbortController();
    const reason = new Error('fixture cancelled');
    fake.onIdentity = () => controller.abort(reason);
    await expect(fake.probes.readiness(controller.signal)).rejects.toBe(reason);
  });
});

describe('Google Cloud Person collection', () => {
  it('preserves the account association and requires a bound verified UserInfo identity for human claims', async () => {
    const fake = fixture();
    const denied = gcloudPersonCollector(fake.probes, async () => undefined);
    expect((await denied.collect()).facts).toEqual({
      accounts: [
        { provider: 'gcloud', identifier: account, accountId: project, principalType: 'unknown', username: account },
      ],
    });
    const verified = gcloudPersonCollector(fake.probes, async () => ({ email: account, name: 'Fixture Human' }));
    expect((await verified.collect()).facts).toEqual({
      accounts: [
        { provider: 'gcloud', identifier: account, accountId: project, principalType: 'user', username: account },
      ],
      email: [account],
      additionalProperty: [
        { propertyID: 'google_userinfo_name', name: 'Google UserInfo display name', value: 'Fixture Human' },
      ],
    });
  });

  it('attributes service accounts and impersonation without requesting human profile data', async () => {
    const fake = fixture();
    const service = 'runtime@fixture-project.iam.gserviceaccount.com';
    const impersonated = 'effective@fixture-project.iam.gserviceaccount.com';
    let requests = 0;
    const collector = gcloudPersonCollector(fake.probes, async () => {
      requests++;
      return { email: account };
    });
    fake.config = { core: { project, account: service } };
    expect((await collector.collect()).facts).toMatchObject({
      accounts: [{ identifier: service, principalType: 'service' }],
    });
    fake.config = { ...selection, auth: { impersonate_service_account: `${service},${impersonated}` } };
    expect((await collector.collect()).facts).toMatchObject({
      accounts: [{ identifier: impersonated, principalType: 'service' }],
    });
    expect(requests).toBe(0);
  });

  it('discards human claims when the selected account changes while UserInfo is pending', async () => {
    const fake = fixture();
    const newer = 'other@example.invalid';
    const collector = gcloudPersonCollector(fake.probes, async () => {
      fake.config = { core: { project, account: newer } };
      return { email: account, name: 'Fixture Human' };
    });
    expect((await collector.collect()).facts).toEqual({
      accounts: [
        { provider: 'gcloud', identifier: newer, accountId: project, principalType: 'unknown', username: newer },
      ],
    });
  });

  it('qualifies the response origin, verified email and subject without returning the credential', async () => {
    const value = 'fixture-'.repeat(4);
    const api = {
      exec: async (_cmd: string, args: string[]) => {
        expect(args).toEqual(['auth', 'print-access-token', `--account=${account}`]);
        return { stdout: value, stderr: '', exitCode: 0 };
      },
    };
    const send = async (body: object) =>
      readGoogleUser(account, undefined, api, (async (url, init) => {
        expect(url).toBe('https://www.googleapis.com/oauth2/v2/userinfo');
        expect(init?.redirect).toBe('error');
        expect(new Headers(init?.headers).get('Authorization')).toBe(['Bearer', value].join(' '));
        return Response.json(body);
      }) as typeof fetch);
    expect(
      await send({ id: '123', verified_email: true, email: account.toUpperCase(), name: 'Fixture Human' }),
    ).toEqual({ email: account, name: 'Fixture Human' });
    expect(await send({ id: '123', verified_email: false, email: account })).toBeUndefined();
    expect(await send({ id: '123', verified_email: true, email: 'other@example.invalid' })).toBeUndefined();
  });

  it('registers one Person path and no hidden model context hook', async () => {
    const definitions: Array<Record<string, unknown>> = [];
    const collectors: Array<Record<string, unknown>> = [];
    const events: string[] = [];
    const api = {
      setLabel: () => {},
      on: (event: string) => {
        events.push(event);
      },
      integrations: { register: (entry: Record<string, unknown>) => definitions.push(entry) },
      personProfile: { registerCollector: (entry: Record<string, unknown>) => collectors.push(entry) },
    };
    await factory(api as never);
    expect(definitions.map(({ id }) => id)).toEqual(['gcloud']);
    expect(definitions[0].profile).toBeUndefined();
    expect(collectors.map(({ id }) => id)).toEqual(['gcloud']);
    expect(events).not.toContain('before_agent_start');
    await factory({ ...api, personProfile: undefined } as never);
    expect(typeof definitions[1].profile).toBe('function');
    expect(collectors).toHaveLength(1);
  });
});
