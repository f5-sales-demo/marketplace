---

name: artex-verify
description: Verify one or more F5 Distributed Cloud protection layers against an authorized demo target with a fixed ARTEX payload catalog, then report verdicts and XC telemetry.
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

## Run it

Use `artex_verify` with `target` and `suite`. Leave `xc_telemetry` on unless the
human asks for ARTEX evidence only, and pass `namespace` when the protected load
balancer lives outside `XCSH_NAMESPACE`.

The run sends one clean baseline request, then every payload in the suite, and
finally reads the recorded exchanges. Repeats are part of the catalog: the rate
burst sends 50 requests, the L7 burst 200 as fast as the recording proxy allows, and the failed-login
sequence 10 attempts. A full run is demo-scale and takes well under a minute.

## Report the result

Read the verdict table as evidence, not as a score:

- `blocked` — the request was rejected (403, 406, 429) or the body is the XC
  block page. The protection acted.
- `altered` — served, but materially different from the baseline. Something
  changed the response without rejecting it.
- `passed` — served and equivalent to the baseline. The protection did not act
  on this payload.
- `present` / `absent` — client-side defense insertion found, or not found.
- `origin-fixture-required` — the payload needs an origin fixture before a
  verdict is meaningful.
- `error` — the request itself failed.

Quote the counts and the `Expectations met` figure. For each mismatch, use the
payload's own note to explain it: bot defense in monitor mode, an API definition
without a schema for that endpoint, a rate limit set above the burst, or detection
that needs a browser run. Never describe a protection as blocking when its
verdict was `passed`.

When the telemetry section says XC telemetry was unavailable, state the reason
from the report and label the result ARTEX-only. Do not claim XC response codes
or suspicious-user records that were not read.
