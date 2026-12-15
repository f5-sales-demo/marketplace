---

name: artex-verify
description: Verify one or more F5 Distributed Cloud protection layers against an authorized demo target with a fixed ARTEX payload catalog, then report per-suite verdicts with the XC layer that acted, and remediate when asked.
---

# Verify XC protections

## Confirm the target

Verification sends real attack traffic, so confirm the target is an authorized
F5-owned demo or lab host, or a customer demo environment covered by the
engagement. Ask when the target is missing or ambiguous; do not infer it from a
nearby hostname. The tools do not enforce a target allowlist, which makes this
confirmation the only scope check.

Name the host or URL explicitly, for example
`https://ai-waf-after.f5-sales-demo.com`. A bare host is sent over HTTPS.

## Choose the suite

Pick the suite that answers the question, or `all` when the human wants a
complete picture:

| Question                                                        | Suite            |
| --------------------------------------------------------------- | ---------------- |
| Is the app firewall blocking injections and script payloads?    | `waf`            |
| Does the API definition enforce schema, auth, or size limits?   | `api`            |
| Does bot defense block scanners and headless browsers?          | `bot`            |
| Is the rate limiter returning 429 under a burst?                | `rate_limit`     |
| Does an application-layer burst stay served at demo scale?      | `ddos_l7`        |
| Is client-side defense JavaScript inserted into the page?       | `csd`            |
| Does repeated failed authentication reach the detection policy? | `malicious_user` |
| Is malware protection acting on the EICAR signature?            | `malware`        |

For API enforcement, keep the mixed suite verdict separate from the safe
integer-path proof. A 403 alone is insufficient: the run must bind its captured
GET to one XC access record for the same host, path, method and request time
with `oas_error` and `OpenAPIViolation`. Missing capture, an origin error or a
WAF reason leaves that proof unverified. Do not use VAmPI mutation routes.

## Run it

Use `artex_verify` with `target` and `suite`. Leave `xc_telemetry` on unless the
human asks for ARTEX evidence only, and pass `namespace` when the protected load
balancer lives outside `XCSH_NAMESPACE`.

The run sends one clean baseline request, then every payload in the suite, and
finally reads the recorded exchanges. Repeats are part of the catalog: the rate
burst sends 50 requests, the L7 burst 200 as fast as the recording proxy allows, and the failed-login
sequence 10 attempts. A full run is demo-scale and takes well under a minute.

Quote the run id from the report. `artex_verify_results { run_id }` re-reads that
run and re-queries its window without sending traffic, which is how a report read
before log delivery caught up is confirmed later.

## Report the result

Read the payload verdicts as evidence, not as a score:

- `blocked` — the request was rejected (403, 406, 429) or the body is the XC
  block page. The default blocking page returns HTTP 200, so the body decides.
- `altered` — served, but materially different from the baseline. Something
  changed the response without rejecting it.
- `passed` — served and equivalent to the baseline. The protection did not act
  on this payload.
- `present` / `absent` — client-side defense insertion found, or not found.
- `blocked-prerequisite` — the origin fixture or the configuration under test is
  absent, so the payload never asked its question.
- `error` — the request itself failed.

Then read the suite verdicts, which add the layer question:

- `blocked`, `present` — the suite's own mechanism acted and the expectation was met.
- `masked` — traffic was blocked, but the telemetry names a different
  mechanism: bot defense in front of malicious-user detection, the app firewall
  in front of malware scanning. Report the acting layer the table names.
- `inconclusive` — traffic was blocked and nothing attributed the block, on a
  suite another layer can mask. Do not call it a pass.
- `partial` — some payloads met their expectation and some did not.
- `passed`, `altered`, `absent` — the mechanism did not act.

Quote the counts and the `Expectations met` figure. For each mismatch, use the
payload's own note to explain it: bot defense in monitor mode, an API definition
without a schema for that endpoint, a rate limit set above the burst, or detection
that needs a browser run. Never describe a protection as blocking when its
verdict was `passed`, and never call a `masked` suite protected by the layer it
was asked about.

When the telemetry section says XC telemetry was unavailable, state the reason
from the report and label the result ARTEX-only. Do not claim XC response codes,
security events, or suspicious-user records that were not read.

## Remediate

Use `artex_remediate { target, suites: [...] }` when the human wants the failing
suites fixed. It resolves the load balancer from the host, verifies, applies one
template per failing suite, probes until the change is enforced, re-verifies, and
returns before/after verdicts. Name the suites; do not remediate `all` unless the
human asked for every layer.

- Pass `apply: false` to plan the change and show it before writing.
- Pass `namespace` when the load balancer is outside the applied context.
- Pass `spec_url` to use a real OpenAPI document for the `api` suite.
- Objects it creates are prefixed `artex-<suite>-<host-slug>`; existing objects
  are referenced or switched, never deleted.

Keep the receipt path in the answer. It records the prior spec of every object
touched, so a person can compare or undo the change by hand. The tool does not
roll back: this plugin is prototype-stage and moves forward, so do not promise an
undo command.

Quote the convergence table: which suites converged, how many probes and how long
each took, and the layer telemetry named afterwards. A suite that did not
converge inside the budget is a result, not a silent retry.

Replacement is whole-object, so always let the tool read the served spec first.
Never hand-write a partial load balancer spec over the top of a live one.
