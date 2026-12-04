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
tests with 670 assertions, 959 GCloud tests with 4835 assertions and one existing
skip, three type checks, runtime packaging and catalog generation. GCloud 1.7.166,
Platform 6.3.95 and Terraform 2.4.264 contain the repair.

This receipt establishes source verification. Fresh installed and live capture,
typed cleanup, full lifecycle and networking acceptance, and publication remain
open. The earlier failed campaign and its private evidence remain preserved.

Corporate funding reads now bind both resource and request-quota project to the
reviewed corporate project. A scoped live billing read passed after the CLI
default quota project returned a rate-limit failure; the billing association
remained the reviewed association. Native command failures retain their exact
source, exit code and bounded diagnostics privately. Two failing-first funding
regressions and the exact CI manifest validator passed. Embedded package versions
now match the package and manifest versions. No global CLI settings were changed.

Discovery reads use the same approved quota project, and their receipts preserve
the complete actual argument arrays. A failing-first discovery regression and
the focused publisher, planner and funding cases passed.
