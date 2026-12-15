---
name: artex-campaign
description: Guide one authorized ARTEX target through bounded test, observation, XC WAF or API proposal, reviewed apply, and comparable retest.
---

# ARTEX campaign

Start with `artex_campaign_start` and the exact authorized HTTPS hostname. The
tool resolves one XC load balancer, enables ARTEX's target gate, creates a task
level allow rule for only that domain, uses quiet target noise, and records
private resumable state. Guided mode is the default. Only select autonomous
mode when the operator explicitly requests it and provides verified pricing
for the exact model; an unpriced model pauses the task.

Call `artex_campaign_observe` with `wait_seconds: 60` repeatedly. It polls at
five seconds and combines ARTEX task state, autonomous findings, traffic,
coverage, pending approvals, and XC access and security logs. The observed
traffic stop is 700 requests per round, leaving room under 1,000. It cannot
prevent a request already in flight; report any overshoot. A budget or missing
capture makes coverage partial. Never treat autonomous findings as the fixed
catalog's repeatable verdicts.

Propose only a justified WAF or API change. `artex_campaign_propose` saves the
prior object state and previews the exact diff. A WAF already in blocking mode
does not receive a generic rewrite. API enforcement requires real contracts.
For `artex-uat-r20261211a.bankexample.com`, use the Swagger 2.0 document at
`/httpbin/spec.json` with prefix `/httpbin` and OpenAPI 3.0 document at
`/vampi/openapi.json` with prefix `/vampi`. Missing contracts for other
discovered APIs are coverage gaps.

The API retest adds a safe integer-path GET only when the reviewed contract
declares that integer parameter. Report its request-specific XC OpenAPI proof
separately from the fixed suite verdict; an unrelated WAF event or aggregate
log reason cannot verify API enforcement.

In guided mode, call `artex_campaign_apply` or `artex_campaign_next_round` with
`operator_command: true` only after the operator explicitly commands that
proposal or round. Autonomous mode may continue within the campaign limits.
Apply rechecks load balancer identity and drift, writes only the proposed WAF
or API objects, checks ordinary endpoints, and retests the matching suite.
It restores the prior state on regression if the current objects still match
the campaign writes; concurrent drift stops restoration for review.

Use `artex_campaign_stop` to pause the task and close the campaign. Keep the
private state while a change may need rollback or evidence review; remove it
after release acceptance and owner review.
