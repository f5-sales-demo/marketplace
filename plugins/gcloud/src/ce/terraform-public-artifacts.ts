import type { GcpTerraformInputs } from './terraform-session';

/** Current signed artifact contracts for direct and observer-backed deployments. */
export const GCP_PUBLIC_TERRAFORM_ARTIFACTS: Omit<GcpTerraformInputs, 'intent'> = {
  configurationVersion: 2,
  versions: { terraform: '1.17.2', google: '8.12.0', xcsh: '15.17.14' },
  providerLock:
    '# This file is maintained automatically by "terraform init".\n# Manual edits may be lost in future updates.\n\nprovider "registry.terraform.io/f5-sales-demo/xcsh" {\n  version     = "15.17.14"\n  constraints = "15.17.14"\n  hashes = [\n    "h1:mW6M5S2X9xlY2cu0E4gAMyNldWrdHqIfaRG3TgSJVs4=",\n    "zh:0130f7f70f54395260a40a01420066230f79797b4e4cbc3028bf42c1146480d5",\n    "zh:1e141fcf4d6af0b7bccfa87f2ea4e90e709fa300468653d75dff3c1cb16be110",\n    "zh:47cff884ad4741ee5c034a25e29b8d5226ea1b7309c6253dfcf195e6767b5d59",\n    "zh:547f351c59480a870974d6be17f821cbaccf2c394ee3c8b529e4318c01f28ac4",\n    "zh:5ec86560965d8553b5ed84614b5b9c4f633e2ff4106ada32b35403acd270eacf",\n    "zh:71689724df348c3f2cac198efe4384dd0b4c6e7e3cd2de22f84a5b4745bdf3ee",\n    "zh:815d44b41391ee39c4d825d22696d39d1e8479b863d94fd274608e063227e66e",\n    "zh:888d0bb917a7f8ea6d1594610130955e342f63d62626ec7a158ea00f32d6c2fa",\n    "zh:9148fab1aa5da81adeea15671797e601d59cb2e2f2cc22a19074a2de69a142f4",\n    "zh:95513584b227b9c7923e641aae986935821077b1eb4116845b5312ac412bbc72",\n    "zh:fa580334343ddfeba36445b178589fe8a3369daab52c5c895799137a66b0cf77",\n  ]\n}\n\nprovider "registry.terraform.io/hashicorp/google" {\n  version     = "8.12.0"\n  constraints = "8.12.0"\n  hashes = [\n    "h1:es4kOf5hndCahoF3bLHmsLKX93JpkeuThvKQ4Pnm6m8=",\n    "zh:0b486637c4f4a2ff260dcf98e0ab74aa2655884c27df909fc79de9c2829ea6ef",\n    "zh:0b9c04d4bb269389d799f6b871877172d13cd059571768c6c36b28cf297b6fba",\n    "zh:0c63d340b3fda4156bccbd4f02e8ef7d320bea75bd1706573a90851e00129c47",\n    "zh:20371948b3d7f0469f2ad99608d9626a816127c9eb1b4cd007f09e1f68878728",\n    "zh:2a6d9c60699366894da043e604ebe5fee9246bb01bef73ebd100d3dbaf3e5e34",\n    "zh:47aa133c201e1edd2d1eb789f2ef4ccc769fdb49d5000b042280c2ac37acf368",\n    "zh:58e2910ee0625ecd352c2e55050ed35771ed7860dd1e738ee4b53eab695a2ee8",\n    "zh:84a44faf0dc811e48a8590e244c02ffff4a6a10095a4bc869979e7b0e94ae46d",\n    "zh:b8f42d7d79776b54d37c93b51a3f10ae45425fb91fb182bcb2a966e1bd52bdad",\n    "zh:eddf30f53a99381388ff25702ed0c727586deb8c502cd5af395dc98afb217a49",\n    "zh:f569b65999264a9416862bca5cd2a6177d94ccb0424f3a4ef424428912b9cb3c",\n    "zh:f79b40a9d29763535baed6de1cd0d42960059916a1723f8fb4af8a2801dd2f4c",\n  ]\n}\n',
  expectedLockSha256: 'sha256:115e3eaecff046aaa85e2aa7fde5f1177b6a58c7baeb7ae7f2ed515b84e9a387',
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
