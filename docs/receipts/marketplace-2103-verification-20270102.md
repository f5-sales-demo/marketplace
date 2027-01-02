# Marketplace release and service verification

The task list was checked against Marketplace source
`23d74a3b49bec23db62104a910a1b763ed1faa5f`. The
[canonical tracker](../marketplace-presentation-todo.md) records each outcome.

## Shared prerequisites

Bun 1.5.0 and frozen published xcsh 36.0.4 ran 74 tests with 5,071 assertions
on Ubuntu at PR #2102 head `67063ac793827eba8753f97b4b9b26d5dcfe29de`.
That commit and the delivered merge have identical Git trees.

- Tracker, ownership, and inventory passed 12 tests with 578 assertions.
  The inventory matched 25 plugins, 362 surfaces, and 3,075 active tasks.
- Common workflow rendering passed 17 tests with 2,824 assertions.
- Salesforce rendering, progress, and command copying passed 35 tests with
  1,630 assertions.
- Capture contract and lifecycle observer fixtures passed 10 tests with
  39 assertions.

The first inventory attempt failed in a selected-runtime subprocess without
diagnostics under an alternate restricted fixture. A credential-free replay
with IPv4 and IPv6 sockets denied passed through the repository validator.
Both fixtures were removed. The managed MacBook's verified xcsh 36.0.4
listed 17 enabled Marketplace entries and the Ubuntu workstation's verified
35.6.1 listed 25. Their executable digests matched the installed versions
recorded in the [foundation receipt](marketplace-2099-foundation-20270102.md).

The [Salesforce 2.3.11 native receipt](salesforce-native-baseline-20261018.md)
still resolves to `917143c428206f5876debf727e666d999fb81b80`. Its recorded
native viewport and service results apply to that historical version. The
current fixture checks above establish source registration, ownership, matrix,
and renderer behavior through the published SDK.

## Salesforce 3.2.6 delivery

