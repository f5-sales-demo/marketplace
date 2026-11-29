import type { GcpTerraformInputs } from './terraform-session';

/** Current signed artifact contracts for direct and observer-backed deployments. */
export const GCP_PUBLIC_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  configurationVersion: 2,
  versions: { terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.13' },
  providerLock:
    '# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/f5-sales-demo/xcsh" {\n  version     = "15.17.13"\n  constraints = "15.17.13"\n  hashes = [\n    "h1:UaGdu54xbVgOmyDeLQOsdy1mM15v+eqngs5iWB+OgFk=",\n    "zh:45f7fbbbcfe9c79421c2666cae9ca6cbe58d58154864e60ffd08b65a15378ff3",\n    "zh:64fe170403e434614f7b45def1ebcc6aebc69bdb930bb53711fbaacbeec19e64",\n    "zh:6d927d9dd4c29d70564ce7315611ee501de0b12c5fd509e11a1cfab2fa544fc4",\n    "zh:9360de7c4b03594e65feaa9e1ebfad5579eead97e6f91f2c521ffa04909a1268",\n    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",\n    "zh:9fa74482fe1693daf0019a865c7fe16fc1f4cc4ea5f33f5fe05961d90c14747f",\n    "zh:bc183c62749b67c51c58590112fcd34c7efae5fd226858818faefeba4305c5a0",\n    "zh:d4eedccdbd8d667d01e030d1524ac9170b5d2eebc85ca7d8714a542a658f4a86",\n    "zh:e23035e5d416227061cbf9dd03a48e25f1e7685e1941b8603c03af5687c55fb5",\n    "zh:fa8f043c208dc5fbc3e7f83e914caa3c76a96d808b3482b981565aca4d7d5a41",\n    "zh:fd71268d89b86e4854ab62f6638452f625013cf333292d9f31b0539a278d49a9",\n  ]\n}\n\nprovider "registry.terraform.io/hashicorp/google" {\n  version     = "8.12.0"\n  constraints = "8.12.0"\n  hashes = [\n    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",\n    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",\n    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",\n    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",\n    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",\n    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",\n    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",\n    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",\n    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",\n    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",\n    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",\n    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",\n    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",\n  ]\n}\n',
  expectedLockSha256: 'sha256:46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d',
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
