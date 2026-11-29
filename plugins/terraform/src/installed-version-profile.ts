/** Current authenticated artifact identities; process/live qualification remains separate. */
export const CURRENT_INSTALLED_GCP_VERSION_PROFILE = Object.freeze({
  terraformVersion: '1.17.2',
  googleVersion: '8.12.0',
  xcshVersion: '15.17.12',
  providerLockSha256: '18b715851e8ea176e7b0f11c270f2f0cd2c835a30d497e7676add5156eccfccc',
  terraformSha256: 'dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e',
  googleProviderSha256: '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0',
  xcProviderSha256: '6b824230418d6acfda3b44c7e8def6dee3cfc03f25ca3f0766b6d5cf528c661d',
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
