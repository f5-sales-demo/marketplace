/**
 * The integration lifecycle values the xcsh runtime accepts. Declared locally so the
 * setup modules compile and test without the runtime package on the module path.
 */
export type IntegrationState = 'ready' | 'setup_required' | 'unavailable' | 'degraded' | 'rate_limited' | 'error';

export type IntegrationReason =
  | 'cli_missing'
  | 'not_authenticated'
  | 'expired'
  | 'permission_denied'
  | 'dependency_missing'
  | 'network'
  | 'rate_limited'
  | 'invalid_response';
