---
description: Remediate failing XC protection suites on an authorized target, then roll back when asked
argument-hint: "[suite ...] <host-or-url>"
---

# Remediate XC protections

Use `$ARGUMENTS` to identify the authorized target and the suites to fix. Confirm
the target before writing configuration, and name the suites explicitly: the tool
fixes what the caller lists, not everything it can find.

Run `artex_verify` first when the current state is unknown, so the before/after
change is measured rather than assumed. Then use `artex_remediate` with `target`
and `suites`. It resolves the load balancer from the host, verifies, applies the
one template per failing suite, and re-verifies. Zero or more than one load
balancer serving the host is a refusal that names the candidates — report it
rather than picking one.

- `apply: false` plans the change; use it when the human wants to see the
  templates before they are written.
- `namespace` when the load balancer is outside the applied context.
- `spec_url` when a real OpenAPI document exists for the `api` suite.
- `task_id` to add the suites an autonomous task's findings name, labelled
  `evidence: autonomous`.

Report the run id, the applied templates, the objects written (created or
replaced), and the before/after verdicts with the acting layer. Keep the receipt
path in the answer. Use `artex_rollback { run_id }` to restore the recorded
configuration and report whether the pre-change verdicts returned.
