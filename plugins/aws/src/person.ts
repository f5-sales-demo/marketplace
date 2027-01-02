import type { AwsReadiness, awsSetup } from './setup';

export function awsAccountProfile(identity: AwsReadiness) {
  const [, , service, , , principal = ''] = identity.Arn.split(':', 6);
  const principalType =
    service === 'iam' && principal.startsWith('user/')
      ? 'user'
      : (service === 'iam' && principal.startsWith('role/')) ||
          (service === 'sts' && principal.startsWith('assumed-role/'))
        ? 'role'
        : 'unknown';
  // STS proves an account/principal association. It does not verify human profile claims.
  return {
    facts: {
      accounts: [{ provider: 'aws', identifier: identity.Arn, principalType, accountId: identity.Account }],
    },
    observations: [],
  };
}

export function awsPersonCollector(probe: ReturnType<typeof awsSetup>['probe']) {
  return {
    id: 'aws',
    name: 'AWS',
    timeoutMs: 30_000,
    available: async () => true,
    async collect(signal?: AbortSignal) {
      const status = await probe(signal);
      if (status.state !== 'ready') {
        // Person persists a narrower set of failure reasons than integration readiness.
        const reason = status.reason === 'invalid_configuration' ? 'invalid_response' : status.reason;
        return { facts: {}, observations: [], sourceState: { state: status.state, reason } };
      }
      return { ...awsAccountProfile(status.value), sourceState: { state: 'ready' as const } };
    },
  };
}
