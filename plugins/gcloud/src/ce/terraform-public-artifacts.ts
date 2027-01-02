import type { GcpTerraformInputs } from './terraform-session';

/** Current signed artifact contracts for direct and observer-backed deployments. */
export const GCP_PUBLIC_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  configurationVersion: 2,
  versions: { terraform: '1.17.3', google: '8.12.0', xcsh: '15.17.23' },
  providerLock:
    '# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/f5-sales-demo/xcsh" {\n  version     = "15.17.23"\n  constraints = "15.17.23"\n  hashes = [\n    "h1:MWyIJhExvJ3MamKIV724hItiCsLoNoTzpkwRkTtIy6A=",\n    "zh:058b67318e76ca3a751f9a0bb8d91ff2cb2cbc52459073b76e34d4f7fd3e02d8",\n    "zh:0b3b8f463de862ed6c8752e49e76c958323fd879582d51c01c827c1970d11bae",\n    "zh:282b83d7d0e421578f6791b359732088f503940b61aa6586bc153a04df71a0ef",\n    "zh:3e93352eba7b2e9ffcdb712c2a4ac969b5d5b6a41854a757f3226bd40a3bdb24",\n    "zh:5897ccc21005ed4418439f528dfd0c63bc814f9ee737ce4e7058675413070485",\n    "zh:6974a3f679cec880f8d3129c29f81009c2261b994582f29e6b692da3b16f052e",\n    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",\n    "zh:9cdb3667c1b3e733ddbb878c71f3d7e4943f183444f4869c503cb0557ea860d8",\n    "zh:a66df29341a787644f55d9a689972d599149f0c6995aee5bab6056494f031f4e",\n    "zh:bef9ef9561896d9f7408e35338d0637424842f961bcd5cfee21796799a77d8f9",\n    "zh:c83994f2194b90fd5c7458729163c2ba97f40976fad4f6b44ffdc52f92cbf8ff",\n  ]\n}\n\nprovider "registry.terraform.io/hashicorp/google" {\n  version     = "8.12.0"\n  constraints = "8.12.0"\n  hashes = [\n    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",\n    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",\n    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",\n    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",\n    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",\n    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",\n    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",\n    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",\n    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",\n    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",\n    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",\n    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",\n    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",\n  ]\n}\n',
  expectedLockSha256: 'sha256:62efb42f65eabaaa5c54e260146db3feb5e3fd726be43abfc5368f00b9608b70',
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
