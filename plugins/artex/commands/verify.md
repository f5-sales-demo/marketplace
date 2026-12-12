---

description: Verify one or more XC protection layers against an authorized target with ARTEX
argument-hint: "[suite] <host-or-url>"
---

# Verify XC protections

Use `$ARGUMENTS` and established context to identify the target and, when given,
the suite (`waf`, `api`, `bot`, `rate_limit`, `ddos_l7`, `csd`,
`malicious_user`, `malware`, or `all`). Ask when the target is missing or
ambiguous, and confirm it is an authorized demo or lab environment before
sending attack traffic.

Prefer `artex_verify`, which sends a fixed payload catalog and compares every
response with one baseline request. Leave XC telemetry enabled, and pass the
namespace when the load balancer is outside `XCSH_NAMESPACE`.

Report the run id, the verdict counts, the expectations-met figure, the per-suite
verdicts with the acting layer, and the per-payload verdicts exactly as returned.
A suite the telemetry attributes to another layer is `masked`; a block nothing
attributed, on a suite another layer can mask, is `inconclusive`. Neither is a
pass.

Explain mismatches with the payload notes and the XC protection map in
`skills/artex-verify/references/xc-protection-map.md`. When the report says XC
telemetry was unavailable, label the evidence ARTEX-only and give the stated
reason. Use `artex_verify_results` to re-read the run later, and `artex_status`
when a run fails for an unexplained reason.