[PR #2102](https://github.com/f5-sales-demo/marketplace/pull/2102) passed the
four required checks and merged as `23d74a3b49bec23db62104a910a1b763ed1faa5f`.
The [immutable release](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.6)
resolves to that merge. The deterministic plugin archive SHA-256 is
`e612b53851743feaf9a61d2c67e4a9173315a1694cd3d5e862f0f1f7cfa24ff8`.
The [source receipt](marketplace-2101-cli-operator-20270102.md) records the
failing-first tool permission regression, 30 shell checks, and 429 minimum
runtime tests at xcsh 25.2.0.

An independent credential-free Ubuntu fixture loaded eight actual Salesforce
registrations through the published xcsh 36.0.4 SDK and its ordinary plugin
discovery. The previous allowlist activated none of the three typed reads.
The updated declaration made all three active and preparable. The native raw
executor and two record-write tools stayed inactive and undiscoverable.
Kernel guards and the process trace verified that the fixture made no
successful network connection or Salesforce CLI invocation.

## Additional delivery checks

The following release tags are immutable and their plugin trees matched the
current catalog. The tested PR head tree matched the corresponding merged
tree in each case. Required CI contexts and manifest validation passed.
On the Ubuntu workstation the deterministic archive was computed using
`git archive --format=tar TAG plugins/PLUGIN`. Downloaded source files
and executable bits matched the tagged package. Local tests ran with
credential-free fixtures and external provider CLIs excluded.

<!-- markdownlint-disable MD013 -->

| Plugin | Merge source and reviewed PR | Minimum runtime and tests | Plugin archive SHA-256 |
| --- | --- | --- | --- |
| Azure 4.7.6 | `418007a7423babf4ca9bddb56bb83b13cfa622d7` [#2078](https://github.com/f5-sales-demo/marketplace/pull/2078) | 23.8.0, 317 tests and 824 assertions | `5baa36021a3c8883bc9cbf7e1ab4d2a0f6d7b2d6a704c6ad55ba713305f8a0ee` |
| GitHub 3.4.2 | `f4544b5f51cb16d3b8f42fbbebf543c08a65a1a4` [#2076](https://github.com/f5-sales-demo/marketplace/pull/2076) | 23.5.1, 74 tests and 246 assertions | `7d7117d236d03eced9a38a1ed90b88d1e48dae880888c2146efa5c56319c4fbb` |
| Platform 6.2.7 | `04465568cdbb0e8d0df1f41fd5979cbd898a9ae1` [#2084](https://github.com/f5-sales-demo/marketplace/pull/2084) | 23.5.1, 48 tests and 126 assertions | `42a5b90f4877c6a043f7f2ed8bad9be7fb96a2b2e9b8f1af24ea8b7d5a4a4bc5` |

<!-- markdownlint-enable MD013 -->

Platform also passed the 48 tests with xcsh 36.0.4, all 17 shell checks,
and both manifest and generated catalog validation. Temporary checkouts,
dependencies, and downloaded archives were removed.

## Google Cloud service and AWS authentication

On the Ubuntu workstation, the released Google Cloud 1.7.0 cache matched its
immutable tree at `1c176ca97c0d2e63897fc0b97d7ee367e7246a98`.
The isolated installer used the official xcsh 36.0.4 Linux executable. It
matched the release binary and provenance digests before launch.
The published xcsh 36.0.4 SDK hosted the shipped `gcp_project_identity` and
`gcloud_compute_instances_list` typed handlers from that installed cache.
Fresh authorization checks bound the previously approved project. The only
two admitted native subprocesses verified the ACTIVE project identity and
completed a scoped compute list limited to one result. The project identity
held through both reads. The controlled executor kept raw service results
private. No model calls or writes occurred. Uninstall and absence of the
disposable registry entries, cache, runtime, and SDK files were verified.

For AWS, fresh verification of the existing workstation SSO authorization
returned `human_authentication_required` and
`macbook_supervision_required` before any released service tool ran. The
next step is to renew the approved AWS SSO profile through the managed
MacBook work browser, validate the resulting STS scope, and replay the
installed typed reads. GitLab live authorization remains independently
blocked in the tracker.

## Salesforce release host checks

The signed xcsh 36.0.4 launcher on the managed MacBook ran two project-scope
install, status, setup, and uninstall cycles against the immutable Salesforce
3.2.6 release. Both caches matched the tag. Status was ready with the existing
org and setup reported zero effects. Independent Salesforce CLI org display,
User describe, and a query scoped to the authenticated username succeeded in
the same org. The disposable project and both installed caches were removed.

The Ubuntu 24.04.5 x86-64 NUC used the verified 36.0.4 Linux executable with the
same immutable catalog. Two isolated cache cycles matched the release and
reported the expected `setup_required / cli_missing` state. The provider and
installer executables were excluded. Both uninstalls removed the temporary
cache and registry entries, and the normal registry hash held. The temporary
Linux executable and fixture were removed. The release delivery worktree and
its source validation files were also removed.

## Salesforce CLI operator capture and service read

On the managed MacBook, signed xcsh 36.0.4 loaded the isolated Salesforce
3.2.6 cache from its installed path. All cache bytes matched the immutable tag.
The same native session reported Salesforce ready before the prompt. A guarded
corporate LiteLLM turn read all 112 lines of the installed
`agents/cli-operator.md`. The read matched the tagged file byte for byte.

The turn called `sf_org_display` once. The exact wire argument was an empty
`target_org`. The shipped tool accepts an optional string and uses the same
default-org branch for an omitted value and the exact empty string. The
observer allowed only those forms and verified the bound default org. The
tool's command evidence contained exactly `["sf", "org", "display", "--json"]`
with zero withheld commands. Its connected org matched the independently
verified default. The native terminal capture included the completed tool and
conclusion. The final response reported the read-only scope and exact JSON
arguments without private identifiers.

The earlier 3.2.5 replay read the full guide and hit the original guard's
omitted-argument requirement. It executed zero display commands. Two initial
cold-start attempts stopped at readiness before dispatch. The passing replay
registered the plugin through its installed path, attached the observer to the
real extensions, and established readiness in the same session. It used the
direct guidance path. Layout, separate failure states, and nested model
delegation still require their own observations.

The signed process exited zero after one shutdown event. The owned pane
closed. Both disposable installed caches were gone after uninstall, and all
private captures and verification scratch were removed.
