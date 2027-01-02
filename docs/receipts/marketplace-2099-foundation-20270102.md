# Marketplace presentation foundation requalification

The checks used Marketplace source `6256a9848f4b3a78b835388fa9612486207aeb62`.
The [canonical task list](../marketplace-presentation-todo.md) links each outcome
to its gate. The [parity inventory](../../PLUGIN-FEATURES.md#delivery-and-installed-evidence)
records the separate release and installed lifecycle evidence for the five plugins.

## Shared inventory and matrix

On the Ubuntu workstation, Bun 1.5.0 and the frozen published xcsh 36.0.4
validation package passed the following commands.

```sh
TRACKER_ACTION=check bun test tests/presentation-tracker.test.ts
TRACKER_ACTION=check bun test scripts/presentation-inventory.test.ts
```

The tracker unit suite passed nine tests and 25 assertions. It exercised
duplicate and missing IDs and rejection of incomplete VERIFIED receipts or
provenance. The inventory test passed 542 assertions and reconciled 25 catalog
plugins, 362 actual source registrations and shipped surfaces, and 3,075 active
tasks. The 151 retired IDs remain preserved. No ID duplicates an active or
retired row. Discovery loads plugin source through a synthetic installed
registry with execution and network denied.

The managed MacBook's Homebrew xcsh 36.0.4 launcher resolved to release source
`10f207bf2fe6bd528088fb7f329cc7d0dbfa110a`. Its CLI SHA-256 was
`d9430877e6644af9b1f7137a3d1b773e8db1326ab96fd908948b40e412cdb61d`.
The native addon matched the release digest. Strict code-signature and
Gatekeeper checks passed before launch. The Ubuntu workstation executable
matched immutable xcsh 35.6.1, source `9998e86f5ba954d9e4db1cbf2d9074940dccc21a`
and CLI SHA-256 `57b7f9097ebb07c66fd6733861bb5d27ac0d54e6a19834bab69d38c16a4bc7f8`.
The table records enabled Marketplace entries reported by each verified default
installation. These observations establish the installed version inventory.

<!-- markdownlint-disable MD013 -->

| Host | Enabled Marketplace entries |
| --- | --- |
| Managed MacBook, xcsh 36.0.4 | AWS 2.3.2, Azure 4.6.1, Brand 1.2.1, Chrome 1.3.6, Cloudstatus 1.9.2, Docs Pipeline 1.2.1, Docs Tools 1.3.1, Google Cloud 1.6.1, GitHub 3.3.5, GitLab 1.5.2, Herdr 1.3.3, MEDDPICC 7.8.3, OSINT Framework 1.2.1, Platform 6.2.1, Sales Engineer 1.2.3, Salesforce 3.2.3, Terraform 2.3.1 |
| Ubuntu workstation, xcsh 35.6.1 | Ansible 0.1.0, Artex 0.4.0, ASM Migration 2.3.2, AWS 2.3.2, Azure 4.6.1, Brand 1.2.1, Cloudstatus 1.9.2, Devcontainer 1.4.0 (retired catalog entry), Docs Pipeline 1.2.1, Docs Tools 1.3.1, Firecrawl 1.4.2, Google Cloud 1.6.1, Ghostty 1.2.1, GitHub 3.3.1, GitLab 1.5.2, Herdr 1.3.3, KVM 3.2.1, MEDDPICC 7.8.2, OSINT Framework 1.2.1, Platform 6.2.1, Sales Engineer 1.2.2, Salesforce 2.3.15, Terraform 2.3.1, Xorg 1.3.1, Zoom 1.3.2 |

<!-- markdownlint-enable MD013 -->

## Salesforce contract and renderer ownership

The historical [Salesforce native receipt](salesforce-native-baseline-20261018.md)
binds `salesforce/v2.3.11` to `917143c428206f5876debf727e666d999fb81b80`.
The tag still resolves to that commit and its manifest reports 2.3.11.
GitHub reports the historical release as mutable.
The receipt documents all six then-exposed tools with xcsh 23.6.8 on the
managed MacBook. It records 780 fixture frames, 4,375 viewport pages, and
360 live native frames. The historical checks reconstructed exact commands in
Bash and Zsh, retained grouped amounts and literal values, and observed 38
fixture and 374 live progress refreshes with none after completion.

The current Salesforce source checks used the published 36.0.4 host package on
Ubuntu. Five Salesforce renderer, command, default, outcome, and adoption test
files passed 35 tests and 1,630 assertions. Fixtures exercised the six historical
tool names across 48 width, theme, symbol, and expansion combinations. They
preserved grouped amounts, stated currencies, zero and false values, and literal
Bash and Zsh arguments. Probes observed progress advancement and no refreshes
after completion, cancellation, shutdown, or replacement, including after late
updates. The native capture and lifecycle source suites passed six tests.
The macOS-specific capability check used its built-in platform condition.

The ownership suite rejects imperative rendering, runtime-internal or
cross-plugin renderer imports, and copied private Salesforce layout code.
Seventeen shared workflow tests passed with 2,824 assertions through public
runtime components across 11 adapters. The current source check exercised the
five parity adapters. The historical native receipt and current source fixture
results apply to their recorded versions and scopes.

## Parity delivery checks

All five release tags are immutable, resolve to the recorded merge commits,
and are ancestors of the audited Marketplace branch. Each tagged plugin
manifest matches its published catalog version. On Ubuntu, the SHA-256 of
`git archive --format=tar TAG plugins/PLUGIN` matched every digest in the
[parity inventory](../../PLUGIN-FEATURES.md#delivery-and-installed-evidence).
GitHub reported success for all 20 required checks across
[GitLab](https://github.com/f5-sales-demo/marketplace/pull/2092),
[Google Cloud](https://github.com/f5-sales-demo/marketplace/pull/2093),
[AWS](https://github.com/f5-sales-demo/marketplace/pull/2094),
[Salesforce](https://github.com/f5-sales-demo/marketplace/pull/2095), and
[KVM](https://github.com/f5-sales-demo/marketplace/pull/2096).
The parity inventory records focused and runtime-minimum results and confirms
retirement of the five delivery worktrees.

The KVM 3.2.7 published cache resolved on the managed MacBook and on the Ubuntu
NUC with Platform installed. The MacBook setup returned `unsupported_host`
with zero steps. The iMac candidate used the same host-check code and manifest
and returned the same outcome. On the NUC the native prerequisites passed, and
the isolated setup stopped at Platform authentication as expected.

A fresh read of the fixed GitLab.com identity endpoint on the Ubuntu workstation
and managed MacBook returned HTTP 401 with the existing grants. The prior
`invalid_grant` result remains in the parity inventory. Live project acceptance
requires renewing the authorized GitLab.com grant and verifying the bound
account before project reads.

Task-owned inventory and source-validation directories were removed and checked
on Ubuntu. The default installed registries remained in place. Existing
historical receipts retain their original versions and outcomes.

## Salesforce status capture

On the managed MacBook, the signed xcsh 36.0.4 launcher installed the published
Salesforce 3.2.5 plugin in a disposable project. The cached files matched the
immutable plugin tree at `228ef62209252240de1a33bed578b47eba1b077a`.
The task-owned Herdr pane displayed Salesforce readiness after
`xcsh plugin status salesforce@f5-sales-demo-marketplace --scope project`.
The invocation exited successfully and the captured text showed the Salesforce
label and ready state. Inspection checked for credential patterns before
reporting. The first inspection expected JSON from the pane reader. The replay
inspected its plain terminal text and passed. Both panes and disposable
project installations were removed. This capture covers the status surface.

## Salesforce Linux host check

The Ubuntu 24.04 x86-64 NUC used the official xcsh 36.0.4 Linux executable.
The release source was `10f207bf2fe6bd528088fb7f329cc7d0dbfa110a`, and its
asset and provenance digests passed before launch. The executable SHA-256 was
`c3967889a9ebd1f016b84a68489d3180ec46372f0b47e24adec7fea187106426`.
Two isolated install, status, and uninstall cycles used Salesforce 3.2.5.
The caches matched the exact release and both status probes reported the
expected `setup_required / cli_missing` in the credential-free fixture.
There were zero installer or browser attempts. Registry and cache entries
disappeared after each uninstall. The fixture and temporary runtime were removed.

The NUC's existing verified xcsh 35.6.1 rejected the current catalog
`guidedSetup` field before installation. The 36.0.4 replay passed. These
operations qualified Linux cache loading and lifecycle reporting. Live
Salesforce service acceptance uses the managed MacBook.
