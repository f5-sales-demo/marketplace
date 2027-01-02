# Salesforce CLI operator and Marketplace host checks

## Delegated Salesforce reads

The Salesforce CLI operator's shipped guidance calls for `sf_org_display`,
`sf_query`, and `sf_describe`. The child tool allowlist now includes those
three typed reads. The permission regression failed against Salesforce 3.2.5
with `cli-operator missing allowed tool: sf_org_display` and passed with the
3.2.6 candidate. The check also confirms that the agent declares neither
raw Salesforce execution nor the record-write tools.

Bun 1.5.0 on the Ubuntu workstation passed all 30 Salesforce shell checks and
all 429 minimum-runtime tests at xcsh 25.2.0. The published xcsh 36.0.4
agent-permission validator passed for all 23 agent definitions. The
inventory test used the same package and found 25 plugins, 362
surfaces, and 3,075 active tasks. Tracker checks passed after regenerating the
Salesforce input fingerprints. Prior qualification receipts remain in the
tracker. A current installed capture requires replay against the released
plugin version.

## AWS, Google Cloud, and GitLab host checks

Both hosts used Marketplace catalog commit
`be0413d0b82248df508de1b77de937801b93ceaa` and published xcsh 36.0.4 at
`10f207bf2fe6bd528088fb7f329cc7d0dbfa110a`. The managed MacBook's Homebrew
CLI SHA-256 was `d9430877e6644af9b1f7137a3d1b773e8db1326ab96fd908948b40e412cdb61d`.
The native addon matched its official digest. Strict signature verification
and Gatekeeper assessment passed. The Ubuntu 24.04 x86-64 NUC CLI matched
the Linux release SHA-256 `c3967889a9ebd1f016b84a68489d3180ec46372f0b47e24adec7fea187106426`,
and the provenance digest was verified before launch.

| Plugin | Immutable release source | Result on each host |
| --- | --- | --- |
| AWS 2.4.0 | `cadb7de3d23aaecb3fb19598ca3afbbb581276f5` | Two successful cache, status, and uninstall cycles |
| Google Cloud 1.7.0 | `1c176ca97c0d2e63897fc0b97d7ee367e7246a98` | Two successful cache, status, and uninstall cycles |
| GitLab 1.6.0 | `be24320baaa97d0243541828c5db9a27442657b5` | Two successful cache, status, and uninstall cycles |

Each cycle used a disposable user registry. The installed bytes matched the
plugin tag, status returned the expected `setup_required / cli_missing`, and
uninstall removed the registry entry and cache. Batch install and a restricted
PATH kept package managers and provider CLIs out of the fixture. The normal
registries matched their starting hashes. Both test roots and the temporary
Linux executable were removed and checked for absence. These runs establish
the host and cache outcomes. The live GitLab.com read gate remains blocked
pending renewed authorization.
