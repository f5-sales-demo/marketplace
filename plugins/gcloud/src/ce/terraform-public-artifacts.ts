import type { GcpTerraformInputs } from './terraform-session';

/** Current signed artifact contracts for direct and observer-backed deployments. */
export const GCP_PUBLIC_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  configurationVersion: 2,
  versions: { terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.12' },
  providerLock:
    '# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/f5-sales-demo/xcsh" {\n  version     = "15.17.12"\n  constraints = "15.17.12"\n  hashes = [\n    "h1:Fu/tuqwG1Z+hDSc52z+XE5rxvqa9TNEzoJ+gAr9/Z/M=",\n    "zh:0ec6fde717eec576bbbf112fea6de764b37f7b68f156c5d3c83ab8fc39b63037",\n    "zh:292456a689d93a90d5fc676415f7d023ef5d3abf0f63414f4f93fc820510017d",\n    "zh:2e2c5e00f3818ebd33fe80490e0fa89e8874de3cf5f52a980dda2d5ca64ff8d2",\n    "zh:340aad458bbbc2cd00809af1460d48c183082ea1db965eea251b1828385edbd6",\n    "zh:7019498bd09b1e54883a55762b517cbcefd6acc8cccbd2fa97a91822e0ecc62a",\n    "zh:7c9101f514b1dbde10dc0ac28f00c3eb9d37c330c00b5f45966f1c3ec0cbe719",\n    "zh:7ce9bab44f117f7257f5e500049fec1635095e6db5409a1d628fed6ec355b901",\n    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",\n    "zh:9e8076de014402dbd020155e0502aa4decb345f20f7acc6c863b3429ae1c9972",\n    "zh:e9a0c0d6fa11b9a2e4f5c52462e4be648e2352cb74a10000b4d68193ade84a5d",\n    "zh:ff7fcdee11b36d3f1808d33ca0c18046373db20d11884b783664d7f82fbd2e06",\n  ]\n}\n\nprovider "registry.terraform.io/hashicorp/google" {\n  version     = "8.12.0"\n  constraints = "8.12.0"\n  hashes = [\n    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",\n    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",\n    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",\n    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",\n    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",\n    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",\n    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",\n    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",\n    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",\n    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",\n    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",\n    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",\n    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",\n  ]\n}\n',
  expectedLockSha256: 'sha256:18b715851e8ea176e7b0f11c270f2f0cd2c835a30d497e7676add5156eccfccc',
};
export const GCP_OBSERVER_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  ...GCP_PUBLIC_TERRAFORM_ARTIFACTS,
  configurationVersion: 3,
};

const packagedProfiles = [GCP_PUBLIC_TERRAFORM_ARTIFACTS, GCP_OBSERVER_TERRAFORM_ARTIFACTS];
for (const profile of packagedProfiles) {
  Object.freeze(profile.versions);
  Object.freeze(profile);
}
Object.freeze(packagedProfiles);

/** Accept only the current authenticated artifacts. */
export function resolveGcpTerraformArtifacts(input: unknown): Omit<GcpTerraformInputs, 'intent'> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Original packaged GCP artifacts required');
  const value = input as Partial<GcpTerraformInputs>;
  for (const profile of packagedProfiles) {
    if (
      value.configurationVersion === profile.configurationVersion &&
      value.versions?.terraform === profile.versions.terraform &&
      value.versions.google === profile.versions.google &&
      value.versions.xcsh === profile.versions.xcsh &&
      value.providerLock === profile.providerLock &&
      value.expectedLockSha256 === profile.expectedLockSha256
    )
      return profile;
  }
  throw new Error('Original packaged GCP artifact version or lock differs');
}
