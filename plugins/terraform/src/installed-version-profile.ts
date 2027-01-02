/** Current authenticated artifact identities; process/live qualification remains separate. */
export const CURRENT_INSTALLED_GCP_VERSION_PROFILE = Object.freeze({
  terraformVersion: '1.17.3',
  googleVersion: '8.12.0',
  xcshVersion: '15.17.23',
  providerLockSha256: '62efb42f65eabaaa5c54e260146db3feb5e3fd726be43abfc5368f00b9608b70',
  terraformSha256: '1adb12a74e822f9e41db5716c1b07e361bd488aaf984d5bb6b315ec07b2b7525',
  googleProviderSha256: '97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0',
  xcProviderSha256: 'af84ea1ec6f837e9b600c699180d32917d2f8b4365fdad29c25213c03821f373',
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
