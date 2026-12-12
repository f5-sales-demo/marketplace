# ARTEX

Deterministic F5 Distributed Cloud security verification, remediation, and rollback for xcsh.

`artex_verify` sends a fixed, versioned catalog of attack payloads through a
running [ARTEX](../artex) instance, compares every response with one baseline
request, attributes each block to the XC layer that acted, and reports a verdict
per payload and per suite under a run id. `artex_remediate` then applies the one
XC template that matches a failing suite, re-verifies, and records a receipt
`artex_rollback` restores. No model chooses the requests, so two runs of the same
suite are comparable, and ARTEX's recording proxy keeps every exchange.

## Requirements

- A running ARTEX instance reachable from this host.
- Its admin password, or a JWT for it, for anything beyond the health probe.
- For telemetry and remediation: an applied xcsh context (or `XCSH_API_URL`,
  `XCSH_API_TOKEN`, and the target's namespace). The context is read first and
  the process environment second, so an exported variable cannot silently
  redirect remediation to another tenant.
- For remediation: the target host must be served by exactly one HTTP load
  balancer in the namespace. Zero or more than one match is a refusal that names
  the candidates.

## Environment

| Variable         | Required   | Purpose                                                                  |
| ---------------- | ---------- | ------------------------------------------------------------------------ |
| `ARTEX_URL`      | yes        | ARTEX base URL; defaults to `http://127.0.0.1:18787`                     |
| `ARTEX_PASSWORD` | yes\*      | ARTEX admin password; the plugin logs in as `ARTEX` and caches the token |
| `ARTEX_TOKEN`    | optional\* | A JWT to use instead of logging in                                       |
| `XCSH_API_URL`   | optional   | Tenant API base URL for telemetry and remediation                        |
| `XCSH_API_TOKEN` | optional   | Tenant API token for telemetry and remediation                           |
| `XCSH_NAMESPACE` | optional   | Default telemetry and load-balancer namespace                            |

\* One of `ARTEX_PASSWORD` or `ARTEX_TOKEN` is required. Values set in an
applied context's `bash.environment` are used when the process environment does
not define them; for XC credentials the context wins over the environment.

## Tools

| Tool                   | Use                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `artex_status`         | Reachability and version, authentication state, engine/LLM configuration, traffic capture     |
| `artex_verify`         | Fixed-catalog verification of one suite or all eight, under a run id                          |
| `artex_verify_results` | Re-read a stored run by run id and re-query telemetry over its window; never re-sends traffic |
| `artex_remediate`      | Verify, apply the matching XC template to each failing suite, re-verify, and keep a receipt   |
| `artex_rollback`       | Restore the receipt's prior configuration and report whether the pre-change verdicts returned |
| `artex_attack`         | Autonomous ARTEX assessment task; only on an explicit human request                           |
| `artex_results`        | Task status, outcome, and findings, labelled `evidence: autonomous`                           |

## Suites

`waf`, `api`, `bot`, `rate_limit`, `ddos_l7`, `csd`, `malicious_user`,
`malware`, or `all`. The catalog lives in `src/catalog/v2.ts` with a version
constant; bump that version when a payload, path, or expectation changes, so an
older report stays readable against the catalog that produced it.

Repeats are part of the catalog: the rate burst sends 50 requests, the L7 burst
200 as fast as the recording proxy allows, and the failed-login sequence 10 attempts. Every payload
is read-only or demo-scale.

## Verdicts

| Verdict                | Meaning                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `blocked`              | 403, 406, or 429, or the XC block page in the body                                          |
| `altered`              | Served, but materially different from the baseline (20% and 64 bytes)                       |
| `passed`               | Served and equivalent to the baseline                                                       |
| `present` / `absent`   | Client-side defense insertion found, or not found                                           |
| `masked`               | Blocked, but the telemetry names a different layer than the suite's own mechanism           |
| `inconclusive`         | Blocked, nothing attributed the block, and the suite is one another layer can mask          |
| `partial`              | Some payloads met their expectation and some did not                                        |
| `blocked-prerequisite` | The origin fixture or the configuration under test is absent, so the question was not asked |
| `error`                | The request itself failed                                                                   |

A block page is decisive over the status code: the default XC blocking page
returns HTTP 200, so a status-only check would score a blocked request as served.

`blocked` satisfies an `altered` or `blocked-prerequisite` expectation, because
the protection acted earlier. Every other comparison is exact.

The per-suite verdict adds the layer question. A block the access log attributes
to another mechanism (bot defense before malicious-user detection, the app
firewall before malware scanning) is `masked`, not `blocked`; a block nothing
attributes, on a suite another layer can mask, is `inconclusive`. Both are
reported with the layer and the basis.

## Remediation

`artex_remediate { target, suites: [...], apply: true }` resolves the load
balancer behind the host, verifies the named suites, and applies one template
for each failing suite. `apply: false` plans the change without writing it. The
`api` suite uses a generated OpenAPI document unless `spec_url` names one.
`task_id` adds the suites an autonomous task's findings name, labelled
`evidence: autonomous`.

| Suite            | Template applied                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `waf`            | App firewall in blocking mode, attached through `spec.app_firewall`; a referenced firewall is switched instead of replaced                                           |
| `rate_limit`     | One `spec.api_rate_limit.server_url_rules[]` entry for the payload's base path: `any_client`/`any_ip`, inline 5 per second                                           |
| `bot`            | `spec.bot_defense` with JS insertion, a protected endpoint per payload path and method, and a block mitigation                                                       |
| `csd`            | `spec.client_side_defense.policy.js_insert_all_pages`, plus registration of the root domain as a protected domain                                                    |
| `malicious_user` | A `malicious_user_mitigations` policy (low threat → block temporarily) and `spec.malicious_user_mitigation`                                                          |
| `ddos_l7`        | `spec.l7_ddos_protection` with the default RPS threshold and block mitigation                                                                                        |
| `api`            | A stored `swagger` object, an `api_definitions` object referencing its versioned path, then `spec.api_specification` with `validation_mode_active.enforcement_block` |
| `malware`        | `spec.malware_protection_settings` — the oneOf member that replaces `disable_malware_protection`, read from the served spec                                          |

Read first, write second. XC replacement is whole-object, so every template
carries the fields it did not change, and every write is re-read to confirm the
spec XC stored. Objects a template creates are prefixed
`artex-<suite>-<host-slug>`; existing non-prefixed objects are referenced or
switched, never deleted.

### Convergence

XC accepts a change before the data plane enforces it, and the access log that
names the acting layer arrives after the request. Both are waits, so the loop
polls instead of sleeping a fixed time:

- **Enforcement.** After a template is written, the suite's own probe payload
  is sent until it reaches the verdict the template aims for — `blocked`, or
  `present` for client-side defense. The first probe is immediate; the delay
  grows from 10 s to a 45 s cap inside a 240 s budget. `ddos_l7` has no probe
  (its signal needs the full burst), so its convergence is read from the final
  verification.
- **Attribution.** When the after-run is blocked but no layer is named, the
  telemetry window is re-read until it names one, inside a 150 s budget. That is
  what turns an `inconclusive` suite into `blocked` or `masked` with a layer, in
  one call.

Both budgets are arguments (`convergenceBudgetMs`, `attributionBudgetMs`), and
the report states whether each suite converged, how many probes it took, how long
it waited, and the last verdict the probe saw. A change that never converges is
reported as `converged: no` rather than assumed.

A receipt is written before the first mutation and holds the prior spec and UID
of every object touched, so `artex_rollback { run_id }` restores the
configuration, deletes the objects the remediation created, re-verifies, and
reports whether the pre-change verdicts returned.

## Telemetry

`artex_verify` posts to
`/api/data/namespaces/{namespace}/access_logs` over the run window and reports
the response-code and response-detail histograms; the malicious-user suite also
reads `app_security/suspicious_user_logs`, and every run reads
`app_security/events` so a block can be attributed to a layer. Records are
matched to the verified host by `domain`, `authority`, or
`original_authority`, because `vh_name` in this API is the load balancer object
name. Pass `vh_name` to push that filter into the query when it is known.

Access logs arrive about a minute after the request, so the window is widened to
the API's ten-second minimum and padded by two minutes. `artex_verify_results`
re-reads the printed window without sending traffic. When tenant credentials or
the endpoint are unavailable, the report states the reason and the result is
ARTEX-only evidence.

## Scope

The tools do not enforce a target allowlist. Confirm with the human that the
target is an authorized demo or lab host before sending attack traffic. The
verification suite is read-only; the failed-login sequence posts wrong
credentials and the L7 burst is capped at 200 requests. Remediation writes XC
configuration: name the load balancer through its host, and roll back a demo
change when the demonstration is over.

## Development

```bash
bun install
bun test
bun run scripts/live-smoke.ts https://ai-waf-after.f5-sales-demo.com waf
```

The smoke script prints the same report the tool returns, with the run id. It
needs a reachable ARTEX instance and `ARTEX_PASSWORD` (or `ARTEX_TOKEN`).
