export type Environment = Record<string, string | undefined>;

export interface SettingsLike {
  get?(key: string): unknown;
}

export interface SettingsHost {
  settings?: SettingsLike;
}

const ENVIRONMENT_NAME = /^(XCSH|ARTEX)_[A-Z0-9_]+$/;

/**
 * Process environment with the values an applied F5 login profile contributes under
 * `bash.environment`. A real process value always wins, and only XC and ARTEX
 * variables are copied so an unrelated setting cannot leak into a request.
 */
export function resolveEnvironment(host: SettingsHost, settings?: SettingsLike): Environment {
  const environment: Environment = { ...process.env };
  const configured = (settings ?? host.settings)?.get?.('bash.environment');
  if (!configured || typeof configured !== 'object' || Array.isArray(configured)) return environment;
  for (const [name, value] of Object.entries(configured as Record<string, unknown>)) {
    if (!ENVIRONMENT_NAME.test(name)) continue;
    if (typeof value === 'string' && environment[name] === undefined) environment[name] = value;
  }
  return environment;
}
