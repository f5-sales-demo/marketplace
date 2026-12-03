# Initial GCP apply failure diagnostics

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.

A fresh installed HA apply invocation refused before consuming creation
authority or submitting a native creation actor. The original journal remained
planned, state was absent, and all five original read-only native groups were
independently absent. Its generic public refusal did not retain the underlying
apply cause; that original cause remains unknown.

Initial apply now retains a bounded private failure record for source
selection, runtime opening and the reviewed apply controller. Public results
provide only fixed reason, phase and stage, the private evidence digest and the
observed mutation flag. Native authentication/setup exceptions keep their
existing guidance. Original operation and closure errors are retained together;
a persistence failure preserves both causes without reporting success.

This change adds diagnosis. Exact intent, saved plan, identity, five-minute
freshness, 15-second startup, original operation budget, single-submission and
cleanup guards remain enforced. Full guest, HA health, networking, typed cleanup
and publication acceptance remain open.

Validation: three failing-first source/runtime/controller cases and one
persistence regression were reproduced before their fixes. The current full
GCloud suite passed 953 cases (one skipped), with 4,784 assertions. Three
typechecks, runtime build, plugin catalog and dependency checks passed.
Fresh installed/live diagnosis remains required.
