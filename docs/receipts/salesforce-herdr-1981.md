# Salesforce interaction audit

The audit tracks Salesforce 3.2.0 against the 3.2.1 candidate using official
xcsh 25.10.0 and Herdr 0.21.0. The MacBook Homebrew binary and the iMac disk
image matched the published CLI SHA-256. The iMac native addon also matched
published provenance. Code signing and stapled notarization checks passed.

## Workflow matrix

| Workflow | Baseline and finding | Owner and change | Verification |
| --- | --- | --- | --- |
| Unrelated prompt and cold start | Warm turns launched six CLI processes and no Salesforce tools. The first turn included initialization. | Salesforce loads metadata for advanced turns and previous report context for pipeline requests. | Ten pairs kept one model round and zero tools. Warm candidate turns launched zero CLI processes. |
| CLI and auth readiness | Readiness depends on the executable and authentication. | The installed plugin reports the specific integration state. | Herdr status fixtures returned missing CLI, expired session and rate-limited states. |
| Typed count and scope | Typed reads launched thirteen CLI processes. | Salesforce keeps the typed identity checks and drops eager metadata discovery. | Ten pairs returned identical fixture results with two rounds and one tool. |
| Dense query | The command preceded all twelve preview rows. | Salesforce shows three preview rows and an omitted count. Full commands are expandable. | Ten pairs returned identical results. Herdr showed separate CAD and USD and nine more rows. |
| Advanced read and CLI help | The runtime requested version and core plugin metadata on every model context pass. | Salesforce asks for cards once in an advanced turn. The execution path still revalidates installed metadata and authorization. Explicit help uses its own tool. | The ten-pair advanced comparison returned identical fixture output, rounds and tool counts. |
| Ambiguous accounts, schema and missing data | The configured model reported two candidates and asked which account the operator intended. | Salesforce retains typed tools and static routing guidance. | Baseline model checks covered ambiguous accounts and the scoped zero count. Source renderer tests cover missing, partial and error states, schema and relationships. |
| Owner, team and product reads | The owner and team reads were sequential. | Salesforce overlaps both under a verified org. Product lookups follow deduplication. | Source tests cover out-of-order results, stable evidence and totals, partial data, cancellation and mixed currencies. |
| Confirmed writes | Terminal confirmation precedes dispatch. | Existing Salesforce write approval and identity/record rechecks govern writes. | Paired Herdr tests confirmed exactly-once create/update, default No, Escape, timeout, changed org, stale record, rejection and unknown outcomes. Write receipts omitted proposed values. |
| Width, appearance and detail | The baseline passed 336 native frames. Its confirmation search could hide the choices. | Salesforce supplies answer-first content. xcsh keeps both approval choices visible and pages the review. | Published Salesforce 3.2.1 passed 576 native frames. The signed xcsh prototype passed approval at 40×20, 60×20, 76, 120 and 153 columns. |
| Official runtime | The iMac signed prototype passed verification before the official cask shipped. | xcsh 25.11.0 delivers the shared confirmation fix. | The managed MacBook verified the Homebrew executable and addon, passed all five review geometries, and sent two writes in the same-record fixture round trip. |
| Installed artifact | The baseline was Salesforce 3.2.0 on Homebrew xcsh 25.10.0. | Use the normal marketplace delivery and install path. | All 122 Salesforce 3.2.1 files matched the immutable archive in project and user installations. |
| FFIV read-only | The managed MacBook verified stable org identity before and after a bounded CLI read. | The published Salesforce plugin uses the verified org scope. | The installed typed query returned a complete zero count in Herdr on both Homebrew runtime versions. |
| Progress and retirement | Active reads can produce late results after cancellation. | xcsh owns component retirement and progress. | Native capture passed 54 appearance changes during active tools and 18 retirements with no late repaints. |

## Paired subprocess and latency measurements

Each row uses ten paired Herdr turns on the personal iMac with the same signed
25.10.0 runtime and the same synthetic CLI. The fixture adds 25 ms before each
invocation. Timings are median / slowest in milliseconds. Start is the
before-agent hook. First useful output is the typed tool result or the final
answer for the unrelated case. Totals end at the agent completion event.

