import type { GcpTerraformInputs } from './terraform-session';

/** Current signed artifact contracts for direct and observer-backed deployments. */
export const GCP_PUBLIC_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  configurationVersion: 2,
  versions: { terraform: '1.17.3', google: '8.12.0', xcsh: '15.17.16' },
  providerLock:
    '# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/f5-sales-demo/xcsh" {\n  version     = "15.17.16"\n  constraints = "15.17.16"\n  hashes = [\n    "h1:1Jvqg0bDakYQAGS3DyDSRMqnZ+nVZ2xHWPMZe43+eMc=",\n    "zh:11911f780214f32f419d51b6b577b425e34bf623cd838dffa19902787306ad4a",\n    "zh:617a7bce7cedc31c248973b8d73ec9fa17448b85490f94abb6ff1416c317dcca",\n    "zh:73a240571538ab0c1d4be4f6e3875ef14a5e20db931b4137f8599b91f5ea4c7c",\n    "zh:74d1571628edccf005381c7410a8927a5a7583c341f8f02a3c787df96f4235c8",\n    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",\n    "zh:997732dd8c647873ba53ed2360559f501265f58d7d4cadf6306aa945cdb0f805",\n    "zh:adfb2c48b14381a559695f7e9a8de97327bdcc7523899d8556076138786cb12c",\n    "zh:ae6d4e298b42f205cb4e31225c382cb0afd929cebf1cbfd4ee53ba0956e6f5b0",\n    "zh:b2b8a0f21dd0fe3ac86e3120bdbb640a986d412a8239af0f3023a910743051dc",\n    "zh:c598bf9e79f4b1363de86fd4fa4beab98273e4603841cdafd69f6363576e131b",\n    "zh:fc200be3d3f4b27a41ac3bc89a320c4886ac19918e6560739bd19fedc53367aa",\n  ]\n}\n\nprovider "registry.terraform.io/hashicorp/google" {\n  version     = "8.12.0"\n  constraints = "8.12.0"\n  hashes = [\n    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",\n    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",\n    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",\n    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",\n    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",\n    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",\n    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",\n    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",\n    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",\n    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",\n    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",\n    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",\n    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",\n  ]\n}\n',
  expectedLockSha256: 'sha256:e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff',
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
