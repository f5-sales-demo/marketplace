# Explicit Terraform prerequisite guidance

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.
Delivery remains draft: <https://github.com/f5-sales-demo/marketplace/pull/1698>.

The ordinary Ubuntu installed session on marketplace commit
`f536d95dbe45f71feeb0e5350460b830654687cb` and runtime
`a7c98ef9600c817e4b355dddc8bb6a6b9251f4d4` verified the installed GCP skill,
actual configured model, project/discovery tools and ready integration statuses.
A scoped Terraform disable/enable check exposed missing installation/setup
guidance in incomplete explicit-Terraform requests. The original failed
acceptance result remains preserved; Terraform was restored and the session,
owned pane and temporary directory closed naturally.

Early intent and unqualified-operation refusals now include the explicit
Terraform installation/setup commands and shared-runner prerequisite. They
report `terraformReadiness: not_checked`, retain their original refusal reason
and selected engine, and perform no provider reads or mutations. Native
requests continue without requiring the optional Terraform plugin.

Verification: the new cases first produced 12 passes and 3 failures. The fix
passed all 26 focused cases, all 780 GCloud tests, the GCloud typecheck,
25 compiled-bridge/current-SDK cases and 474 inventory assertions. The normal
bundle build changed only GCloud executable bytes; Platform and Terraform
bundle hashes stayed unchanged. All validation scratch is independently absent.

Fresh official release metadata and the dedicated Ubuntu default both select
Terraform 1.17.2. Current qualified providers remain Google 8.12.0 and XC
15.17.13 with SDK 25.2.5. No older-version eligibility window applies.

Supported installation then verified all 919 committed plugin files, with
doctor reporting 71 OK, zero warnings and zero errors. A fresh ordinary Ubuntu
`bun dev` session with the actual configured model/context made five registered
CE calls. Explicit Terraform guidance passed with its task-project plugin both
enabled and disabled; native remained the default without a Terraform
requirement. Terraform was restored to ready. The session, owned pane and
scratch closed naturally, and the disposable launcher was removed.

One superseded GCloud cache copy (2,311,212 bytes) was removed after exact Git
byte verification, active-reader checks and inspection of hidden/ignored
installation registries. Its original failure transcript and canonical
committed executable remain available; no unique failure evidence was deleted.

The [post-bump tracker repair](gcp-post-bump-tracker-20261129.md) addresses the
newly observed CI generation-order defect. Current CI is still required.
Full issue acceptance, live GCP lifecycle/network/traffic/recovery/cleanup,
required review and CI, qualified publication and published user installation
remain unfinished. No cloud campaign or infrastructure mutation was submitted.
