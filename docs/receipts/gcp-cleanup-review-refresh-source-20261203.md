# Initial GCP cleanup review refresh

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.

A second typed cleanup review previously refused to reopen a saved destroy
checkpoint because the workflow passed no current immutable review reference.
This affects both interrupted and completed creation sources, including a review
that expires before execution.

The workflow now retains one current review reference and uses it only to reopen
the original cleanup source for read-only replanning. Each returned review still
has its own immutable record and hash. Execution still requires that exact hash,
an unchanged state and ownership projection, original process closure, and a
review no more than five minutes old. Missing or changed immutable references
continue to refuse.

The prior live campaign was independently disposed through the previously
authorized pinned Terraform CLI exception: one apply, 21 original objects absent
in two read-only rounds, empty destroy plans, and stable empty state. Original
failed-capture records remain unchanged. This disposal does not qualify typed
cleanup, HA health, traffic, or publication.

Source validation and supported installation are recorded separately from the
remaining fresh live typed cleanup and full issue acceptance gates.

Validation: 948 GCloud tests passed, one skipped, no failures (4,729 assertions);
41 focused cleanup tests passed (210 assertions). GCloud, Platform, and Terraform
typechecks, generated runtime build, manifest validation, and runtime dependency
checks passed. Native tests used the existing qualified Terraform Python 3.15
environment with psutil 7.2.2. The bare interpreter startup failure remains as
minimal private diagnostic evidence.
