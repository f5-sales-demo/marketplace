# Marketplace release and installed presentation verification

## Salesforce CLI operator defaults

Managed MacBook xcsh 36.0.4 launched through its signed Homebrew executable.
The installed executable matched the immutable Homebrew provenance for xcsh
source `10f207bf2fe6bd528088fb7f329cc7d0dbfa110a`. The isolated project
install matched all 123 Salesforce 3.2.6 release files and executable bits at
`23d74a3b49bec23db62104a910a1b763ed1faa5f`.
[Salesforce release](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.6)
· [xcsh release](https://github.com/f5-sales-demo/xcsh/releases/tag/v36.0.4)

The attached observer from
[PR #2106](https://github.com/f5-sales-demo/marketplace/pull/2106) at
`87d2c224e06017e66cd6f0d3904bfdc40dacf6c5` stayed in the same native
session throughout readiness, arming, the reviewed turn, and shutdown.
All four required checks passed, and the tested tree matches merge
`ff7d252d38a7aaf0c8455b4403f3f7d8c521485f`.
The corporate LiteLLM turn read all 112 lines of installed CLI operator
guidance and ran one `sf_org_display` tool call. Both ordered steps
completed with matching call and result IDs. The tool used an empty
`target_org`, executed exactly `sf org display --json`, and returned
Connected for the independently bound default org. The command evidence
recorded zero withheld commands and the result contained zero CLI warnings.

The original collapsed transcript showed the agent's default-org connection
answer and explained that the check establishes CLI connectivity. The
collapsed tool card showed completion and its details control. This
receipt verifies the agent defaults. The separate tool defaults gate
remains open for a collapsed card that presents its domain result.

One shutdown event was recorded. The owned pane closed, and uninstall
removed the project registry entry and installed cache. Private scope,
transcript, journal, and scratch copies were removed after inspection.

## Cloudstatus 1.9.4 delivery

[PR #2064](https://github.com/f5-sales-demo/marketplace/pull/2064) passed
all four required checks and manifest validation.
[The plugin suite](https://github.com/f5-sales-demo/marketplace/actions/runs/51809298954)
ran at checked head `2500c4ade43bae16b8a1e70784f4936325b2af42`, whose
tree matched merge `bb0e161d5386df61667269bc00fbcf244c39ad77`. The exact
declared minimum runtime xcsh 23.5.1 passed 27 shell checks and 12 Bun
tests with 34 assertions. The shipped shell suite also passed at xcsh
23.9.3.

The [immutable Cloudstatus release](https://github.com/f5-sales-demo/marketplace/releases/tag/cloudstatus/v1.9.4)
resolves to that merge. The 37 archived plugin files matched their
paths, types, executable bits, and contents. The current catalog plugin
tree is `f2e41f7aadf95304593df7f6b0ee8fcc79411338`. The deterministic
`git archive --format=tar cloudstatus/v1.9.4 plugins/cloudstatus`
SHA-256 is
`690e3e19264c4447af13b248887be3b097cf7c0bb7e87a25513b628d1bfb70ae`.

The exact installed `overall-status` collector ran through verified
xcsh 36.0.4 RPC Bash on the NUC and iMac. Both runs returned All Systems
Operational from the public F5 Statuspage. The owned installations and
their scratch were removed. This collector evidence establishes the
bounded public read.

xcsh 36.0.4 treats the Marketplace Cloudstatus plugin as superseded by
the built-in `/cloud-status` command. Registry-only discovery omits the
old command and skills. An explicit `--plugin-dir` at the verified
installed tree exposes declarations for the legacy command and all
three skills. The separate native replacement and retirement work is
tracked in [xcsh #6723](https://github.com/f5-sales-demo/xcsh/issues/6723)
and [xcsh #6724](https://github.com/f5-sales-demo/xcsh/pull/6724).

On the managed MacBook, signed xcsh 36.0.4 loaded the 37 verified release
files using the explicit plugin directory. The existing corporate LiteLLM
route submitted `/cloudstatus:cloud-status status` once through xcsh RPC.
The guard admitted three shipped guidance reads and one exact Bash
collector. There were no extra calls. The F5 service returned All Systems
Operational, and the final answer preserved the status and public source.
This scoped acceptance ran the shipped operator guidance inline. The
delegated child path and legacy terminal presentation remain open.

On the managed MacBook, the independently verified Homebrew xcsh 36.0.4
ran the built-in `/cloud-status status` in a fresh credential-free profile
without a model. The native card showed All Systems Operational, eight
service groups, one current incident, 18 maintenance records, and an
uptime section loading independently. The public-status smoke passed.
Scoped views, history, watch, uptime interaction, and the active-context
Regional Edge workflow retain separate acceptance. The owned pane and
fresh profile were removed.

## Brand 1.2.3 and Docs Tools 1.3.4 delivery

Both content plugins resolve to immutable releases at
`bb0e161d5386df61667269bc00fbcf244c39ad77`. Their plugin trees match
current Marketplace main at `d11dabd44c9c032cfa2503dea6c579568f04bdab`
and the tested [PR #2064](https://github.com/f5-sales-demo/marketplace/pull/2064)
head `2500c4ade43bae16b8a1e70784f4936325b2af42`.
Required check, manifest, and cross-platform installer contexts passed.
The tested head passed nine shipped Brand checks and 13 shipped Docs
Tools checks with no skips. The hermetic validation and shared themed
renderer suites passed, including 40 expanded Brand frames and 24
expanded Docs Tools frames across widths and themes. These content
plugins use the shared workflow presentation.
The deterministic plugin tar SHA-256 values are:

- [Brand 1.2.3](https://github.com/f5-sales-demo/marketplace/releases/tag/brand/v1.2.3)
  `5e2aadac3e43699d2dd9e2ff9d7970f5b2e3bf209bd8dcb8b57e7717ebd1d046`
- [Docs Tools 1.3.4](https://github.com/f5-sales-demo/marketplace/releases/tag/docs-tools/v1.3.4)
  `5ab207fdc8e1b1161cf030cc6911619720afce2a32d833ee28b816f926bbd6ad`

Both credential-free project installs on the Ubuntu NUC used verified
xcsh 36.0.4. Installed package bytes and executable bits matched the
release. Native RPC discovery listed both Brand commands and three
skills, and both Docs Tools commands and its one skill. Plugin status
reported no integration for both content-only plugins.

On the managed MacBook, one task-owned project using the signed Homebrew
xcsh 36.0.4 executable installed both exact versions. Cache files and
executable modes matched the immutable release. Native RPC discovery
listed the same four commands and four skills. Content-only status
reported no integration for both packages. Both scoped entries, caches,
and the task profile were verified absent after uninstall.

The installed Brand suite passed seven structural checks and six collector
checks. The exact shipped Brand collector ran through Bash and Zsh on
both hosts and
reported five verified references, 45 colors, two font families, and zero
warnings. It reported that visual review and asset verification remained
outstanding. The installed Docs Tools suite passed 12 structural and
workflow checks. The owned installations were uninstalled and the removed
registrations and scratch were verified absent.

## KVM 3.2.7 host capability

Independent checks found no `/dev/kvm` on the ARM64 managed MacBook and
personal iMac. Both Macs report Apple Hypervisor support, which is a
different API. The Ubuntu 24.04.5 x86-64 NUC has a `/dev/kvm` device
readable and writable by the ordinary user, with the expected group
memberships and native commands. A direct `KVM_GET_API_VERSION` query
returned 12 without creating a VM. This establishes host capability.
The current daemon and socket states are independent of that check.

The [prior foundation receipt](marketplace-2099-foundation-20270102.md)
records the MacBook published setup result, an iMac candidate with the
same preflight, and the NUC reaching the Platform prerequisite with
zero setup effects. The
[immutable KVM 3.2.7 release](https://github.com/f5-sales-demo/marketplace/releases/tag/kvm/v3.2.7)
matches the current plugin source at
`dbf15de8d95c4853f35d1ea0cb16f0ce9f30b5d2`. Four shipped Python
contract tests and a TypeScript isolated factory check covered the
platform decision and controller boundary. Full service acceptance
still needs its own read or lifecycle receipt.

[Issue #2107](https://github.com/f5-sales-demo/marketplace/issues/2107)
tracks the separate Linux case where the platform is supported and the
host lacks virtualization exposed by the CPU or hypervisor.
