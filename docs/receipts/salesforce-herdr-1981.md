# Salesforce interaction audit

The audit tracks Salesforce 3.2.0 against the 3.2.1 candidate using official
xcsh 25.10.0 and Herdr 0.21.0. The MacBook Homebrew binary and the iMac disk
image matched the published CLI SHA-256. The iMac native addon also matched
published provenance. Code signing and stapled notarization checks passed.

## Workflow matrix

| Workflow | Baseline and finding | Owner and change | Verification |
| --- | --- | --- | --- |
| Unrelated prompt and cold start | Warm turns launched six CLI processes and no Salesforce tools. The first turn included initialization. | Salesforce loads metadata for advanced turns and previous report context for pipeline requests. | Ten pairs kept one model round and zero tools. Warm candidate turns launched zero CLI processes. |
| Typed count and scope | Typed reads launched thirteen CLI processes. | Salesforce keeps the typed identity checks and drops eager metadata discovery. | Ten pairs returned identical fixture results with two rounds and one tool. |
| Dense query | The command preceded all twelve preview rows. | Salesforce shows three preview rows and an omitted count. Full commands are expandable. | Ten pairs returned identical results. Herdr showed separate CAD and USD and nine more rows. |
| Advanced read and CLI help | The runtime requested version and core plugin metadata on every model context pass. | Salesforce asks for cards once in an advanced turn. The execution path still revalidates installed metadata and authorization. Explicit help uses its own tool. | The ten-pair advanced comparison returned identical fixture output, rounds and tool counts. |
| Ambiguous accounts, schema and missing data | The configured model reported two candidates and asked which account the operator intended. | Salesforce retains typed tools and static routing guidance. | Baseline model checks covered ambiguous accounts and the scoped zero count. Source renderer tests cover missing, partial and error states, schema and relationships. |
| Owner, team and product reads | The owner and team reads were sequential. | Salesforce overlaps both under a verified org. Product lookups follow deduplication. | Source tests cover out-of-order results, stable evidence and totals, partial data, cancellation and mixed currencies. |
| Confirmed writes | Terminal confirmation precedes dispatch. | Existing Salesforce write approval and identity/record rechecks govern writes. | Paired Herdr tests confirmed exactly-once create/update, default No, Escape, timeout, changed org, stale record, rejection and unknown outcomes. Write receipts omitted proposed values. |
| Width, appearance and detail | A wide read rendered twelve long preview rows. | Salesforce supplies answer-first views to the shared xcsh renderer. | Renderer coverage runs at 40, 76, 120 and 153 columns in light and dark with Unicode, ASCII and Nerd symbols. Physical resizing, scrolling, selection and approval require independent Herdr evidence. |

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

The shared confirmation overlay repeated the target and let pasted text hide
both choices. The xcsh confirmation fix is tracked separately.
[Confirmation issue](https://github.com/f5-sales-demo/xcsh/issues/5506)

To repeat the four offline comparisons, run the benchmark in an owned Herdr
session with absolute paths to the verified xcsh executable and two Salesforce
plugin directories.

```sh
python3 plugins/salesforce/benchmarks/drive-herdr-audit.py \
  /path/to/xcsh /path/to/baseline-salesforce /path/to/candidate-salesforce
```

The benchmark closes its panes and removes its private journals. Its output
contains counts and aggregate timings. Case-by-case release and installed
acceptance follow in the audit issue.

- [Salesforce 3.2.0 baseline](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.0)
- [xcsh 25.10.0](https://github.com/f5-sales-demo/xcsh/releases/tag/v25.10.0)
- [Interaction audit issue](https://github.com/f5-sales-demo/marketplace/issues/1981)
