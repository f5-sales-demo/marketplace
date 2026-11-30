# GCP initial qualification source

Issue: [marketplace #1559](https://github.com/f5-sales-demo/marketplace/issues/1559).

The initial Terraform source reviews exactly 21 resources: 18 CE resources and
an observer VM, disk and SSH firewall. Immutable review and authorization bind
the original intent, configuration, provider lock, context and saved plan.
Authorization is consumed before submission; resumes inspect the original
attempt without replay.

Cleanup joins original numeric resource identities and Platform creation
identities after independent executor and reader closure. A separate immutable
delete-only review is required. Partial cleanup works without registration or
health. Final acceptance requires 21 independent absences, an empty destroy,
stable state and repeated resumes without another submission.

The failed-capture opener uses normal Platform observations and the actual
shared Terraform runner. Synthetic source fixtures verify that it preserves
the failed lock and refuses creation replay.

Validation: 115 focused source regressions with 633 assertions, current GCloud
typechecking, runtime builds and Biome passed. Another 24 native regressions
passed with 3,366 assertions using the verified regular project interpreter.
Resolving the virtualenv interpreter symlink to its bare base loses its
`psutil` dependency; native fixture runs must select the prepared regular
interpreter through `CE_TEST_PYTHON`. Fixture scratch is released after closure.

Durable failed-capture cleanup now reopens its original shared runner in a fresh
Bun process. Initial reviews retain their schema and authority; an interrupted
destroy requires a new review of its surviving subset. Completed inspections
reuse one original effect record, including reference-publication recovery.
Missing or replaced original effects remain refusals. Another 157 neighboring
regressions with 995 assertions and current GCloud typechecking passed.

The committed precursor passed all 2,482 shared plugin tests and 16,659
assertions. Actual project-scoped installation and ordinary Ubuntu runtime
verified generic typed project discovery, native-default and explicit-Terraform
readiness refusals, authentication refusal and unsupported failover refusal.
The earlier child-worktree scope mismatch used user plugins; its transcript is
preserved separately and does not qualify current installed bytes.

Initial execution tools remain unregistered. Successful-apply recovery,
supported installed initial tools, ordinary
Ubuntu runtime, live campaigns, review, CI, publication and installed smoke
remain required. No live deployment or publication qualification is claimed.
