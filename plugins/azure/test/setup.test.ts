import { expect, it } from 'bun:test';
import { azurePersonCollector } from '../src/person';
import { azureProbes, azureSetupPlan } from '../src/setup';

it('prepares only missing Azure prerequisites and checks again before each step', async () => {
  for (const cli of [false, true]) {
    for (const extension of [false, true]) {
      for (const account of [false, true]) {
        const checks = {
          cli: async () => cli,
          extension: async () => cli && extension,
          account: async () => cli && account,
        };
        const plan = await azureSetupPlan(checks);
        expect(plan.steps.map((step) => (step.argv[0] === 'az' ? step.argv[1] : 'installer'))).toEqual([
          ...(!cli ? ['installer'] : []),
          ...(!cli || !account ? ['login'] : []),
          ...(!cli || !extension ? ['extension'] : []),
        ]);
        for (const step of plan.steps) expect(await step.isSatisfied()).toBe(false);
      }
    }
  }
});

const initialAccount = {
  id: 'fixture-subscription',
  tenantId: 'fixture-tenant',
  state: 'Enabled',
  user: { name: 'operator@example.com', type: 'user' },
};
const directory = {
  companyName: 'Example Organization',
  jobTitle: 'Operator',
  displayName: 'Example Operator',
  mail: 'Operator@Example.com',
  userPrincipalName: 'operator@EXAMPLE.com',
  ignored: 'uncollected value',
};
const answer = (value: unknown) => ({ code: 0, stdout: JSON.stringify(value), stderr: '' });
const failure = (stderr: string) => ({ code: 1, stdout: '', stderr });
function fixtures(responses: Array<ReturnType<typeof answer>>, installed = true) {
  const calls: string[][] = [];
  const probes = azureProbes(
    {
      async exec(_command, args, { signal }) {
        signal.throwIfAborted();
        calls.push(args);
        const response = responses.shift();
        if (!response) throw new Error('Unexpected CLI call');
        return response;
      },
    },
    () => (installed ? 'az' : null),
  );
  return { calls, probes };
}

it('keeps the account probe independent from Resource Graph', async () => {
  const { calls, probes } = fixtures([answer(initialAccount)]);
  expect(await probes.account()).toEqual({ state: 'ready', value: initialAccount });
  expect(calls).toEqual([['account', 'show', '--output', 'json']]);
});

it('reuses live credentials and reports missing Resource Graph on its own target', async () => {
  const scope = { tenant: initialAccount.tenantId, subscription: initialAccount.id };
  const absent = failure("The extension 'resource-graph' is not installed.");
  const { calls, probes } = fixtures([answer(initialAccount), answer(scope), absent]);
  const plan = await azureSetupPlan(probes.checks);
  expect(plan.steps.map(({ argv }) => argv)).toEqual([['az', 'extension', 'add', '--name', 'resource-graph']]);
  expect(calls[1]).toEqual([
    'account',
    'get-access-token',
    '--subscription',
    initialAccount.id,
    '--query',
    '{tenant:tenant,subscription:subscription}',
    '--output',
    'json',
  ]);

  const status = fixtures([answer(initialAccount), answer(scope), absent]);
  expect(await status.probes.readiness()).toMatchObject({ state: 'setup_required', reason: 'dependency_missing' });
});

it('reviews one foreground SSH login when the selected account has expired', async () => {
  const { probes } = fixtures([
    answer(initialAccount),
    failure('AADSTS700082: refresh token has expired'),
    answer({ name: 'resource-graph', version: '2.1.0' }),
  ]);
  const plan = await azureSetupPlan(probes.checks);
  expect(plan.steps).toHaveLength(1);
  expect(plan.steps[0]).toMatchObject({ kind: 'login', stdin: 'inherit', argv: ['az', 'login', '--use-device-code'] });
});

it('verifies the selected tenant and subscription before the Graph query', async () => {
  const wrongScope = fixtures([answer(initialAccount), answer({ tenant: 'other', subscription: initialAccount.id })]);
  expect(await wrongScope.probes.readiness()).toMatchObject({ state: 'error', reason: 'invalid_response' });
  const { calls, probes } = fixtures([
    answer(initialAccount),
    answer({ tenant: initialAccount.tenantId, subscription: initialAccount.id }),
    answer({ name: 'resource-graph', version: '2.1.0' }),
    answer({ data: [] }),
  ]);
  expect(await probes.readiness()).toMatchObject({ state: 'ready', value: { extensionVersion: '2.1.0' } });
  expect(calls[3]).toContain(initialAccount.id);
});

