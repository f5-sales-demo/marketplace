---

name: artex-index
description: Route "verify my WAF", "check my API security", or "is this configuration blocking" questions to deterministic ARTEX verification, and pentest requests to the ARTEX autonomous agent.
---

# ARTEX

ARTEX is the fleet's attack-simulation runtime. It records every exchange it makes,
so a verification run produces evidence a person can re-open rather than a model's
recollection of a request.

## Choose the mode

Use `artex_verify` when the question is whether a protection layer is working:
"verify my WAF", "check the API security policy", "does the bot defense block
scanners", "is rate limiting on", "did CSD inject its script", "is malware
protection enabled". Verification is deterministic: a fixed catalog of payloads
runs through ARTEX, every response is compared with one baseline request, and the
report states a verdict per payload.

Use `artex_attack` only when the human explicitly asks for a pentest, an
assessment, or an autonomous agent run. That mode lets the ARTEX agent choose its
own steps, so it is slower and less repeatable. When the request is a plain
verification question, prefer `artex_verify` even if the human says "attack" or
"test the WAF".

Use `artex_status` first when a run fails for an unexplained reason, or when the
human asks whether ARTEX is ready. It reports reachability, authentication,
engine configuration, and whether traffic capture is on.

## Suites

The catalog covers the eight XC protection layers: `waf`, `api`, `bot`,
`rate_limit`, `ddos_l7`, `csd`, `malicious_user`, and `malware`. Use one suite
for a focused question and `all` for a full verification. Each payload carries
the XC mechanism expected to act on it, so a mismatch reads as "this protection
did not act" rather than "the request failed".

`skills/artex-verify/references/xc-protection-map.md` maps each layer to its
suite, expected verdict, and the telemetry signal that confirms it.

## After a run

Report the verdict counts and the expectation coverage from the tool output
verbatim. Name any payload whose observed verdict differs from the expected one
and the likely reason already stated in its note: monitor-only bot defense, an
API definition without a schema, or a missing origin fixture. If the report says
XC telemetry was unavailable, say that the evidence is ARTEX-side only; do not
describe XC handling that was not observed.