| Workflow | CLI processes baseline → candidate | Model rounds / tools per turn | First useful baseline → candidate (ms) | Total baseline → candidate (ms) |
| --- | --- | --- | --- | --- |
| Unrelated | 6 warm / 10 initial → 0 warm / 3 initial | 1 / 0 | 327 / 378 → 20 / 29 | 328 / 380 → 21 / 30 |
| Typed count | 13 → 5 | 2 / 1 | 586 / 623 → 280.5 / 293 | 696 / 730 → 288 / 297 |
| Advanced read | 15 → 9 warm / 10 initial | 2 / 1 | 676.5 / 722 → 480 / 558 | 786 / 834 → 488 / 562 |
| Wide typed query | 13 → 5 | 2 / 1 | 574.5 / 621 → 264 / 282 | 678.5 / 735 → 272.5 / 293 |

Ten Herdr pairs with independent typed reads returned identical answers. With
serial scheduling, total duration was 708.5 / 763 ms over three model rounds.
With parallel scheduling, it was 383 / 397 ms over two rounds. Both ran two
tools and ten CLI processes. The parallel results finished out of order and
retained their original tool call IDs.

Ten separate pairs with injected pipeline read delays preserved report data,
evidence order and dependent queries. Query time fell from 96 / 100 ms to
69 / 72 ms as peak concurrent reads rose from one to two. Permission loss, rate
limits and cancellation produced equivalent outcomes.

The offline provider consumes no model tokens. With the configured model, the
baseline used three rounds and 28,569 total reported tokens for the scoped zero
count, including a tool call to verify the org. The ambiguity prompt used three
rounds and 30,365 reported tokens and included schema discovery. These token
totals include cache accounting. In the controlled write tests, approval expiry
was observed after about 121 seconds on both versions.

### Configured-model comparisons

The model attempted each strategy ten times with the same two synthetic reads.
The table includes attempts that followed the requested scheduling and
returned both counts, both currencies and the correct org scope. Token totals
include reported cache accounting. Times are median / slowest in seconds.

| Strategy | Accepted attempts | Parent input tokens | Child tokens | Total tokens | First useful | Total | CLI processes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Direct parallel | 10/10 | 23,434 / 23,435 | 0 | 23,926 / 23,948 | 11.30 / 13.40 | 16.40 / 18.63 | 22 |
| Direct sequential | 3/10 | 34,708 / 34,710 | 0 | 35,157 / 35,227 | 10.24 / 12.28 | 18.16 / 19.94 | 24 |
| Delegated typed reads | 9/10 | 22,547 / 22,633 | 20,062 / 20,664 | 43,271 / 44,002 | 31.73 / 35.20 | 34.56 / 38.50 | 36 |

The model batched seven turns that requested sequential reads. The offline
scheduling test separately enforced one or two in-flight calls and preserved
result correlation. Delegation saved about four percent of parent input
against parallel reads. Total tokens and latency increased, so direct scoped
reads remain the default.

The signed xcsh prototype passed physical Herdr review paging and one-key
Escape. The approved create/read/update/read sequence sent one create and one
update for the same synthetic record. The managed MacBook verified the
prototype's signature and notarization without launching it.
[Confirmation PR](https://github.com/f5-sales-demo/xcsh/pull/5508)

To repeat the four offline comparisons, run the benchmark in an owned Herdr
session with absolute paths to the verified xcsh executable and two Salesforce
plugin directories.

```sh
python3 plugins/salesforce/benchmarks/drive-herdr-audit.py \
  /path/to/xcsh /path/to/baseline-salesforce /path/to/candidate-salesforce
```

The benchmark closes its panes and removes its private journals. It prints
counts and aggregate timings. The 415-test Salesforce suite passed on the
25.2.0 minimum and 25.10.0 stable lanes, and the marketplace and hermeticity
suites passed. In expanded failures, the capture checker
selects the command matching the declared operation even when corrective
output comes first. Reinspection passed all 576 captured frames.

- [Salesforce 3.2.0 baseline](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.0)
- [Salesforce 3.2.1 release](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.1)
- [xcsh 25.10.0](https://github.com/f5-sales-demo/xcsh/releases/tag/v25.10.0)
- [xcsh 25.11.0 immutable release](https://github.com/f5-sales-demo/xcsh/releases/tag/v25.11.0)
- [xcsh 25.11.0 release preparation](https://github.com/f5-sales-demo/xcsh/pull/5510)
- [Interaction audit issue](https://github.com/f5-sales-demo/marketplace/issues/1981)