it.each([
  ['403 Forbidden', 'permission_denied'],
  ['429 Too Many Requests', 'rate_limited'],
  ['Network failure', 'network'],
])('stops setup planning on %s and supplies readiness guidance', async (message, reason) => {
  const { probes } = fixtures([failure(message), failure(message)]);
  expect(await probes.readiness()).toMatchObject({ reason, guidance: expect.any(String) });
  await expect(azureSetupPlan(probes.checks)).rejects.toThrow();
});

it('skips all commands when cancelled before setup preparation', async () => {
  const { calls, probes } = fixtures([]);
  const cancelled = new Error('operator cancelled');
  await expect(azureSetupPlan(probes.checks, AbortSignal.abort(cancelled))).rejects.toBe(cancelled);
  expect(calls).toEqual([]);
});

it('collects scoped allow-listed Entra facts and folds matching mail and UPN claims', async () => {
  const { probes, calls } = fixtures([answer(initialAccount), answer(directory), answer(initialAccount)]);
  const collection = await azurePersonCollector(probes).collect();
  expect(collection.facts).toEqual({
    accounts: [
      {
        provider: 'azure',
        identifier: 'operator@example.com',
        username: 'operator@example.com',
        principalType: 'user',
        accountId: initialAccount.id,
        tenantId: initialAccount.tenantId,
      },
    ],
    worksFor: { name: directory.companyName },
    jobTitle: directory.jobTitle,
    additionalProperty: [
      { propertyID: 'azure_entra_display_name', name: 'Microsoft Entra display name', value: directory.displayName },
      { propertyID: 'azure_entra_mail', name: 'Microsoft Entra mail claim', value: 'operator@example.com' },
    ],
  });
  expect(calls[1].slice(0, 4)).toEqual(['ad', 'signed-in-user', 'show', '--query']);
  expect(calls[2]).toEqual(['account', 'show', '--output', 'json']);
});

it.each([
  ['servicePrincipal', 'service'],
  ['managedIdentity', 'service'],
  ['msi', 'service'],
  ['other', 'unknown'],
  [undefined, 'unknown'],
])('collects only account association for %s', async (type, principalType) => {
  const { probes, calls } = fixtures([answer({ ...initialAccount, user: { ...initialAccount.user, type } })]);
  const collection = await azurePersonCollector(probes).collect();
  expect(collection.facts).toEqual({ accounts: [expect.objectContaining({ principalType })] });
  expect(calls).toHaveLength(1);
});

it('retains account collection when directory access is denied', async () => {
  const { probes } = fixtures([answer(initialAccount), failure('403 Forbidden')]);
  expect(await azurePersonCollector(probes).collect()).toMatchObject({
    facts: { accounts: [expect.objectContaining({ accountId: initialAccount.id })] },
    sourceState: { state: 'ready' },
  });
});

it.each([
  { ...initialAccount, id: 'different-subscription' },
  { ...initialAccount, tenantId: 'different-tenant' },
  { ...initialAccount, user: { ...initialAccount.user, name: 'other@example.com' } },
])('discards Entra claims across a selection change', async (current) => {
  const { probes } = fixtures([answer(initialAccount), answer(directory), answer(current)]);
  const collection = await azurePersonCollector(probes).collect();
  expect(collection.facts).toEqual({
    accounts: [
      expect.objectContaining({ accountId: current.id, tenantId: current.tenantId, identifier: current.user.name }),
    ],
  });
});

it('contributes a labelled UPN when directory mail is unavailable', async () => {
  const { probes } = fixtures([
    answer(initialAccount),
    answer({ userPrincipalName: 'Operator@Example.com' }),
    answer(initialAccount),
  ]);
  expect((await azurePersonCollector(probes).collect()).facts).toMatchObject({
    additionalProperty: [
      {
        propertyID: 'azure_entra_upn',
        name: 'Microsoft Entra UPN claim',
        value: 'operator@example.com',
      },
    ],
  });
});
