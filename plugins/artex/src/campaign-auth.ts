import { type ArtexCredentials, resolveCredentials } from './client';
import type { Environment } from './env';
import { artexHome, resolvePassword } from './setup/credentials';
import { resolveEndpoints } from './setup/readiness';

/** Use the same private endpoint and admin credential that ARTEX setup and readiness use. */
export async function resolveCampaignCredentials(environment: Environment): Promise<ArtexCredentials> {
  const home = artexHome(environment);
  const [endpoints, authentication] = await Promise.all([
    resolveEndpoints(home, environment),
    resolvePassword(home, environment),
  ]);
  return {
    ...resolveCredentials(environment),
    url: endpoints.url,
    ...(authentication.password ? { password: authentication.password } : {}),
  };
}
