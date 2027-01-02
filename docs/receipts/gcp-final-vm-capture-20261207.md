# Original final VM capture

An insert can be admitted after the current before observation round selects its targets. If
Terraform then finishes, final capture previously required an early VM packet for that target and
processed final targets sequentially. The collector now obtains a first final VM and serial packet
from the original insert and baseline using the actual final callback and reader. Declared final
targets progress concurrently, and all target attempts settle before a retention failure is
reported.

The existing early-to-final handoff retains its source and serial pairing checks. First final
samples are single use: absence or failure cannot become a later attempt. Copied sources, changed
incarnations, ownership changes, retired before sources, and final expiry remain refusals. The
original operation and final reserve are unchanged, and this change grants no guest or execution
acceptance.

Final polling retains full byte verification before reserve admission and after capture, with the
existing admitted file, parent, opened descriptor and latched watcher checks on internal reads. A
closing reserve check refuses slow final verification that crosses the original deadline. Callers
without the compiled identity guard retain the full-check polling path.

Validation:

- Original regression: five failures reproduced missing first-final capture and blocked independent final target progress; original failure evidence retained privately.
- Initial focused checks: 28 passed, 130 assertions.
- Selected VM, final, queue, bootstrap, factory, cloud reader and cleanup checks: 189 pass; 0 fail; 831 expect() calls.
- GCloud source suite: 962 pass; 1 skip; 0 fail; 4863 expect() calls.
- Final-reserve regression: repeated costly full checks exhausted the original reserve before the change; full-admission failure, closing-byte failure, actual replacement/restoration and slow closing checks are retained. Focused source safety: 25 passed, 81 assertions, including five isolated final-reserve cases.
- Final runtime, executor, input, VM, queue and factory source checks: 134 pass; 0 fail; 714 expect() calls.
- Final GCloud source suite: 962 pass; 1 skip; 0 fail; 4847 expect() calls.
- Three plugin type checks and generated runtime/catalog/manifest checks passed after both changes.

Installed and live qualification remain separate gates. The prior owned deployment was independently disposed; its original live and typed-cleanup failures remain unchanged. TODO3 and full issue acceptance remain open, and PR #1698 stays draft until the required live and publication gates pass.
