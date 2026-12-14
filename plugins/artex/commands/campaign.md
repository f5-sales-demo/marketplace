---
description: Run a bounded ARTEX and XC protection campaign
argument-hint: "<authorized HTTPS hostname> <goal>"
---

# ARTEX campaign

Use `$ARGUMENTS` for one explicitly authorized HTTPS host and a test goal. Start
with `artex_campaign_start` in guided mode unless the operator explicitly asks
for autonomous mode. Autonomous mode requires a verified, current model price
for the exact model. The campaign binds one XC namespace and load balancer.

Observe with `artex_campaign_observe` using `wait_seconds: 60` until the task
finishes, pauses, or needs target approval. Each call polls at five seconds.
Show pending target approvals to the operator; do not approve them on their
behalf. Report ARTEX findings as autonomous evidence and the mapped XC logs
as correlation over the round window, not proof of a specific exploit.

For an API change, use `artex_campaign_propose` with authoritative contracts.
For the current UAT host, the source list is
`[{"url":"https://artex-uat-r20261211a.bankexample.com/httpbin/spec.json","prefix":"/httpbin"},{"url":"https://artex-uat-r20261211a.bankexample.com/vampi/openapi.json","prefix":"/vampi"}]`.
Inspect the exact diff and normal endpoint baseline. Report uncovered APIs as
gaps; do not synthesize schemas. The UAT WAF is already blocking, so a finding
by itself does not justify a WAF rewrite.

In guided mode, call `artex_campaign_apply` with `operator_command: true` only
after the operator commands that particular proposal. The same rule applies
to `artex_campaign_next_round`. In autonomous mode, the harness may continue
inside the stated bounds. Compare post-change normal behavior and repeatable
verification with the prior round. Stop with `artex_campaign_stop`. Label any
budget pause or incomplete capture as partial.
