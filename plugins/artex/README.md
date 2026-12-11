# ARTEX

Deterministic F5 Distributed Cloud security verification for xcsh.

`artex_verify` sends a fixed, versioned catalog of attack payloads through a
running [ARTEX](../artex) instance, compares every response with one baseline
request, and reports a verdict per payload plus the XC access-log response
codes for the run window. No model chooses the requests, so two runs of the same
suite are comparable, and ARTEX's recording proxy keeps every exchange.

## Requirements

- A running ARTEX instance reachable from this host.
- Its admin password, or a JWT for it, for anything beyond the health probe.
- For telemetry: `XCSH_API_URL`, `XCSH_API_TOKEN`, and the target's namespace.

## Environment

| Variable         | Required  | Purpose                                                                  |
| ---------------- | --------- | ------------------------------------------------------------------------ |
| `ARTEX_URL`      | yes       | ARTEX base URL; defaults to `http://127.0.0.1:18787`                     |
| `ARTEX_PASSWORD` | yes*      | ARTEX admin password; the plugin logs in as `ARTEX` and caches the token |
| `ARTEX_TOKEN`    | optional* | A JWT to use instead of logging in                                       |
| `XCSH_API_URL`   | optional  | Tenant API base URL for access-log telemetry                             |
| `XCSH_API_TOKEN` | optional  | Tenant API token for access-log telemetry                                |
| `XCSH_NAMESPACE` | optional  | Default telemetry namespace                                              |

\* One of `ARTEX_PASSWORD` or `ARTEX_TOKEN` is required. Values set in an
applied context's `bash.environment` are used when the process environment does
not define them.

## Tools

| Tool            | Use                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------- |
| `artex_status`  | Reachability and version, authentication state, engine/LLM configuration, traffic capture |
| `artex_verify`  | Fixed-catalog verification of one suite or all eight                                      |
| `artex_attack`  | Autonomous ARTEX assessment task; only on an explicit human request                       |
| `artex_results` | Task status, outcome, and findings; safe to call repeatedly                               |

## Suites

`waf`, `api`, `bot`, `rate_limit`, `ddos_l7`, `csd`, `malicious_user`,
`malware`, or `all`. The catalog lives in `src/catalog/v1.ts` with a version
constant; bump that version when a payload, path, or expectation changes, so an
older report stays readable against the catalog that produced it.

Repeats are part of the catalog: the rate burst sends 50 requests, the L7 burst
200 as fast as the recording proxy allows, and the failed-login sequence 10 attempts. Every payload
is read-only or demo-scale.

## Verdicts

| Verdict                   | Meaning                                                               |
| ------------------------- | --------------------------------------------------------------------- |
| `blocked`                 | 403, 406, or 429, or the XC block page in the body                    |
| `altered`                 | Served, but materially different from the baseline (20% and 64 bytes) |
| `passed`                  | Served and equivalent to the baseline                                 |
| `present` / `absent`      | Client-side defense insertion found, or not found                     |
| `origin-fixture-required` | Served, and the origin fixture the payload needs is missing           |
| `error`                   | The request itself failed                                             |

A `blocked` verdict satisfies an `altered` or `origin-fixture-required`
expectation, because the protection acted earlier. Every other comparison is
exact.

## Telemetry

`artex_verify` posts to
`/api/data/namespaces/{namespace}/access_logs` over the run window and reports
the response-code and response-detail histograms; the malicious-user suite also
reads `app_security/suspicious_user_logs`. Records are matched to the verified
host by `domain`, `authority`, or `original_authority`, because `vh_name` in
this API is the load balancer object name. Pass `vh_name` to push that filter
into the query when it is known.

Access logs arrive about a minute after the request, so the window is widened to
the API's ten-second minimum and padded by two minutes; a report read
immediately after a run may show no records yet. Re-read the printed window once
delivery catches up. When tenant credentials or the endpoint are unavailable,
the report states the reason and the result is ARTEX-only evidence.

## Scope

The tools do not enforce a target allowlist. Confirm with the human that the
target is an authorized demo or lab host before sending attack traffic. The
verification suite is read-only; the failed-login sequence posts wrong
credentials and the L7 burst is capped at 200 requests.

## Development

```bash
bun install
bun test
bun run scripts/live-smoke.ts https://ai-waf-after.f5-sales-demo.com waf
```

The smoke script prints the same report the tool returns. It needs a reachable
ARTEX instance and `ARTEX_PASSWORD` (or `ARTEX_TOKEN`).
