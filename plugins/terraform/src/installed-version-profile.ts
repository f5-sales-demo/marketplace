/** Current authenticated artifact identities; process/live qualification remains separate. */
export const CURRENT_INSTALLED_GCP_VERSION_PROFILE = Object.freeze({
  terraformVersion: '1.17.2',
  googleVersion: '8.12.0',
  xcshVersion: '15.17.13',
  providerLockSha256: '46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
  terraformSha256: 'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
  googleProviderSha256: '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0',
  xcProviderSha256: 'ee7ae9f6f24c648aca6ba333133e022479a86b2f40679c5551235963fef4b71e',
} as const);

export type InstalledGcpVersionProfile = typeof CURRENT_INSTALLED_GCP_VERSION_PROFILE;
export interface InstalledGcpVersionBinding {
  readonly terraformVersion: string;
  readonly providerLockSha256: string;
}
export function resolveInstalledGcpVersionProfile(input: InstalledGcpVersionBinding): InstalledGcpVersionProfile {
  if (
    input.terraformVersion !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.terraformVersion ||
    input.providerLockSha256 !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.providerLockSha256
  )
    throw new Error('Current installed GCP runtime version and provider lock required');
  return CURRENT_INSTALLED_GCP_VERSION_PROFILE;
}
export function resolveInstalledGcpExecutableProfile(
  terraformSha256: string,
  googleProviderSha256?: string,
): InstalledGcpVersionProfile {
  if (
    terraformSha256 !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.terraformSha256 ||
    (googleProviderSha256 !== undefined &&
      googleProviderSha256 !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.googleProviderSha256)
  )
    throw new Error('Current Terraform and Google executable identities required');
  return CURRENT_INSTALLED_GCP_VERSION_PROFILE;
}
/** Original reference identity prevents copied or mixed tuples from entering current execution. */
export type OriginalXcshCreationProfile = InstalledGcpVersionProfile;
export function isOriginalCreationScopeProfile(
  profile: InstalledGcpVersionProfile,
): profile is OriginalXcshCreationProfile {
  return profile === CURRENT_INSTALLED_GCP_VERSION_PROFILE;
}
export function resolveInstalledXcshCreationExecutableProfile(
  terraformSha256: string,
  xcshSha256: string,
): OriginalXcshCreationProfile {
  if (
    terraformSha256 !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.terraformSha256 ||
    xcshSha256 !== CURRENT_INSTALLED_GCP_VERSION_PROFILE.xcProviderSha256
  )
    throw new Error('Current qualified XC creation executable pair required');
  return CURRENT_INSTALLED_GCP_VERSION_PROFILE;
}
