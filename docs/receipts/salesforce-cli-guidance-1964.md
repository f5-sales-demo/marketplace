# Salesforce CLI guidance verification

Salesforce 3.1.0 discovers the installed CLI's version, plugin versions and command definitions. The catalog is session-owned; concurrent loads are deduplicated, changed versions refresh definitions, and shutdown aborts and clears owned work. The inspected Salesforce CLI 2.160.6 exposes 31 canonical commands permitted by the existing policy. This count is dynamic.

A second metadata-aware parser validates command paths, aliases, flag arity, short clusters, enums, required inputs and
declared relationships. Query/search require exactly one query or file. Supported target-org aliases and defaults are
resolved before required-org validation; global listings remain unscoped. API requests permit bodyless GET, including
correct consumption of the installed `-H` header value. Opaque `--flags-dir` imports are rejected. Preflight failures
refresh diagnostics once and never start the requested operation.

The six tool names and parameter schemas and the xcsh 25.2.0 minimum are retained. Context guidance is replaced before each model call, includes at most four cards and is bounded to 16 KiB. Dynamic org defaults, environment values and credential values are excluded. Live schema and permission evidence remains necessary.

## Model comparison

The managed Mac ran two ephemeral sessions through the approved xcsh 25.2.6 binary, using `litellm/gpt-6.1-sol`, high effort, the same known Account SOQL query and the same active tools (`sf_exec`, `sf_help`). Tools executed against an isolated synthetic API. This measures model behavior, not live Salesforce service performance.

| Variant | Help calls | Operation calls | Argument failures | Model round trips |
| --- | ---: | ---: | ---: | ---: |
| Baseline 3.0.1 | 0 | 1 | 0 | 2 |
| Candidate 3.1.0 | 0 | 1 | 0 | 2 |

The candidate satisfies the one-operation, zero-preliminary-help requirement. This sample demonstrates no round-trip reduction over the baseline. Source tests separately exercise guidance replacement, bounded selection, privacy, CLI/plugin changes, cancellation, missing metadata, all discovered permitted commands and aliases, and actual execution evidence.

Raw model sessions and failure logs remain private under an owner-purpose retention manifest. Publication, normal installation and live acceptance are separate delivery gates.
