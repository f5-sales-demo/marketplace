# GCP private executor failure causes

Startup and input failure receipts previously retained the top-level error but
omitted nested aggregate failures and causal wrappers. Private receipts now retain
those causes within fixed depth, node, branch and text bounds, with explicit
truncation. Cycles and unavailable error properties preserve the primary failure.
Raw diagnostics remain in owner-only immutable files; execution results retain
only evidence references and hashes. Original failures and execution bounds remain
unchanged.

A failing-first native regression reproduced missing collector causes after the
original process exited naturally. Validation passed 88 executor and capture
tests with 670 assertions, 957 GCloud tests with 4824 assertions and one existing
skip, three type checks, runtime packaging and catalog generation. GCloud 1.7.165,
Platform 6.3.94 and Terraform 2.4.263 contain the repair.

This receipt establishes source verification. Fresh installed and live capture,
typed cleanup, full lifecycle and networking acceptance, and publication remain
open. The earlier failed campaign and its private evidence remain preserved.
