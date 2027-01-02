# GCP provider serial text fidelity

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.

The current live capture retained a Google serial response whose provider
offsets describe 78,180 bytes while the returned UTF-8 text occupies 78,186
bytes and contains three replacement characters. Comparing those different
representations as identical bytes stopped VM capture. The original raw
response and failed capture remain private and unchanged.

The reader now records the original provider offsets, returned text length,
replacement count, and an explicit false raw-console byte-equivalence flag.
Only a bounded UTF-8 replacement expansion is accepted. Missing fields,
unexplained mismatches, backwards ranges, offset gaps, changed VM identities,
expired evidence and changed private sources continue to refuse.

CE and observer serial material carry the same fidelity record. ASCII SSH host
fingerprints must still match the original VM-bound wire keys through the owned
parser; replacement inside a fingerprint cannot authenticate a key. Decoded
text retention does not establish original raw console bytes, guest health,
traffic, or publication.

Both current cloud scopes were independently disposed through the previously
authorized pinned Terraform CLI exception. Current typed read-only review
refresh passed after expiry, but typed execution refused when its review became
stale during readiness. Full live qualification and that timing issue remain
open.

Validation: 948 GCloud cases passed (one skipped). The full Terraform run
passed 1,435 cases and failed six Python entry points because the selected
runtime lacked pytest. All six passed through the existing development
Python/pytest/psutil environment (nine entry-point cases, 17 assertions).
Three packaged-runtime cases, three typechecks, runtime build, catalog and
dependency checks passed. The original failure log remains private. This is
source validation; fresh installed/live acceptance remains open.
