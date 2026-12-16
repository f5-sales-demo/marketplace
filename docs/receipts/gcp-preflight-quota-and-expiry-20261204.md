# GCP preflight quota attribution and observer expiry verification

Read-only IAM and Compute preflight calls now charge quota to the explicit deployment project through `x-goog-user-project`. Credential issuance and effective-policy CLI reads use the same project through `--billing-project`. The selected account, target URLs, request bodies, authorization checks and limits are preserved. Failed HTTP requests still refuse without retrying.

The observer final-image regression previously required the word `expired` from a controller failure whose preserved message was `Original apply operation budget exhausted`. It now verifies the controller-issued expiry category and the exact retained failure object before and after final-source binding. Original reader retirement and successful final-source validation remain required.

Two preflight regressions failed before the change: unattributed HTTP quota and effective-policy CLI attribution. The original observer regression independently reproduced the CI failure. Corrected focused, broader, packaging and type-check results are retained in private qualification evidence. Source and CI validation do not establish live HA, health, traffic, lifecycle or publication acceptance.
