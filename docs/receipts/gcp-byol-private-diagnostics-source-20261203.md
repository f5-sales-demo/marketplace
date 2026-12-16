# GCP BYOL authorization failure diagnostics

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.

The current prepared HA scope passed native discovery, new owned access keys,
a source-owned BYOL review and independent current document/funding checks.
Its authorization call then refused with a generic validation/read failure
before any creation plan or cloud mutation. Native arguments matched the exact
reviewed request. The original unrecorded cause remains unknown.

Authorization now retains bounded private original failures at funding and
terms-authorization stages. Public output includes only fixed phase/stage,
evidence digest, observed mutation flag and guidance. Authentication exceptions
keep their original type and setup guidance. Persistence failures preserve both
original causes without reporting success. Apply guidance now names the apply
failure rather than a cleanup failure.

No terms review, funding, identity, document, five-minute freshness, approval or
procurement guard is relaxed. This provides diagnosis, and does not establish
authorization, cloud creation, guest/HA health, typed cleanup or publication.

Validation: two original missing-diagnostics cases were reproduced before the
change. The current suite passed 957 tests (one skipped), with 4,814 assertions.
Forty-two focused cases, all three typechecks, runtime build, catalog and
dependency checks passed. Fresh installed diagnosis remains required.
