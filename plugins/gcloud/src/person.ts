import type { GcloudExecApi } from './gcloud/exec';
import type { GcloudContext, GcloudReadinessFailure, gcloudProbes } from './setup';
import { makeExecApi } from './tools/shared';

interface GoogleUser {
  email: string;
  name?: string;
}

function isService(value: GcloudContext) {
  return value.impersonated || /@(?:[a-z0-9-]+\.)+gserviceaccount\.com$/i.test(value.account ?? '');
}

export function gcloudAccountProfile(value: GcloudContext, user?: GoogleUser) {
  const account = value.account;
  const service = isService(value);
  const verified = !service && user?.email?.toLowerCase() === account?.toLowerCase() ? user : undefined;
  const accounts = account
    ? [
        {
          provider: 'gcloud',
          identifier: account,
          accountId: value.project,
          principalType: service ? ('service' as const) : verified ? ('user' as const) : ('unknown' as const),
          username: account,
        },
      ]
    : [];
  return {
    facts: {
      accounts,
      ...(verified
        ? {
            email: [verified.email],
            ...(verified.name
              ? {
                  additionalProperty: [
                    { propertyID: 'google_userinfo_name', name: 'Google UserInfo display name', value: verified.name },
                  ],
                }
              : {}),
          }
        : {}),
    },
    observations: [],
  };
}

export async function readGoogleUser(
  account: string,
  signal?: AbortSignal,
  api: GcloudExecApi = makeExecApi(process.cwd()),
  request = fetch,
): Promise<GoogleUser | undefined> {
  const deadline = AbortSignal.timeout(8_000);
  const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
  try {
    // Capture the OAuth credential privately for this provider request only.
    // The CLI output and request errors never enter integration or Person evidence.
    const result = await api.exec('gcloud', ['auth', 'print-access-token', `--account=${account}`], {
      signal: combined,
    });
    combined.throwIfAborted();
    if (result.exitCode !== 0 || !/^[a-zA-Z0-9._~+/=-]{20,4096}$/.test(result.stdout)) return;
    const response = await request('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${result.stdout}` },
      redirect: 'error',
      signal: combined,
    });
    if (!response.ok) return;
    const user = (await response.json()) as { id?: unknown; verified_email?: unknown; email?: unknown; name?: unknown };
    combined.throwIfAborted();
    if (
      typeof user?.id !== 'string' ||
      !/^\d{1,40}$/.test(user.id) ||
      user.verified_email !== true ||
      typeof user.email !== 'string' ||
      user.email.toLowerCase() !== account.toLowerCase()
    )
      return;
    const name = typeof user.name === 'string' ? user.name.trim() : '';
    // biome-ignore lint/suspicious/noControlCharactersInRegex: keep terminal controls out of private Person data
    const safeName = name.length <= 200 && !/[\x00-\x1f\x7f-\x9f]/.test(name) ? name : '';
    return { email: user.email.toLowerCase(), ...(safeName ? { name: safeName } : {}) };
  } catch {
    signal?.throwIfAborted();
    return;
  }
}

function unavailable(status: GcloudReadinessFailure) {
  return {
    facts: {},
    observations: [],
    sourceState: {
      state: status.state,
      reason: status.reason === 'invalid_configuration' ? ('invalid_response' as const) : status.reason,
      ...(status.state === 'rate_limited' && status.retryAfterMs !== undefined
        ? { retryAt: new Date(Date.now() + status.retryAfterMs).toISOString() }
        : {}),
    },
  };
}

export function gcloudPersonCollector(probes: ReturnType<typeof gcloudProbes>, readUser = readGoogleUser) {
  return {
    id: 'gcloud',
    name: 'Google Cloud',
    timeoutMs: 30_000,
    available: async () => true,
    async collect(signal?: AbortSignal) {
      const pending = await probes.readiness(signal);
      if (pending.state !== 'ready') return unavailable(pending);
      const original = pending.value;
      const ready = { state: 'ready' as const };
      const account = original.account;
      if (!account || isService(original) || !/^[^\s@]+@[^\s@]+$/.test(account)) {
        return { ...gcloudAccountProfile(original), sourceState: ready };
      }
      const user = await readUser(account, signal);
      if (!user) return { ...gcloudAccountProfile(original), sourceState: ready };
      const current = await probes.readiness(signal);
      if (current.state !== 'ready') return unavailable(current);
      const unchanged =
        original.project === current.value.project &&
        original.projectNumber === current.value.projectNumber &&
        original.account === current.value.account &&
        !current.value.impersonated;
      return { ...gcloudAccountProfile(current.value, unchanged ? user : undefined), sourceState: ready };
    },
  };
}
