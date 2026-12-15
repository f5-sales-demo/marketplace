import { ArtexClient, type ArtexClientOptions, type ArtexCredentials, resolveCredentials } from './client';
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

/** All installed operational tools share setup's private credential and endpoint. */
export async function createInstalledClient(
  environment: Environment,
  options: ArtexClientOptions = {},
): Promise<ArtexClient> {
  return new ArtexClient(await resolveCampaignCredentials(environment), options);
}
