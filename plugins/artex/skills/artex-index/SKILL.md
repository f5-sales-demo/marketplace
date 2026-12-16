---

name: artex-index
description: Route "verify my WAF", "check my API security", "is this configuration blocking", or "fix it" questions to deterministic ARTEX verification and remediation, and pentest requests to the ARTEX autonomous agent. Also covers installing and checking ARTEX readiness with /plugin setup artex and artex_status.
---

# ARTEX

ARTEX is the fleet's attack-simulation runtime. It records every exchange it makes,
so a verification run produces evidence a person can re-open rather than a model's
recollection of a request.

## Before verifying

Use interactive `/plugin install artex@f5-sales-demo-marketplace` to review installation and continue
through setup in the same flow. It discovers an ARTEX source (an explicit
`ARTEX_SOURCE`, else the working directory or the designated inbox), reviews the
plan, builds and starts the service, offers a one-time generated admin password
or a confirmed masked custom password, stores it privately, and
configures the native Abliteration provider. `/plugin setup artex` resumes an
interrupted setup; a second run keeps
the service, its data and its password.

Then read `artex_status`. It reports five stages — `dependency`, `service`,
`authentication`, `provider`, `recording-proxy` — and says `ready` only when all
five pass, including a harmless model request and a `CONNECT` through the
recording proxy. If a stage fails, the status line carries the actionable detail
and the last setup error; quote that rather than guessing.

## Choose the mode

Use the [ARTEX operations skill](../artex-operations/SKILL.md) for reviewing
completed findings, making scoped XC changes with receipts, and checking
ordinary traffic and saved telemetry in the TUI.

Use `artex_campaign_start` for a multi-round **test → observe → propose → apply
→ retest** workflow. Guided mode is the default and requires an operator
command for every XC change and new round. See `skills/artex-campaign/SKILL.md`
for the bounds and the UAT contract mapping. Use the standalone verify and
remediate tools below for their narrower one-call tasks.

Use `artex_verify` when the question is whether a protection layer is working:
"verify my WAF", "check the API security policy", "does the bot defense block
scanners", "is rate limiting on", "did CSD inject its script", "is malware
protection enabled". Verification is deterministic: a fixed catalog of payloads
runs through ARTEX, every response is compared with one baseline request, and the
report states a verdict per payload and per suite under a run id.

Use `artex_verify_results` to re-open a run that has already happened, and to
re-read its telemetry window once XC log delivery has caught up. It sends no
traffic.

Use `artex_remediate` when the human wants the configuration fixed, not just
measured: "make the WAF block this", "turn on rate limiting", "remediate the
failing suites". It verifies, applies the one XC template that matches each
failing suite, probes until the change is enforced, re-verifies, and returns
before/after verdicts with a receipt of what it replaced.

Use `artex_attack` only when the human explicitly asks for a pentest, an
assessment, or an autonomous agent run. That mode lets the ARTEX agent choose its
own steps, so it is slower and less repeatable. Its findings can seed
`artex_remediate` through `task_id`, and are then labelled `evidence: autonomous`.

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
suite, expected verdicts, the telemetry signal that confirms it, and the template
remediation applies.

## After a run

Report the verdict counts, the expectation coverage, and the suite verdicts from
the tool output verbatim. Name the acting layer for any block. Never score a
`masked` or `inconclusive` suite as passing: another layer answered, or nothing
attributed the block. Name any payload whose observed verdict differs from the
expected one and the likely reason already stated in its note: monitor-only bot
defense, an API definition without a schema, or a missing origin fixture. If the
report says XC telemetry was unavailable, say that the evidence is ARTEX-side
only; do not describe XC handling that was not observed.
