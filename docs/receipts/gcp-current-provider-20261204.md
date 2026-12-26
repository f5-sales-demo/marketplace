<!-- markdownlint-disable MD013 MD060 -->
# Current GCP provider qualification

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.
Delivery: draft <https://github.com/f5-sales-demo/marketplace/pull/1698>.

The current XC provider is 15.17.16, published at 09:34 UTC on December 4, 2026.
Fresh qualification refused the superseded 15.17.14 tuple before registered
preparation or cloud submission. Terraform 1.17.3 and Google 8.12.0 remain current.

Normal Terraform installation verified the published provider signature with key
ID 7282C542DC88E217. The release binds source commit
`872731805dea45789ceb19727b3dd4038d885cf3`.

| Binding | SHA-256 |
| --- | --- |
| Normal two-provider lock | `e891698253bb3c66fa9c29bedc6d48c4a075a24b928549fd0fc08e82d183ebff` |
| XC Linux executable | `ef8038ddc741154e4c86bad594120299dad2b12ce386f5951e60858e9b8b89ca` |
| Actual provider schema | `0ec08dc6886cf059a75db7462d33286ed24963536f09a96cde7d224ca28f2c30` |

Actual provider-schema output is byte-identical to the previously qualified schema.
The admin public-key and SLI-only service fields retain their exact mapping.
Current TypeScript, Python and packaged consumers select the authenticated
15.17.16 executable and lock. Historical receipts, schema fixtures and frozen
cleanup executors retain their original bytes.

This artifact and source verification does not establish installed deployment,
guest authentication, networking, health, recovery, typed cleanup or publication.
Fresh installed qualification and all issue acceptance gates remain required.

The issued-provider terminal checks and pending-outcome retention use named helpers
that preserve every original ordered identity predicate and persistence check.
The native fixture suite has a 120-second test deadline, records the actual exit
signal, removes successful scratch, and retains bounded failure diagnostics with
an explicit release condition. All production deadlines and coverage remain fixed.

Validation passed: 75 native Python cases, 50 affected bridge tests, 957 GCloud
tests with one existing skip, all three typechecks, runtime builds, Pylint,
mypy and Ruff. Fresh actual installed qualification remains required.

When the controller retires its before phase during final capture, an observer
reference can now bind fresh final sources after the same-owner and original
input checks pass. Further before reads refuse. Integrity failures and copied or
mixed errors continue to block final binding; original temporal endings remain
in private diagnostics. Startup, command, sampling and final-reserve bounds are
unchanged.

The actual controller-retirement regression failed before this repair and passes
after it. All 49 affected lifecycle tests, 957 GCloud tests with one existing skip,
three typechecks and the runtime builds pass. Live qualification is still required.
