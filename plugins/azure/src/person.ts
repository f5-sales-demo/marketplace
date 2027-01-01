import { type AzureAccount, type azureProbes, profileText, scopeEquals } from './setup';

function principalType(type?: string): 'user' | 'service' | 'unknown' {
  switch (type?.trim().toLowerCase()) {
    case 'user':
      return 'user';
    case 'serviceprincipal':
    case 'managedidentity':
    case 'msi':
      return 'service';
    default:
      return 'unknown';
  }
}

export function azureAccountProfile(account: AzureAccount, directory?: Record<string, unknown>) {
  const type = principalType(account.user.type);
  const accounts = [
    {
      provider: 'azure',
      identifier: account.user.name,
      principalType: type,
      accountId: account.id,
      tenantId: account.tenantId,
      username: account.user.name,
    },
  ];
  if (type !== 'user' || !directory) return { facts: { accounts }, observations: [] };

  const additionalProperty: Array<{ propertyID: string; name: string; value: string }> = [];
  const claims = [
    ['displayName', 'azure_entra_display_name', 'Microsoft Entra display name'],
    ['mail', 'azure_entra_mail', 'Microsoft Entra mail claim'],
    ['userPrincipalName', 'azure_entra_upn', 'Microsoft Entra UPN claim'],
  ] as const;
  const seenAddresses = new Set<string>();
  for (const [field, propertyID, name] of claims) {
    let value = profileText(directory[field]);
    if (!value) continue;
    if (field !== 'displayName') {
      value = value.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(value) || seenAddresses.has(value)) continue;
      seenAddresses.add(value);
    }
    additionalProperty.push({ propertyID, name, value });
  }
  const organization = profileText(directory.companyName);
  const jobTitle = profileText(directory.jobTitle);
  return {
    facts: {
      accounts,
      ...(organization ? { worksFor: { name: organization } } : {}),
      ...(jobTitle ? { jobTitle } : {}),
      ...(additionalProperty.length ? { additionalProperty } : {}),
    },
    observations: [],
  };
}

export function azurePersonCollector(probes: ReturnType<typeof azureProbes>) {
  return {
    id: 'azure',
    name: 'Azure',
    timeoutMs: 20_000,
    available: async () => true,
    async collect(signal?: AbortSignal) {
      const selected = await probes.account(signal, 5_000);
      if (selected.state !== 'ready') {
        return { facts: {}, observations: [], sourceState: { state: selected.state, reason: selected.reason } };
      }
      const original = selected.value;
      const ready = { state: 'ready' as const };
      if (principalType(original.user.type) !== 'user' || !profileText(original.tenantId))
        return { ...azureAccountProfile(original), sourceState: ready };
      // The Entra command uses Azure CLI's active account and does not accept --subscription.
      // Neither command changes the default selection; bracket the directory lookup with scope reads.
      const directory = await probes.directory(signal);
      if (directory.state !== 'ready') return { ...azureAccountProfile(original), sourceState: ready };
      const current = await probes.account(signal, 5_000);
      const unchanged =
        current.state === 'ready' &&
        scopeEquals(current.value.id, original.id) &&
        scopeEquals(current.value.tenantId, original.tenantId) &&
        scopeEquals(current.value.user.name, original.user.name) &&
        principalType(current.value.user.type) === 'user';
      return {
        ...azureAccountProfile(
          current.state === 'ready' ? current.value : original,
          unchanged ? directory.value : undefined,
        ),
        sourceState: ready,
      };
    },
  };
}
