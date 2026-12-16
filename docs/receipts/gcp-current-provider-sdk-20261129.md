<!-- markdownlint-disable MD013 MD060 -->
# Current GCP provider and SDK source qualification

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.
Delivery: draft <https://github.com/f5-sales-demo/marketplace/pull/1698>.
This is a source-qualification receipt. Full issue acceptance remains incomplete.

## Current artifact selection

Latest stable selection has no release-age delay. The active candidate is
GCloud 1.7.109, Platform 6.3.50 and Terraform 2.4.211.

| Component | Current selection | Verified authority |
| --- | --- | --- |
| Terraform CLI | 1.17.2 | Official current-release metadata and executable digest `dbfef0be43ba2117481be510d3b83a2d8cdfa6ae7ec69c5aeb04b3947956ff7e` |
| Google provider | 8.12.0 | Current stable registry inventory, normal signed installation and executable digest `97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0` |
| XC provider | 15.17.13 | Immutable release at `2119544d071c4f8c55066353db75d7d17fcc3ffd`, normal signed installation and executable digest `ee7ae9f6f24c648aca6ba333133e022479a86b2f40679c5551235963fef4b71e` |
| Provider lock | Current exact two-provider lock | Normal Terraform initialization produced digest `46a6676fe0c295df3502eeb9de8823316122f971a66d47caaadd8c8cb2fdfa0d` |
| xcsh SDK | 25.2.5 | Published stable npm metadata, normal project dependency installation and lock verification |
| API corpus | v12.5.4 / contract 7.4.0 | Current immutable publication; original operational admission holds remain |

The provider source delta changes scanner files only. Its canonical documentation
archive is unchanged. Actual provider-schema output matches digest
`0ec08dc6886cf059a75db7462d33286ed24963536f09a96cde7d224ca28f2c30`.
The existing SLI-only Site SSH schema mapping remains a configuration mapping;
it does not establish GCP guest authentication or health.

Active TypeScript and Python consumers now select only the current XC executable
and lock. Tests reject the immediately preceding tuple, copied profile identities
and unknown digests. No migration or historical execution fallback was added.
Historical receipts and frozen cleanup executors retain their original bytes.

The three GCP plugin manifests, peer requirements and development graphs now use
SDK 25.2.5. The validation runtime uses the same SDK. Changed F5 packages have no
installation hooks; external direct SDK dependency versions are unchanged.
The supported Puppeteer download-skip setting avoids an unused browser download.
Other plugin-family dependency lanes remain attributed to their separate work.

## Verification frontier

Failing-first current-profile tests reported zero passes and three failures.
Cross-consumer tests then reported ten passes and eleven failures before the
production tuple changed. Current source, Python and compiled consumers pass
after the normal runtime build refreshed source pins and bundled metadata.

| Gate | Verified current evidence | Remaining work |
| --- | --- | --- |
| GCloud source | Full 776 tests pass with current SDK/provider inputs | Current installed and live qualification |
| Python creation reader | 50 tests, Pylint 10/10 and Ruff pass | Real original-provider/guest evidence |
| SDK dependency contract | Current manifest, lock, installed graph and shell regressions pass | Published user installation |
| Compiled shared bridge | 21 tests pass using rebuilt current bundles | Actual deployment and cleanup worker composition |
| Types | All three plugin typechecks pass | Current delivered CI |
| Broader source | Full Terraform 1,318, Platform 358 and validation 27 tests pass, zero failures | Current delivered CI and installed/live behavior |
| Installation/runtime | Prior current staging and ordinary Ubuntu runtime receipts retain their own versions | Install this changed candidate and exercise actual registered tools |
| Live feature completion | No cloud campaign submitted during this qualification | All original lifecycle, networking, guest, traffic, recovery and cleanup gates |
| Delivery | Prior marketplace commit `2c4536de` passes observed CI | Current candidate review, CI, merge, qualified publication and downloaded/installed smoke |

The dedicated Ubuntu default selects verified Terraform 1.17.2 in fresh SSH
sessions. The requested user CLI pointer and selective path entry changed;
other audited executable selections and old bundle bytes are unchanged.

The companion runtime repair preserves canonical certificate-issuer identifiers
and retains the strict placeholder scan without adding a file exemption.
Its 25 hygiene/source-audit tests and workspace checks pass; source
`a7c98ef9600c817e4b355dddc8bb6a6b9251f4d4` is delivered in draft
<https://github.com/f5-sales-demo/xcsh/pull/5278>, linked with Closes #5277.
Its new CI remains separate from source verification.

## Retention and acceptance boundaries

Completed task scratch is removed. One current bundle set, current dependency
graphs, compressed corpora and compact private receipts remain for unfinished
source, installation and release qualification. Original full-suite fixture data was removed by its owning workflow after all
child tests completed. Independent absence verification confirms cleanup. No complete workspace or history snapshot was added.

The earlier corpus cleanup removed 813,014,462 bytes of verified downloaded inputs
and expanded SQLite after confirming producer closure, digests and no readers.
That receipt does not establish cleanup of any cloud campaign.

All original native/Terraform single-node and three-node operations, networking
profiles, attributed bootstrap/VPM/container capture, content-verified traffic,
120-second recovery, interruption, typed teardown, independent absences and
owned-network restoration remain required. Recovery clocks cannot restart at
action completion. Preserve the 36/24/30 inventories with zero exclusions.

q12 remains presumed transient with its exact cause unknown. Its evidence,
immutable v12.3.1 assets, frozen collectors, failed flags and unresolved original
locks are unchanged. Issue #1559 remains incomplete.
