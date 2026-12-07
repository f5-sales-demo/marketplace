# Provider scheduling and final output verification

A provider sampling timer can pass its before guard and resume after final capture has begun.
Scheduling now checks the same final-handoff flag again after the awaited guard, before starting a
window. The source still owns admission; earlier integrity failures remain the original refusals and
are not matched or waived by their message.

Original final output reads previously repeated full input scans inside every prefix and retained-
body check. The compiled runtime now supplies the same admitted file identities and latched watcher
checks for those internal reads, independently of the expired operation clock. Full byte
verification remains mandatory before final capture and after it closes. Actual output bytes, writer
identity and the original reader deadline are still verified. The fast path requires the original
identity/full-check pair; callers without it and command-specific source wrappers retain their full
final-check behavior. Cleanup also retains its original independent group-closure checks.

The original two-hour operation, separate five-minute reserve, startup and command bounds remain
unchanged. This change does not grant guest, cloud or execution acceptance.

Validation:

- Original regressions and the corrected prior-behavior prefix regression are retained privately.

- Focused scheduler/executor/input/final checks: 53 passed, 328 assertions.

- Full Terraform source suite: 1475 pass; 0 fail; 11816 expect() calls.

- Full GCloud source suite: 962 pass; 1 skip; 0 fail; 4899 expect() calls.

- Three type checks, runtime/catalog generation and manifest validation passed.

Installed and live qualification remain required. The prior created campaign was independently
disposed with one 21-delete owning-engine apply, two 21-absence rounds, empty destroy plans and
stable empty state. Original live, typed-plan and read-only timeout/service failures remain
unchanged. TODO3 and full issue acceptance remain open; PR #1698 stays draft until the required
gates pass.
