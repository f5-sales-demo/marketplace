<!-- markdownlint-disable MD013 MD060 -->
# GCP issue 1559 acceptance matrix

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>. Delivery: draft PR <https://github.com/f5-sales-demo/marketplace/pull/1698>.

This continuation starts from candidate `66d48b9314cf6c6224078122e298b54821706920` and fetched main `687541f9`. The candidate has been reconciled in a fresh issue worktree. Full issue acceptance remains incomplete. Historical successes are attributed to their original receipts; they do not qualify this changed candidate.

## Original runtime verification failure evidence on December 2 UTC

The next original plan refused its Terraform runtime prerequisite before
execution. Native ADC verification succeeded, but the public runtime path
closed its session and returned only the generic stage. The detailed original
runtime and possible closure causes were not retained for the operator.

The changed path uses the existing bounded private failure writer after the
original closure attempt and returns its immutable digest through the existing
stage error. It retains both errors when closure also fails and grants no
execution authority. Focused regressions passed 24 tests / 155 assertions.
Actual runtime diagnosis and fresh installed/live acceptance remain required.

## Observed publisher guide revision on December 2 UTC

The current publisher guide changed its revision to December 2 while the
original image ancestry, artifact URL, checksum, software, OS, build,
architecture and machine facts stayed identical. Source qualification now
compares those compatibility facts exactly and retains the actual observed
guide revision in the support record and its hash. A changed revision with an
unchanged support hash is refused. Fresh preflight still obtains the original
image and publisher document through the owning source capability.

The current native image and document inputs passed changed source qualification.
Thirty-nine publisher and preflight tests / 171 assertions passed. Provider
architecture remains absent, and byte equivalence, execution and publication
claims remain false. Startup limits, signer release/final checks and the
frozen operational-health profile are unchanged.

## Publisher polling repair on December 2 UTC

The original apply passed its 15-second startup gate in 12.258 seconds.
Its bootstrap publisher produced the native bootstrap record after 131 ms;
the parent observed it at 9.001 seconds while polling through the full signer
guard. The callback finished at 16.230 seconds, so that publisher retained
submitted false and exit 73. Original failures remain unchanged.

The changed source uses the same admitted identity checks for polling and
output reads: original context and provider inputs, request, claim and source
directory. Full signer checks remain mandatory before release and final
capture. Native local regressions preserve slow signer checks and refuse
request, claim and context-input replacements. The tests passed 48 cases /
283 assertions across six files. Original startup, command, operation and
final-reserve limits remain unchanged. Installed and live HA qualification
remain separate requirements.

## Current publisher guide revision on December 2 UTC

Actual installed discovery excluded the F5 image when the current guide
revision no longer matched its pinned contract. Independent native image
ancestry and document reads found one changed field: the guide revision moved
from November 24 to December 1. Artifact URL, checksum, software, OS, build,
architecture and machine facts remained identical.

The current contract now binds that exact revision. Previous guidance and
the original discovery refusal remain attributed to their original evidence.
Reported image architecture remains absent; supported architecture still
requires exact publisher and ancestry qualification. This refresh establishes
no byte equivalence, guest health or HA acceptance. Publisher and preflight
regressions passed 38 tests / 163 assertions. Ruff formatting and 37 installer
tests plus four subtests passed; the original formatting CI failure is retained.

## Current Terraform artifact qualification on December 2 UTC

A later official catalog read selected Terraform 1.17.3 while Google 8.12.0
and XC 15.17.14 remained unchanged. Native vendor signature verification
confirmed the pinned vendor key and archive checksum. The Linux executable
reported 1.17.3. Native read-only initialization reused the authenticated
provider packages and retained the exact current lock bytes.

Current source binds new deployments to the new Terraform executable.
Installation may preserve the reviewed previous default without selecting
that executable for current deployments. The original failed creation inputs,
executables and collector evidence remain unchanged. The current candidate
passed 87 Python tests and four subtests, 23 artifact tests / 68 assertions,
and 138 reader and bootstrap tests / 789 assertions. Three typechecks, the
runtime build, catalog and dependency checks passed. Installed and live
qualification remain required. The earlier full Terraform run and its
unproven watcher failure remain separately attributed.

## Current XC provider and fixture cleanup qualification on December 2 UTC

The preceding failed scope was independently disposed through its explicitly
approved owning-engine cleanup. The actual cleanup exited zero. Two read-only
verification rounds each observed 21 independent absences, an empty destroy
plan and stable empty managed state. Original failed creation and reader
markers remain unchanged; this does not qualify the unavailable typed path.

The latest official catalog selects XC 15.17.14 with Terraform 1.17.2 and
Google 8.12.0. Native initialization verified the XC signing key and generated
the exact new provider lock. The token and Secure Mesh site schemas match the
previously qualified mapping. The existing authenticated Google binary and
lock block remain unchanged. This artifact verification declares no cloud
resources and does not establish guest or HA acceptance.

Current source admits only the new authenticated tuple and rejects the
superseded lock and creation executable. The fixture-cleanup regression now
runs one allocation case from each of its two test files, checks both cases
executed, and verifies all temporary roots were removed. Its 30-second bound
is unchanged; the ordinary full suite still owns every other test.

Validation includes 24 focused tests / 67 assertions, the full GCloud suite
with 942 passes and one existing native-lane skip, and corrected creation-reader
and compiled bridge regressions with 22 passes / 97 assertions. Three
typechecks, runtime builds, catalog and dependency checks passed. The broader
Terraform suite finished with 1,415 passes and two failures. The stale reader
fixture was corrected and its regression passed; the unchanged final-reserve
test passed alone after a latched watcher event in the full run. The watcher
cause remains unproven, and the original full run is not reported as green.
Fresh installed HA, every networking and lifecycle profile, required CI/review,
merge, publication and published installation remain open. PR #1698 stays draft.

## Bootstrap publisher output guard repair on December 1 UTC

The fresh original apply passed its 15-second startup gate in 12.174 seconds.
Checkout preserved the provider-issued seven-day JWT expiry and consumed it
using only the remaining original operation lease. The later filesystem
publisher exceeded its separate 15-second startup gate: output binding
completed at 12.585 seconds and its callback completed at 15.868 seconds.
The publisher retained submitted false and exit 73. The parent create retained
an unresolved completion; this campaign does not establish HA acceptance.

Terraform 2.4.239 checks output prefixes against the admitted original request,
claim, context inputs and publisher directory without repeating the complete
signing guard. Full release and final input checks remain required. GCloud
1.7.142 and Platform 6.3.76 carry the rebuilt runtime. No startup, command,
freshness, operation or final-reserve deadline was extended.

The failing-first regression uses the real local Linux publisher. It verifies
that output reads do not repeat signer checks and that replacing an original
request still refuses publication before submission. Validation: 84 source
tests / 694 assertions, three typechecks, runtime builds, catalog and dependency
checks passed. These tests do not establish cloud or guest acceptance.
Original process closure, separately reviewed cleanup, fresh installed HA
qualification and every later first-release gate remain required. PR #1698
stays draft.

## Bootstrap checkout lease repair on December 1 UTC

The committed installed candidate passed the unchanged 15-second startup gate:
the original collector callback completed in 12.3 seconds and the native
Terraform command was released. Bootstrap publication then failed because a
provider-issued JWT had a seven-day issuer expiry and checkout passed that
expiry to the shared 24-hour consumer-lease validator.

GCloud 1.7.141, Platform 6.3.75 and Terraform 2.4.237 preserve the original issuer
expiry and bind checkout eligibility to the remaining original monotonic
operation budget. The checkout records both expiries and the original budget.
Single-use claims, uncertain-consumption refusal, the 24-hour formatter guard,
the two-hour operation and separate five-minute final reserve remain enforced.

A failing source regression reproduced the seven-day rejection. The changed
regression verifies that a partly elapsed two-hour operation receives only its
remaining lease, retains the issuer expiry, clears consumed token material and
refuses replay. Validation: 75 source tests / 557 assertions and three typechecks.

The earlier failed scope was independently disposed through a separately
reviewed, explicitly approved owning-engine cleanup exception. Two subsequent
read-only rounds each verified 21 independent absences, an empty destroy plan
and stable empty managed state. The original failure and claims remain
unchanged. This does not qualify typed cleanup: the original reader reference
was never published. Fresh checkout consumed the token with the original
remaining lease, while publication failed at the later publisher startup gate.
Guest, health, traffic, typed cleanup and full first-release acceptance remain
open. PR #1698 stays draft.

## Startup output verification repair on December 1 UTC

A controlled source reproduction exercised the complete eight-stage collector
with the original 52-file input monitor and managed context-directory checks.
Collectors completed at 14.2 seconds, but the final full input check exceeded
the unchanged 15-second startup bound. The original native gate retained
submitted false, exit 73 and physical group closure.

Output prefix reads had repeatedly invoked whole-collector verification.
Terraform 2.4.236 separates their primitive original input-identity guard from
collector verification. Full checks before command release, ongoing collector
verification, final byte checks and the original operation/reserve budgets remain
required. GCloud 1.7.140 and Platform 6.3.74 carry the rebuilt runtime.

The changed source probe completed collector startup in 11.6 seconds and passed
the full release check for a disposable local actor. Its later collector failure
after that actor exited remains recorded. Offline HTTP and the local actor
establish source startup behavior only; they do not establish installed cloud,
guest, health or traffic acceptance.

Validation: three focused tests / 46 assertions, 87 shared tests / 591 assertions
and 109 integrated startup tests / 748 assertions; three typechecks passed.
Independent verification closed all 15 probe process groups before removing
approximately 3.9 GB of disposable software and duplicate fixtures. Minimal
native phases and original failures remain in private canonical receipts.
Fresh installed HA qualification and every remaining first-release gate remain
open. PR #1698 remains draft.

## Initial unreleased cleanup acceptance on December 1 UTC

Source `beb106af` (GCloud 1.7.138, Platform 6.3.72 and Terraform 2.4.234)
qualified the original invoked-but-unreleased initial Terraform cleanup through
ordinary installed Ubuntu tools. A separate source-owned proof retained the
original reader groups, immutable creation inputs and failed capture markers.
It neither manufactured state nor replayed the consumed deployment approval.

Independent review verified the exact empty saved destroy plan, original source
bindings and 21 fresh JSON 404 responses. Registered completion and two later
resumes each reported 21 absent objects with no apply submission. A final
independent check verified the empty current destroy plan, stable absent state
and another 21 fresh absence responses. Original failed creation and earlier
cleanup markers remain preserved. Unused campaign keys and 36 disposable
credential/environment copies were retired; three original startup input files
and referenced provider artifacts remain needed for diagnosis.

A real Terraform 1.17.2 regression established that state locking creates a
transient state file during empty destroy planning. Source-issued absence
verification now holds the existing application/source locks, admits only the
exact read-only command and uses a separate verification executor lock.
Ordinary stateful planning/application retains Terraform locking. Current
compiler and source closure checks reject copied authority and preserve earlier
failed evidence.

Validation: 124 neighboring tests / 813 assertions; final recovery tests
22 / 176; compiler and closure tests 26 / 230; packaged tests 14 / 92.
Three typechecks, runtime builds, catalog/dependency/privacy checks and normal
commit hooks passed. Supported installation verified 980 committed files with
safe write permissions; doctor returned 71 OK, zero warnings and zero errors.
Settings and unrelated plugins were preserved. The earlier full candidate
suite remains attributed separately: 2,692 tests / 17,757 assertions / 382 files.

This accepts the initial cleanup path. The original 15-second startup failure,
fresh HA deployment and guest/health evidence, every required native/Terraform
lifecycle/networking profile, CI/review/merge, publication and published
installation remain open. Isolated pinned Python and owning TypeScript reader
timing probes became ready in 2.38 and 1.99 seconds; they did not reproduce or
resolve the complete startup failure. The original record places reader
invocation late in the parent startup window, and further phase attribution
remains required. No new cloud campaign was submitted.

The [explicit Terraform prerequisite guidance](gcp-explicit-terraform-prerequisites-20261129.md)
records fresh ordinary installed Ubuntu project/discovery/refusal acceptance
and ready statuses on the current SDK/provider tuple. A scoped disable/enable
check exposed incomplete prerequisite guidance; its original failure is retained.
The source repair passes 780 GCloud tests and preserves pre-provider refusals.
Changed installed guidance now passes five actual registered calls, including
explicit Terraform requests with its scoped plugin enabled and disabled.
The [post-bump tracker repair](gcp-post-bump-tracker-20261129.md) fixes the newly
observed CI generation order; current CI and live lifecycle/publication gates
remain open.

Diagnostic campaigns have been submitted. The user removed the numerical campaign cap; cloud budget is not a campaign-count gate. q28 closed without submission. [q30](gcp-q30-disposable-diagnostic-20261026.md) completed independently verified cleanup after a host-trust refusal and separate read-only cleanup recovery. Its original stopped serial reader and failed capture remain unresolved. [q31](gcp-q31-installed-runtime-and-diagnostic-20261026.md) completed independently verified cleanup after a CE SSH host-algorithm negotiation failure. Historical preparation sections retain their original versions, counts and evidence attribution; those statements do not describe current authorization.

The [q35 disposition and TLS reader qualification](gcp-q35-disposition-and-tls-reader-20261026.md)
closes q35 without an infrastructure submission. Fresh independent reads verified
all 21 resources absent, all 42 original process identities and descendant groups
absent, and the preserved writer lock unheld. The original launcher failed during
prerequisite inventory with a TLS handshake EOF before an HTTP request. Its exact
cause remains unknown; the original plan and failed execution remain preserved.

Attempt 250 qualifies a version 2 consumer using the independently verified
explicit TLS 1.3 profile. All 50 reader and consumer tests pass. Eleven current
sources compiled and their actual scanner inputs were verified. Four fresh live
Platform reads negotiated TLS 1.3 and returned verified NOT_FOUND bodies. This
qualifies the read transport and campaign disposition. The next disposable
campaign requires fresh q36 scope, keys, configuration, plan and admission.
GCP guest mappings, lifecycle and traffic acceptance, review, publication and
published user-scope runtime acceptance remain open. The managed Mac requires
ordinary user privileges; sudo and MDM changes are outside this workflow.

The [session construction qualification](gcp-session-boundary-offline-20261026.md)
passes 30 current regressions, including actual routed PTY classes with explicit
local children. It preserves both ownership checks and the frozen 15-second SSH
prompt within a 60-second complete construction operation. The fresh source
also replaces one synthetic URL test literal; its credential refusal behavior
passes. Attempt 235 qualified the current plugin bytes through normal marketplace
installation and ordinary configured-model runtime. Live GCP guest evidence
remains incomplete after q31.

The [v15 host trust successor](gcp-keygen-host-trust-offline-20261026.md)
passes 137 offline parser and consumer tests for documented cloud-init 24.4
generation output, independent wire-key and randomart verification, legacy final
sections and conflicting evidence. All nine frozen v14 files are unchanged.
Attempt 236 preserved that parser in the v16 campaign successor and qualified
current admission and collector tests. Every successor still requires verified
installed-byte provenance, fresh scope, keys, reviewed plan, current prerequisites
and original ownership. Both guest mappings remain held; q30's stopped reader
and unresolved locks remain isolated.

Attempt 235 retained 485 installed files and verified automatic Platform
installation, explicit Terraform installation, setup/status, doctor,
disable/enable, upgrade, actual registered operation refusals, ordinary terminal
rendering and isolated removal. GCloud 1.7.25, Platform 6.3.9 and Terraform 2.4.4
were exercised with source-matched xcsh `33d1e443d` and Bun 1.4.2. The configured
model authentication passed. This qualifies staging installation and the bounded
runtime checks; publication and published user-scope installation remain open.

q31 created the reviewed 21 resources once, started capture before create and
bound all four original numeric VMs. Observer provisioning and four serial-bound
Ed25519 pins passed. The CE a session failed because its SSH offer contained only
`rsa-sha2-512,rsa-sha2-256`. The earlier Ed25519 scan had succeeded; the reason
for the difference is unknown. No CE session or complete guest capture was
accepted. A separate 300-second final capture completed, followed by one reviewed
delete-only apply, 21 independent absences, empty destroy, stable state and two
resumes without submission. The original controller and process group are absent.
The successor will select fresh serial-verified RSA CE keys with modern SHA-2
signatures and preserve observer Ed25519 trust, strict checking and all bounds.

## Isolated Python prerequisite correction on November 26 UTC

The selected source-qualified copied interpreter now owns its wheel-installed
PyYAML 6.0.4, pytest 9.2.0 and psutil 7.2.2 dependencies. Eight prerequisite
cases and actual isolated startup pass. Both previously blocked inventory
cases pass, and Terraform typechecking passes with the declared frozen consumer
dependencies. The failed borrowed-environment and missing-dependency attempts
remain retained. Terraform 2.4.197 and the generated catalog/tracker reflect the
wrapper repair; historical evidence remains preserved. Full source, CI/review,
published installation and all original live acceptance gates remain open.

## Original expiry and full setup qualification on November 26 UTC

The [original provider expiry and setup receipt](gcp-original-provider-expiry-setup-20261126.md)
records independently verified same-provider renewal after expiry, 79 original
observation rounds and exact original-budget cleanup of three local resources.
It also records successful supported forced setup and profile preservation.
The original host lock is retained and resolved; interrupted-lock source recovery
and published consumer verification remain open in xcsh #5231.

The original broad suite had one distinct five-second wrapper failure. The
changed wrapper passed, then exposed an isolated-Python dependency gap in the
coordinated fixture. Earlier transport source labels are preserved separately
from the tested child-source authority. Changed-source, CI, installed and all
original live gates remain required. No new cloud campaign was submitted.

## Current delivered installation and runtime on November 26 UTC

The [current delivered installation receipt](gcp-current-delivered-installation-20261126.md)
qualifies GCloud 1.7.97, automatic Platform 6.3.41 and explicit optional
Terraform 2.4.198 through supported installation, authentic Terraform upgrade,
status/doctor, exact bytes, disable/enable and removal. Ordinary Ubuntu
`bun dev` at xcsh `d49dd10d` and Bun 1.4.5 verified canonical skill selection,
registered configuration execution, native-default and explicit-Terraform
unavailable-operation refusals, wrong-engine refusal and natural terminal closure.
Existing user settings and historical evidence remain preserved.

Independent verification covers 462 current snapshot files and both original
Mac-only source mirrors. Native CI prerequisite PR #5241 merged after actual
ARM compilation and all applicable checks passed. PR #5243 subsequently merged
normally at `156ba557` after all applicable fresh CI, including ARM compilation,
passed. Draft PR #1698's original plugin suite remains running and partial.
Fresh Google verification still requires human authentication. All original
live, profile-recovery, review, publication and published installation gates
remain open. The retained input-wrapper signal incident remains disclosed.

## Current bounded acceptance on November 26 UTC

The [installed runtime and hermetic factory receipt](gcp-installed-runtime-hermetic-factory-20261126.md)
records the source repair, supported snapshot installation and ordinary Ubuntu
runtime evidence. Historical sections below retain their original attribution.

| Gate | Current evidence | Remaining acceptance |
| --- | --- | --- |
| Platform dependency and optional Terraform | Current GCloud/Platform/optional Terraform 2.4.198 installation, bytes, status and doctor | Published installation |
| Installation lifecycle | Authentic current Terraform upgrade, disable/enable, exact installed bytes and removal | Published artifacts and user-scope smoke |
| Ordinary installed runtime | Current canonical installed skill/config execution, native-default, explicit Terraform and wrong-engine refusals | Full supported lifecycle execution and published smoke |
| Authentication failure and expiry | Credential-free registered refusal; same original provider renewal across expiry; independent closure and exact local cleanup | Managed GCP insertion, guest/service acceptance and published smoke |
| Factory source | Eight failing-first cases repaired; 19 related cases and 22 runtime/tracker cases pass; type, catalog and normal hooks pass | Broader current-source suite and current-head CI |
| Full setup | Fresh supported installation; all six forced setup steps, status, doctor and independent profile preservation pass | Published prerequisites and interrupted-lock source recovery #5231 |
| Original guest evidence | Source/default registration qualified | Fresh attributed complete bootstrap journals and container evidence |
| Networking and lifecycle | Explicit holds for unqualified mappings | Every original profile and operation on both engines and topologies |
| Traffic and recovery | Original timing and content requirements retained | Fresh route, application, loss, outage and restoration evidence |
| Cleanup | Earlier independent 21-resource closure retains its own receipt | Each future campaign needs complete independent cleanup |
| Delivery | Linked draft PR and preserved immutable assets | Required review, current-head CI, merge, publication and published smoke |

Full #1559 acceptance remains incomplete. The independently verified checkpoint
preserves 4,789 recent evidence files; active captures remain partial. This
continuation submitted no new cloud campaign and preserved all historical locks.

## Current source and native prerequisites on November 25

The [installed capture and packaging source receipt](gcp-installed-capture-packaging-20261125.md)
records normal factory registration, the failing-first HA cleanup scope repair,
750 passing GCloud cases, 98 shared cases and 33 generated-runtime cases.
Unchanged Terraform and Platform source scopes retain their original 1,285 and
352 passing cases. The absent agent-validation dependency is now installed at
published xcsh 24.0.0, and its actual parser passes. Runtime chunks satisfy the
unchanged size gate; type, dependency and lint checks pass.

Source-matched Ubuntu native build and probe pass at xcsh 24.0.0 and Bun 1.4.5.
Final staged hooks and commit, supported installation and ordinary Ubuntu
`bun dev` for these changed bytes remain open. Fresh original guest capture and
same-provider expiry renewal, every original networking/lifecycle/traffic/
recovery/cleanup gate, CI/review/merge, publication and installed published smoke
remain required. Earlier failures and immutable historical assets stay retained.

## Current installed runtime on November 24

The [current runtime receipt](gcp-current-installed-runtime-20261124.md)
qualifies 834 installed files from `d69661ba`, automatic Platform dependency
installation, optional then explicit Terraform installation and 11 doctor
checks. A fresh ordinary Ubuntu `bun dev` session at xcsh `f825957460` and
Bun 1.4.4 executed one project-identity call and two exact readiness calls.
Native default and explicit Terraform selection passed; both returned zero
actions with no approval. Normal exit returned code 0, and independent reads
verified both original process groups absent. All 884 archived evidence files
passed independent hash verification. The failed preliminary transcript
checker remains retained.

The factory remains inactive and untracked. The runtime reported the held GCP
mapping and shared runner capabilities explicitly. Complete factory before/final
source and real guest capture, same-provider expiry renewal, every original
lifecycle/network/traffic/recovery/cleanup gate and CI/review/merge/publication/
published installation remain open. No GCP apply was submitted.

## Source continuation on November 17

The [original observer client renewal checkpoint](gcp-observer-renewal-source-20261117.md)
now includes the Linux-qualified V2 renewal continuation on CI-qualified head
`3cf2ca07afc661852f3ef0421b5cfc698b59947c`, with the original snapshots
preserved. PR #1698 remains draft
with `Closes #1559`. Current-head CI remains an independent gate.

Failing-first tests reproduced the V2 CE receipt incompatibility and retention
error chaining. Explicit issuer dispatch, separate historical installation/fresh
peer evidence and CE receipt guards now have source tests. Nine final packet and
dispatch cases, three pure regressions and local source lint/build passed.
The renewed helper enforces peer freshness inside every probe and rejects a
deadline beyond the original freshness window; failing-first evidence is retained.
The interrupted Ubuntu run does not qualify the final source. Both worktrees and
private evidence are preserved while the verified workstation is unavailable.

Final Linux validation, original GCP guest access/capture, callback handoff,
default capture and actual token renewal remain open. Native/Terraform single-node
and HA networking/lifecycle/traffic/recovery/cleanup, ordinary installed Ubuntu
runtime, CI/review, merge, publication and verified installation remain open.
Historical evidence, unresolved locks and immutable v12.3.1 remain preserved.

## Original xcsh observer source checkpoint on November 12

The [observer source receipt](gcp-original-xcsh-creation-observer-20261112.md)
records 38 failing-first Python regressions, a published-provider loopback
fixture, complete Site/Token target coverage and the pinned shipped observer.
All 1,298 current family tests and three runtime builds pass. Earlier failures
remain retained; one input-monitor refusal has no demonstrated cause.

SDK citation and scoped-installation repair PR #5169 merged after applicable
exact-head CI and supported installation passed. Merged-main automatic release
then stopped on Claude client-version drift. Repair PR #5171 and version PR #5172
merged after all applicable CI passed. Tag v23.10.13 exists and publication
CI is active. Published SDK downloads and installed consumer checks remain
pending. Default capture and the
runtime activation pin remain held. No new GCP campaign or full live acceptance
is claimed.

The [input-monitor attribution receipt](gcp-input-monitor-refusal-attribution-20261112.md)
retains the unresolved historical cause, private scheduling diagnostics and the
failing-first sanitized first-refusal implementation. The updated shared family
passed all 1,301 tests and all three runtime bundles built successfully. This
source evidence does not replace the remaining installed or live gates.

## Current prerequisite checkpoint on November 12

The [published-provider fixture receipt](gcp-published-provider-fixture-20261112.md)
records fresh direct-registry installation of Terraform 1.17.2, Google 8.11.0
and xcsh 15.16.2, verified executable/lock hashes, and an original published
provider process/sink-descriptor/receipt join against a synthetic loopback API.
The corrected fixture passed no-change planning and mock teardown. Its initial
failure and partial state remain retained. This is not live GCP acceptance.

The SDK callback repair merged in xcsh PR #5165. Its separate corpus refresh
is in PR #5167 after complete local binary/source/tarball installation smoke,
45 focused tests, normal hooks and privacy checks passed. Exact-head CI/review,
SDK publication and installed consumer verification remain open. The marketplace
merge index and source-owned prepared scope remain preserved; consumer typechecks
still require the published SDK repair. Default capture and the runtime activation
pin remain held pending their separate installed and live qualification.

## Earlier source and SDK checkpoint on November 4

Source code at `b8d61bc6289863e419b7300849eea1354200ddf9` is delivered to
draft PR #1698. It descends from current main without merge conflicts.
GCloud 1.7.28, Platform 6.3.10 and Terraform 2.4.6 use qualified SDK 23.10.8
for development. The SDK release and installation CI passed, and downloaded
Linux artifacts and published declaration bytes matched their reviewed source.

The standard individual plugin typechecks and combined source/test check pass
with zero diagnostics. GCloud has 491 passing tests, Terraform 119 and Platform
263. Three runtime builds, strict dependency and minimum-runtime checks,
twelve runtime/tracker tests, source lint, staged secret/privacy checks and
normal commit hooks passed. The canonical tracker preserves all 2,678 tasks
and historical receipts.

Optional server-owned Google ADC sessions now bind private snapshot ownership,
bytes, principal, audience, approved token endpoint and domain, original lifetime
checks, retirement and independent executor closure. Selected ADC failures
cannot fall back to another credential source. Existing stored deployments and
their cleanup paths remain unchanged. The standard installed extension still
needs the qualified production worker and policy bridge; source admission
components alone do not enable cloud execution.

An original Terraform test run used signal-producing disposable fixtures and
remains unqualified for the no-signals constraint. Revised tests model signal
requests and retain real natural-exit evidence. They do not prove termination
of an actual kernel-stopped process. Original failures and historical executor
locks remain preserved.

New plugin bytes and SDK 23.10.8 require fresh ordinary Ubuntu `bun dev`,
registered-tool and installed marketplace acceptance. Historical installed
checks remain attributed to xcsh `33d1e443d` and their original plugin snapshots.
No fresh GCP deployment, guest completeness, traffic, lifecycle or networking
acceptance is established by this source checkpoint. Native/Terraform single-node
and HA campaigns, recovery, teardown/restoration, required review and CI,
qualified plugin publication and published user-scope installation remain open.

## Linux execution continuation on November 4

Source commit `9000708486c72bb6a5ab086d9fff41bc4df56866` adds Linux AMD64
provider-package verification and a trusted capture-startup hook. The verifier
preserves exact provider source/version, reviewed lock bytes, Go package hashes,
file ownership and executable identity. ELF architecture and executable-header
checks reject malformed or foreign packages. Eleven package tests pass after
four failing-first cases. The retained Google 8.7.0 and XC 15.13.0 Linux packages
also pass against their original reviewed lock and executable hashes; the
original files and receipts are unchanged. Package verification grants no
execution authority.

The capture hook receives an immutable original gated process identity and
private stream paths before command release. Failed or late reader startup
prevents submission. Final capture waits for that same startup callback to
settle within the original reserve. A missing or inaccessible stream now reaches
final capture; incomplete evidence retains its unresolved claim. Four new
failing-first cases and the existing executor cases pass. A real pinned
Terraform 1.16.6 version invocation exercised the hook, preserved the same
original identity and independently closed its process group without signals.
Its private transport receipt has SHA-256
`c285def76ffa3eeb7dd8f7ab473a447a8d1c15e99747114930c89d03491f4282`.
This is transport evidence, not installed-tool or GCP lifecycle acceptance.

The focused Terraform/Platform run passes 404 tests and 2,230 assertions.
Both native TypeScript checks, three runtime builds, source lint and normal
commit hooks pass. The tracker preserves 2,678 tasks and 473 assertions.
An initial run without the documented owned Python fixture failed its
psutil/pytest prerequisites; those failures and diagnostic directories remain
private. The corrected run uses the qualified fixture. Legacy TypeScript 5.9.3
SDK diagnostics also remain retained; the required native compiler passes.

Fresh Ubuntu credential checks verified selected AWS STS identity and both
Google CLI and ADC principal, scope, audience, conservative expiry, project
access and the original observer image. ADC bytes remained unchanged. Google's
[OAuth discovery contract](https://www.googleapis.com/discovery/v1/apis/oauth2/v2/rest)
specified the successful token-inspection endpoint and query parameter mapping.
The earlier HTTP 429 cause remains unknown. Authentication is time-bound and
must be checked again before planning. No cloud resources were submitted.

The standard installed extension still lacks the production ADC policy bridge
and actual cloud/serial/SSH reader/controller integration. Current source needs
fresh supported marketplace installation and ordinary Ubuntu `bun dev` tool
acceptance. Full native/Terraform networking, lifecycle, traffic, recovery,
teardown/restoration, review, CI, publication and published user-scope gates
remain open. Plugin, lint, security and all three platform installer checks
passed at `c04dda619c282029722a35b980634bd59e69c371`; the earlier Mac installer
capacity failure is retained. The changed capture-hook source requires its own
CI results. PR #1698 remains draft; no publication hold or historical failure
has been cleared.

## Current implementation and verification

Source `9dd1b22fee06cd03a4d473c2e381a2c41d9c1f67` adds Linux user-scope
observer runtime preparation to standard Terraform integration setup and status.
The installer copies the qualified Python 3.15 interpreter, installs the exact
psutil 7.2.2 wheel without pip, and verifies its 16 files, interpreter bytes,
canonical configuration and real SDK/kernel process semantics. Foreign,
incomplete, aliased or changed installations refuse and retain their files.
Setup and status report a missing or unverified prerequisite explicitly.

The first real installation rejected legitimate empty wheel directory records;
a failing-first test and independent vendor inventory qualified the correction.
The next attempt exposed the previously known interpreter-shim home problem.
Its partial installation and failure receipt remain preserved; the initial
temporary-file probe did not retain stderr, so that failed capture remains
incomplete. The corrected constructor invokes the verified canonical interpreter,
binds `pyvenv.cfg` to its base and retains private command output and results.
A fresh isolated installation and subsequent inspection passed. This qualifies
runtime dependency preparation, not normal marketplace or GCP acceptance.

The executor now uses isolated Python startup and refuses the declared Python
and native-loader overrides before launch. A shared test run exposed readiness
visibility before the bootstrap JSON write completed. A slow-writer test failed
first; the producer now flushes complete data, makes it immutable and publishes
it atomically without overwriting an existing path. All 15 executor tests pass
using the prepared interpreter. Seven installer safety cases pass. The combined
Terraform/Platform/integration run passes 471 tests and 2,859 assertions; both
native typechecks, Python lint/type/format checks and normal hooks pass.

All three installer platforms, plugin, lint, security and linked-issue checks
passed at the preceding delivered head `dd48c86647a3c0e4a316e91e04bc72c50286c865`.
The new source still needs its own delivery and CI, supported marketplace setup,
ordinary Ubuntu `bun dev`, actual production ADC/capture integration and the full
live acceptance matrix. No cloud resources were submitted. Historical failures,
collector bytes, q12, v12.3.1 and publication holds remain preserved.

GCloud 1.7.30 declares Platform as its required marketplace and integration setup dependency. The current Platform manifest is 6.3.12. Terraform 2.4.15 remains optional. Linux setup installs the pinned Terraform binary and prepares the observer runtime in user scope without sudo. Public Terraform paths request the installed shared runner before opening deployment storage; missing installation returns `terraform_setup_required` with installation and setup commands. The historical session helper retains its original optional runner behavior for stored executors.

Every declared operation appears in the plan/apply schema. Operations without qualified consumer mappings return a schema-v2 refusal with their owning engine, exact requested operation and unmet mapping, reviewed-plan, identity and restoration requirements before cloud reads. Upgrade and failover aliases use that same refusal boundary. This exposes availability; it does not implement those mutations.

The schema-v2 recovery result measures failover from disruption start and repair from restoration-command start. Action completion cannot reset the clock. Route recovery, content-verified application recovery, outage duration and loss remain separate. The 120-second boundary is inclusive; missing traffic, content mismatch and a later failed observation invalidate recovery. Historical receipts and stored deployment intents are not rewritten.

Failing-first dependency, dispatch, optional Terraform and timing regressions were retained privately before repair. Validation passed 561 lifecycle tests across 102 files and 75 shared/runtime/tracker tests, plus Platform, Terraform and focused GCloud typechecks, three runtime builds, catalog and lifecycle checks. The resolved merge passes pre-commit, changed JS/TS/JSON Biome (warnings retained), catalog consistency, staged Gitleaks and staged PII enforcement. The first hook run exposed catalog formatting; the catalog was formatted and the corrected run passed without changing its generated content.

## Installation and normal development runtime

Current runtime acceptance is routed to the Ubuntu workstation by explicit user instruction. The managed MacBook cannot sign software. [Attempt 312](gcp-ubuntu-installed-runtime-20261031.md) qualifies 489 current installed files in an isolated Ubuntu worktree at xcsh `33d1e443d`, Bun 1.4.2 and a source-matched Linux native addon. Configured-model native and explicit-Terraform refusal execution, ready setup/status, bounded interactive rendering and supported removal passed. All 32 recorded original process groups were independently absent. Historical Mac runtime receipts remain attributed to their original executions; published installed acceptance and full live behavior remain open.

The staging catalog is named `issue-1559-acceptance-staging`. It contains frozen plugin snapshots and is installed through the supported marketplace CLI into an isolated acceptance profile. GCloud installation also installed Platform; Terraform was initially absent. Qualified marketplace IDs passed disable, enable and upgrade. A second upgrade consumed a changed runtime snapshot. Initial attempts using bare IDs failed and were preserved; the CLI requires `name@marketplace` for those marketplace operations.

Source-matched xcsh `33d1e443da267361b1be4af8936941b82a57198c`, Bun 1.4.2 and its existing native build were used. Ordinary `bun dev` loaded installed plugins without `--plugin-dir`, adapter replacement or fetch replacement. With the existing saved context, GCloud and Platform reported ready. Interactive setup reported ready with no setup required. The noninteractive `--json` setup attempt correctly refused the human-only interface.

The configured `gpt-6.1-sol` model selected the installed GCP skill and executed registered wrapped `gcp_ce_upgrade` and `gcp_ce_failover` tools in separate ordinary RPC sessions. Results retained native default and explicit Terraform respectively, refused the unqualified operation and reported `mutationAttempted=false`. A 120-by-40 ordinary interactive terminal capture rendered the actual upgrade refusal and its unavailable state without truncation. This is a bounded rendering check, not full visual acceptance. A separate configured-model session executed registered `gcp_compute_discover` with an isolated unauthenticated GCloud configuration. Independent `gcloud auth list` returned zero accounts; the tool returned `validation_or_read_failed` and `mutationAttempted=false`, preserving the generic failure rather than inventing an authentication diagnosis. Doctor found the plugins directory and retained package-manifest/node_modules warnings. Supported `plugin uninstall` removed the three staging plugins; final list verified removal. The unsupported `plugin remove` attempt is retained. Raw model and terminal transcripts remain private.

## Requirement matrix

Fresh authenticated installed discovery now passes in an ordinary configured-model
RPC session. The installed GCP skill selected exactly one registered discovery
call for the explicit project and region. Five read-only receipts and matching
rendered data returned 14 F5 image candidates, 763 regional machine-type entries,
113 quota entries and 58 enabled APIs, with billing enabled. IAM, organization
policy, capacity, NIC limits and license acceptance remain unknown. All 485
installed files were retained before supported isolated removal. This qualifies
discovery only; no guest or infrastructure operation was submitted.

Network-change classification now retains schema-v2 interface deltas, explicitly
refuses unqualified internal CE role/VRF remapping and requires original NIC/private
IP allocation and restoration review for network/subnet changes. Google's current
[interface update reference](https://docs.cloud.google.com/sdk/gcloud/reference/compute/instances/network-interfaces/update)
supports network/subnet changes and documents possible private IP reassignment.
The [multi-NIC reference](https://docs.cloud.google.com/vpc/docs/multiple-interfaces-concepts)
does not qualify CE guest remapping. Five failing-first cases pass after repair;
SLO replacement priority and existing engine/ownership refusal remain intact.
These planner receipts remain nonexecutable, and historical receipts are preserved.

A retained hermetic run exposed two Terraform test fixtures whose successful
subprocess paths exceeded their one-second budgets. Their success budgets are
now separate from deliberately short deadline assertions; output limits,
cancellation and the dedicated apply deadline remain tested. Production timing
policy is unchanged. The original failure remains private.

| ID | Issue requirement | Implementation and tests | Installed behavior | Fresh live evidence | Publication status / remaining gate |
| --- | --- | --- | --- | --- | --- |
| 1 | Qualified site/bootstrap/registration/interface/health/routing/upgrade mappings and immutable API/policy binding | Existing pinned contract and ownership tests pass; broader routing/upgrade mappings remain unqualified | Installed skill and operation refusals exercised | Historical narrow boot/health receipts only | v12.1.3/v12.3.1 preserved; qualify missing mappings upstream before enabling consumers |
| 2 | Skill, identity/discovery/inventory, versioned topology, plan/evidence and scoped tools | Existing schema-v1 topology preserved; all operations exposed with schema-v2 refusal evidence | Attempt 235 skill selection and real registered tool execution pass | q31 diagnostic provisioning and independently verified cleanup; guest capture failed before CE acceptance | Complete operation-specific executable intents and evidence before claiming parity |
| 3 | Restricted shared storage, authorization, checkpoints and Terraform runner | Existing suites pass; public path now uses the installed shared runner | Required Platform installed; optional Terraform prerequisite retained | One reviewed diagnostic create and delete-only cleanup; installed apply remains open | Qualify operational mutation dispatch and installed saved-plan execution |
| 4 | Async reconciliation, exact ownership, one-use bootstrap, engine persistence and restoration | Existing focused/shared tests cover narrow native/Terraform paths | Engine selection preserved in real model results | Historical narrow reconciliation/cleanup retained | Native HA and expanded recovery remain unqualified |
| 5 | Exact image/license, funding/APIs/IAM/org policy/quotas, sizing and homogeneous one/three-node NIC/VRF topology | Existing validation and prerequisite tests pass | Existing authenticated context reports ready | q31 fresh prerequisites, 21-resource provisioning and four original VM insert identities; those prerequisite reads are now historical | Recheck exact billable plan, quotas and IT-funded association before each campaign |
| 6 | External IP, Cloud NAT and explicit firewall/proxy egress | Narrow external-IP implementation; candidate NAT/firewall planners | Explicit unsupported paths retained | No fresh profile traffic | Qualify every requested profile on each engine |
| 7 | Static insertion, separate ILB ingress/next-hop routing and supported NCC/Cloud Router BGP | Candidate planners do not grant execution admission | Unqualified operations refuse before cloud reads | No effective-route/BGP/return-path proof | Missing qualified F5 mappings and consumer execution/traffic evidence |
| 8 | Verified CE-interface backend binding and symmetric content traffic | Interface/identity tests and narrow observation implementation | No traffic acceptance claim | None | Disposable clients/origins, health/backend joins and independent route/traffic receipts required |
| 9 | Software/OS upgrades, coupled replacement, targeted repair, reviewed failover and owned networking restoration | Explicit operation refusals; candidate power/replacement/restoration helpers | Upgrade/failover unavailable behavior exercised | None | Current supported targets, qualified mappings, durable execution and full live qualification required |
| 10 | Recovery within 120 seconds with separate route/application/loss/convergence facts | Failing-first clock regressions repaired; delayed completion, exact boundary, late recovery, transient success and missing content tested | Source evaluator only | None | Measure each live disruption and restoration-command start independently |
| 11 | Focused/shared tests, builds, catalog/dependencies, lint/privacy and real prompts | Current observer candidate: 1,429 shared/canonical tests and 11,565 assertions; three native typechecks/builds, provider validation, tracker, privacy and normal hooks pass; 153 private collector tests passed | Historical ordinary installed prompts passed; new SDK/plugin snapshots need fresh Ubuntu acceptance | No cloud mutations in runtime probes | Qualify current registered-tool execution, authentication behavior, doctor warnings and published artifact smoke |
| 12 | Fresh original-bound guest capture and Terraform HA acceptance | New observer translator accounts for all 21 resources, pins the numeric image ID and restricts SSH; public dispatch and owned observer teardown remain held. Attempt 236 passes 467 collector, 198 trust, 167 admission, 25 focused Python and 166 Bun tests; two conditional fixtures exercised through Python | Attempt 235 normal installed runtime passed without a private PluginInterface | q31 created and independently cleaned 21 resources; CE host-algorithm negotiation failed; no accepted guest capture | Prepare fresh serial-verified RSA CE trust; both guest mappings remain held; q30 reader and locks stay unresolved |
| 13 | Both engines, single/HA, lifecycle and interruption campaigns; final reconciliation/no-change/typed teardown/absences | Existing narrow engine and cleanup code/tests preserved | Changed candidate not live qualified | None for this continuation | Full resource inventories, reviews, content traffic, final state and restoration evidence required |
| 14 | Review/CI/merge, immutable new publication, published user-scope installation and cleanup | Source checkpoint delivered to conflict-free draft PR; current-head CI and review remain separate gates | Historical isolated staging only; new snapshots unqualified | SDK prerequisite release verified; GCloud/Platform/Terraform publication remains held | Keep PR draft until source, installed and every applicable live gate passes; then qualified plugin release and published installation |

The balanced-disk preflight now checks `SSD_TOTAL_GB`, with failing-first cases for exhausted standard quota and missing, duplicate or insufficient SSD quota. The shared Terraform runner accepts a minimal empty-state summary only when the stable raw state proves the pinned version, zero resources and zero outputs. These source repairs preserve original source and executor evidence; publication and changed-candidate installation remain open.

## Session policy and authentication continuation

The session-policy continuation at `3e30733a97c44ab01254cd16b83c25211caba079`
adds a server-owned resolver after owner/stage validation. It clones requests and
freezes the selected policy/executor for each session. Separate project sessions
cannot share or redirect credentials through options mutation. Legacy execution
options remain supported; a resolved ADC policy requires its own executor.

New authentication code validates an authorized-user snapshot, refreshes through
the fixed Google endpoint, uses the documented token inspection request and
verifies selected project access. Original-input checks surround every request.
HTTP status and independent input failures are retained without exposing token
URLs. The input monitor latches write/restore or identity changes; admitted file
and parent identities must be preserved rather than recaptured.

A fresh real HTTPS authentication passed against a monitored private snapshot.
The original credential file stayed unchanged. The first probe refused the
group-writable global configuration directory; its failure remains preserved,
and permissions were not changed. The corrected copy uses a no-follow owned
file read and verifies identities before and after copying into the private
workspace. The private authentication receipt has SHA-256
`170cd7196ecd6a802cd4ee24877d6bb46158999ab0237d8f5c17ccfe509db120`.
It qualifies that authentication component at its recorded source hashes;
it does not qualify installed tools, the original provider or GCP lifecycle.

A concrete CI failure exposed the root Terraform probe test's stale command
count after runtime verification was added. The current contract and missing
interpreter guidance now pass, including unexpected-error preservation. The
combined Terraform/Platform/root integration suites pass 491 tests and 2,946
assertions; both native typechecks and normal source hooks pass. Runtime builds
and the tracker pass. At that checkpoint the standard extension still needed the
concrete resolver factory, original-budget executor and actual cloud/serial/SSH controller. All
installed, live, review, publication and published user-scope gates remain open.

## Installed runtime factory continuation on November 5

Attempt 387 wires the standard Terraform extension to a concrete server-owned
runtime resolver. New GCP sessions verify installed Python 3.15, psutil 7.2.2,
Terraform 1.16.6 and the pinned Google 8.7.0 and XC 15.13.0 provider packages.
The factory freezes owned Google ADC and selected Platform credential snapshots,
retains original input monitors and the two-hour monotonic budget, executes
through the signal-free runner and independently verifies original group closure.
Existing legacy manifests retain their original credential and executor path;
opening an existing deployment as new refuses before writing a mode receipt.
Linux setup and verification honor the same server-selected runtime directory.

The trusted capture prerequisite now runs before saved-plan consumption and
before GCloud records submission or invokes its mutation notification. Three
failing-first cases became 20 passing regressions. The actual command-release
boundary still checks capture startup independently. No capture implementation
is configured in the standard factory, so new GCP Terraform apply remains refused.
This preserves the plan for review rather than recording a false submission.

A fresh real ADC factory probe ran Terraform version, initialization, validation,
planning and saved-plan inspection with zero resource changes. An attempted
apply refused for unavailable capture and left its exact checkpoint in `planned`.
Natural session disposal independently verified its original execution groups.
The private receipt has SHA-256
`1ca4711b611528d301f1891137cb922289539ba9c2fb731893ac8b2c25597ae1`.
AWS STS authentication also passed independently. These are source component
checks; they do not establish ordinary installed-tool or GCP lifecycle acceptance.

The combined GCloud, Terraform, Platform and root integration/lifecycle suites
passed 977 tests with 4,662 assertions. Both provider typechecks, dependency
validation, three runtime builds and isolated bundle-loading tests passed.
Privacy enforcement found synthetic fixture labels; corrected labels and their
assertions pass enforcement and all 13 session regressions. Original privacy
failures, stale assertion failure and earlier factory probe failures remain private.
Normal local commit hooks passed. The delivered predecessor's plugin, lint and
all three installer checks passed; the changed head needs its own CI results.

The actual original-bound cloud/serial/SSH capture controller remains unfinished.
Fresh supported marketplace installation, ordinary Ubuntu `bun dev`, the full
native/Terraform networking and lifecycle matrix, guest capture, content traffic,
independent cleanup, review, merge and qualified publication remain open.
Historical q12, immutable v12.3.1, failed captures and unresolved locks are preserved.

Attempt 388 repairs account inspection to use the same selected server environment
as the ADC source, instead of ambient gcloud configuration. The new regression
reproduced the missing environment binding before repair; 21 focused factory and
session tests, the required Terraform typecheck, three runtime builds and seven
installed-bundle/integration regressions now pass. Privacy enforcement and secret
scanning pass. A fresh real authentication/no-change factory probe retained the
unsubmitted checkpoint and independently verified original group closure; its
private receipt has SHA-256
`3e9c479de4b1e016fcfc4fa542e29ded3a2f8157ca01acdecaa97ce6aae4f445`.
It remains source component evidence with zero cloud submissions.

Review of the frozen guest adapter found signal-producing cleanup. The frozen
files remain unchanged; their successor must close SSH sessions naturally,
independently prove all original reader groups absent and retain unresolved
readers and claims. This discovered defect remains part of the capture work.
Plugin and lint CI at the delivered factory checkpoint remain queued; installer,
linked-issue and workflow-security checks passed. No queued check is counted as
acceptance, and all remaining installed, live and publication gates stay open.

Attempt 389 binds the compiled capture callback to explicit original ADC,
Platform, workspace and runtime input identities. The context copies and freezes
the admitted decimal file and parent identities without filesystem recapture.
Original provider packages are inspected through the owning monitor and cannot
be replaced by a later or concurrent handoff. Final input checks remain separate
from the operation deadline; capture assertions cannot recurse through themselves.
Serialized flags cannot replace the trusted callback functions.

A failing-first concurrent-provider test exposed two different identities being
accepted during overlapping final checks. Comparison and admission now occur
after the final check without an intervening asynchronous gap. Five context tests
and the complete 984-test suite with 4,685 assertions pass, as do the Terraform
typecheck, three builds, seven bundle/integration regressions and privacy enforcement.

The first corrected-source probe failed during provider signature retrieval.
Its exact initialization diagnostics and independent original group closures
are retained. After the home-address SSH timeout, the explicit travel jump
verified the same Ubuntu machine and helper; direct SSH subsequently recovered.
A fresh bounded request retrieved the exact release signature without bypassing
Terraform verification. A changed successor then passed real authentication,
normal provider initialization, validation, no-change planning, original context
and provider input inspection, and independent closure. Its private receipt has
SHA-256 `db03e44d231a81409402bfa3db0f93db3f400f2f8be8b484d6883cdc084cbd44`.
This source component recorder cannot start cloud mutation or qualify guest capture.
Zero cloud resources were submitted. The actual cloud/serial/SSH transport and
controller, source-matched installed runtime and every remaining live, delivery
and publication gate remain open.

The tracker initially failed with `ENOSPC` on Ubuntu's root filesystem.
A private archive retained and verified all 2,981 inactive npm content-cache
files before that regenerable cache was reset, recovering 853 MB. Repository
content, historical evidence, collectors and locks were preserved. Task-scoped
temporary files now use the data volume. The corrected tracker and staged
privacy checks pass, retaining all 2,678 tasks and 473 assertions.

Attempt 390 closes a credential-admission gap before private snapshot creation.
The factory previously compared only credential bytes between initial source
selection and acquisition. It now requires the original file and parent
identities to match as well, rejecting same-byte replacement or writes without
recapturing an identity. The global configuration directory remains unchanged;
its existing permissions do not weaken the private snapshot monitor.

Three failing-first regressions became four passing source-admission tests.
The focused 27-test run and shared 509-test run with 2,995 assertions pass, along
with the Terraform typecheck, builds, bundle/integration checks and privacy
enforcement. A real current-source admission and Google authentication probe
passed with independent closure and zero cloud submissions. Its private receipt
has SHA-256 `a53a91f01b459619a15ab82cb90676b82aff39c0291a95e0630c06668ec51343`.
This admission evidence does not qualify the unfinished SSH transport or any
installed, guest, networking, lifecycle or publication gate.

## Guest campaign boundary

The original three-campaign allowance covered q24, q25 and q26. The user then authorized q27 and subsequently removed the numerical cap. q31 is the seventh submitted campaign; q28's unused plan remains sealed and must never be submitted. The [q30 diagnostic receipt](gcp-q30-disposable-diagnostic-20261026.md) records the serial trust refusal, isolated read-only child and independently completed cleanup. The [q31 receipt](gcp-q31-installed-runtime-and-diagnostic-20261026.md) records the different CE SSH negotiation failure and completed cleanup. Continue changed successors within the existing task authorization, with fresh scope, executable bindings, current prerequisites and independent plan review. Complete cleanup before another campaign. No historical launcher, plan or authorization may be replayed.

The [offline process-completion receipt](gcp-process-completion-offline-20261025.md) qualifies the concrete separate transport and native identity-reader change after q27. The final full collector suite passes 464 tests with zero skips; the actual Python/Bun bridge passes 44 tests. All 24,324 sealed q27 files and 485 qualified plugin files remain unchanged. Selected lint retains inherited findings, and required private route/path findings remain private enforcement failures. Neither result qualifies live guest behavior or clears either mapping hold.

The new private collector launches real nested SSH with strict original-bound host trust, campaign-only keys, disabled forwarding, bounded PTY handling and durable partial receipts. Frozen v7, host-trust and v6 dependency bytes are now verified before loading and again at session validation. Capture requires fresh original runtime listings, listing-bound container IDs, retained inspections and logs for bootstrap, VPM and exited containers. The 34-test offline suite and isolated Ruff E4/E7/E9/F checks pass; this does not constitute fleet strict Python lint or live capture qualification. Its independent ownership verifier and fresh serial receipts remain prerequisites for live execution. Capture cannot pass from completeness booleans alone: retained original-attributed journal/container files and their hashes are required, and journal timestamps must cover the required bootstrap interval. Missing or truncated evidence fails closed. A real SSH/authenticated guest session is still unverified.

A campaign must freeze observer image `ubuntu-2404-noble-amd64-v20261021`, numeric ID `4996011480491275419`, and give the observer no cloud service account. Review all 21 original resources, initial absences and the saved create plan; start capture before the single apply. Finish every outcome with the separate five-minute final-capture window, reviewed cleanup, 21 independent absences, empty destroy, stable state and two non-submitting resumes. Preserve unresolved executor locks. Do not submit an unchanged retry.

q12 remains closed as presumed transient, with its exact cause unknown. No historical qualification verdict, collector or immutable v12.3.1 asset is changed. Coverage stays at 36 placement profiles, 24 component services, 30 runtime services and zero exclusions.

## Documented Site access candidate

The following preparation and source-qualification sections are historical receipts. Their stated versions, campaign counts and pending steps belong to the recorded stage. Use the current campaign boundary above and the linked q27/process-completion receipts for continuation.

The [Secure Mesh GCP guide](https://docs.cloud.f5.com/docs-v2/multi-cloud-network-connect/how-to/site-management/deploy-sms-gcp-clickops) links token-only CE bootstrap to [Create Secure Mesh Site v2](https://docs.cloud.f5.com/docs-v2/multi-cloud-network-connect/how-to/site-management/create-secure-mesh-site-v2). These document Site-level `admin_user_credentials.ssh_key`, with local services enabled for the chosen network. The published XC 15.13.0 provider binary was independently initialized using Terraform 1.16.6; its fresh schema confirms access as `admin` and per-VRF SSH/DNS/web UI blocking. The complete generated candidate validates with Google 8.7.0 and XC 15.13.0, with zero errors or warnings.

GCloud 1.7.24 and Platform 6.3.9 add optional `initialAccess` schema version 1, profile `site-ssh-sli`. The two-interface, external-IP Terraform HA candidate binds one canonical Ed25519 public key without options or comments. It blocks SSH on SLO, permits SSH on SLI, and blocks local DNS and web UI on both. No CE VM metadata key, password, guest shell account or serial-login fallback is introduced. Unsupported engines/topologies/provider versions refuse; omitted access preserves historical configuration bytes and lifecycle fingerprints. Changed keys change intent, generated configuration and lifecycle bindings, invalidating saved authorization.

Failing-first tests cover translation, wrong engine, malformed wire keys, high-bit algorithm bytes, injected key options, legacy fingerprints and cleanup without health. The exact-byte regression initially failed and was retained before correction. The focused suite passes 41 tests; the broader GCloud/Platform/Terraform suites pass 735 tests. Platform strict typecheck, runtime bundles, dependency and generated-catalog checks pass. The frozen 34-test private v8 collector suite also passes. These are source and offline evidence, not proof of authenticated guest access.

Private preparation accounts for 18 CE resources plus observer VM, separately owned disk and narrowly scoped SSH firewall. Four failing-first preparation tests pass, checking all 21 objects, Site-level CE credentials, token-only CE metadata, distinct campaign keys, observer image pin, no configured service account, disabled IP forwarding and a single `/32` SSH source. The preparer has no submission entry point. Before apply, independent live checks must verify that the observer has no service account, all original numeric identities, 21 initial absences, the saved plan and capture readiness. No campaign has been submitted; all three first-stage allowances remain unused. Authenticated guest access, complete attributed bootstrap journals/container logs, HA health/traffic, independently reviewed cleanup and the broader issue gates remain open.

## Durable diagnostic continuation

All applicable CI checks passed for `6526957aded79d6b7c2911c64dbdb1d0400c3f08`; PR #1698 remains open and draft. Independent source comparison confirms that only CHANGELOG wrapping differs from the saved-plan implementation head `033b1ca8`. The original plan, prior failed CI evidence and runtime bytes remain preserved.

New private v9 diagnostic helpers pass 39 offline tests for exclusive campaign writers, durable hash chains, one-use submission claims, interrupted submission without replay, original insert identities, complete serial offsets, token expiry and replacement, NIC/VRF joins, observer identity, bounded command output, endpoint corroboration, listing-derived container capture and owned delete-only cleanup. Callback completion alone cannot qualify capture or cleanup. A full 200-line container-log tail remains incomplete. The frozen v8 adapter and historical collectors remain unchanged.

Fresh independent reads confirmed all 21 initial absences and the pinned observer image. Corporate funding and CE IAM, quotas, organization policy, image, NIC and zone checks passed. Observer-inclusive quotas and serial, logging and firewall permissions passed separately. A fresh BYOL review plan was retained without submitting consent or infrastructure. These time-bound reads must be refreshed and rebound at execution readiness.

The v9 helpers are not an end-to-end campaign executor. Original-VM guest provisioning, continuously attributed bootstrap capture, shared-runner cleanup integration, interruption recovery and live proof that the observer has no service account remain required before the first apply. No campaign allowance was consumed. Broader lifecycle, networking, traffic, review, release and installed-publication gates remain incomplete.

## Guarded execution qualification

The private diagnostic execution library connects reviewed create submission,
lazy original guest establishment, observations and independently recovered owned
cleanup. Final cloud and serial capture also runs when submission or guest access
fails. Original insert identities and stable independent state/live joins remain
required; missing identities and same-name replacements cannot be adopted.
Cleanup does not require registration or health. Unresolved readers, executors or
guest sessions retain their locks and block deletion.

Twenty-three synthetic orchestration tests cover ordering, startup failure, partial
apply, missing original identities, replacement, state drift, altered reviews,
interrupted observation and separate final capture. These tests provide local
evidence. Production mapping admission still refuses; no campaign CLI is enabled.
All three fresh campaign allowances remain unused.

No-submission reconciliation and the final no-change receipt join remain open.
The journal timestamp mapping still lacks verified Site CLI output and original
bootstrap coverage. Full live lifecycle, networking, traffic, review, publication
and installed artifact acceptance remain incomplete. Historical receipts, frozen
collectors and immutable release assets are preserved.

## Shared no-change state reader

The shared Terraform service now offers optional, explicitly typed inspection of
current nonsensitive state after an exact planned no-change receipt. It preserves
the planned checkpoint and submits no actions. Existing applied and interrupted
inspection still refuse planned checkpoints. Older installed runners do not gain
this capability implicitly. Two failing-first regressions and the 53-test
Terraform suite pass, including state drift, sensitive selections and stale
receipts. The final campaign consumer and original/current ownership join remain
unqualified; this upstream reader does not enable live campaign admission.

## Current receipt and ownership qualification

The private diagnostic bridge now has a separate read-only no-change state type.
It binds the later planned receipt to a preserved original create anchor, checks
unchanged resource identities and brackets the read with stable checkpoint/state
evidence. A versioned current ownership join preserves the historical ownership
receipt and refuses replacement, missing resources, stale bindings and rollback.
Unsubmitted startup reconciliation is qualified locally and makes no cleanup claim.

Later planning retains returned receipts before semantic acceptance. Interrupted
planning retains an unresolved recovery requirement and refuses an unchanged retry.
Actionable drift and interrupted current receipt recovery still require qualified
state readers. The complete campaign consumer remains disabled. Local helper tests
provide synthetic evidence; source CI excludes these private helpers. All three
campaign allowances remain unused. Live journal mapping, broader lifecycle and
networking, traffic, review, release and installed artifact gates remain open.

## Shared planned-state and receipt inspection

The shared Terraform runner now supports explicitly typed current-state inspection
behind a resource-only planned receipt. It returns observed state identities,
including original identities during replacement planning, and keeps the planned
checkpoint. A separate current receipt reader reuses the plan parser to verify
the stored receipt against its exact saved binary. It rejects consumed, partial,
malformed, altered or moving receipts and binary plans, and exports no private
state or bootstrap fields. Existing applied and no-change readers retain their
original checkpoint rules. These optional source capabilities submit nothing.

Private campaign recovery consumers remain disabled pending their qualification.
An incoherent interrupted plan remains unresolved; this reader does not repair
it or authorize cleanup. Source/snapshot reconciliation, final capture ordering,
live journal mapping, lifecycle/network/traffic, review, publication and installed
artifact acceptance remain open. All three fresh campaign allowances are unused.

## Private current resource evidence

The private bridge now has distinct current resource receipt and planned-state
read modes. They validate a later resource-only plan against the original
configuration, provider lock, backend and 21 resource addresses, then compare
actual state identities with preserved original ownership anchors. Supported
create, update, delete and replacement summaries remain read evidence. Neither
mode plans nor submits infrastructure changes. Current bindings remain separate
from the active historical receipt used by guest capture and cleanup.

Local qualification passes 299 Python tests across 27 selected suites and 129 Bun
tests with 650 assertions and two generic fixture skips. Twelve bundles,
typecheck, Ruff and scoped privacy pass. Tests cover changed original anchors,
stale/extra receipts, identity replacement, state/checkpoint movement, incoherent
receipt recovery and concurrent process locks. Both actual Python-to-Bun request
modes parse and refuse the retained source pin before authentication. Original
preparation hashes are unchanged; no live current-state proof is claimed.

Full campaign and cleanup consumers remain held. Missing original resources or
incoherent saved plans explicitly refuse; no historical ownership is rewritten.
Next qualify current ownership joins and reviewed cleanup using separately bound
current evidence, then final capture ordering and source/snapshot reconciliation.
Live journal mapping, lifecycle/network/traffic, review, publication and installed
artifact gates remain open. All three fresh campaign allowances remain unused.

## Current ownership and final capture ordering

A distinct private schema-v3 ownership join now binds actionable resource plans
to immutable original ownership and separately observed current state. It accepts
supported resource action summaries as read evidence, preserves the legacy
schema-v2 no-change API, and refuses missing or replaced identities. Neither join
rewrites historical receipts or authorizes cleanup.

The private controller records original-bound start and terminal evidence for its
independent final capture window before stopping capture and entering cleanup.
Returned capture results remain private and hash-bound. Failed, interrupted,
repeated, altered or inconsistently attributed capture remains unaccepted.
A separate ordering guard requires terminal evidence and a later independently
resolved stop. Late completion records deadline loss and grants no acceptance.
Both executable inventories include the new helper.

Qualification passes 313 Python tests across 28 selected suites, 129 Bun tests
with 650 assertions and two generic fixture skips, 12 bundles, typecheck, Ruff,
formatting and scoped privacy. These are private helper tests; source CI excludes
them. Unchanged collector integration evidence is reused from the earlier run.
No fresh live registration, health, traffic or cleanup claim is made.

Current cleanup still needs explicit qualification using the final capture guard,
separate current evidence, original ownership and a reviewed delete-only plan.
Full campaign, source/snapshot reconciliation, live journal mapping, broader
lifecycle/network/traffic, review, publication and installed artifact gates remain
open. All three fresh campaign allowances remain unused.

## Current destroy planning boundary

A private planning primitive now verifies an exact frozen Python journal and
retained final-capture result before inspecting current resource state, then
rechecks that proof before creating a destroy plan. It binds the terminal record
to the original create and a later resolved capture stop. It verifies the original
hash chain without changing Python floating-point timestamp representations.
Completed and failed captures remain unaccepted; deadline loss stays explicit.

The planner keeps original create and ownership anchors unchanged, retains later
observations and returned plans separately, and records interrupted planning
before refusing an unchanged retry. Current resource actions remain unsubmitted.
Its separate CLI mode and owned-cleanup consumer are still held for qualification.
Journal snapshots over the existing four-MiB read bound explicitly refuse.

Seven focused tests include the actual Python journal and terminal writer, both
capture outcomes, changed proof bytes, unresolved stops, planning interruption
and rejected returned plans. Local verification passes 313 Python tests across
28 suites, 136 Bun tests with 680 assertions and two generic skips, 14 bundles,
typecheck, Ruff and scoped privacy. Both actual read modes parse with the changed
executable inventory and refuse the retained source pin before authentication.
Original preparation and saved-plan bytes remain unchanged.

These private checks provide no fresh live cleanup or operational acceptance.
Next qualify the distinct current-cleanup protocol and owned-cleanup integration,
including reviewed delete-only submission and non-submitting recovery. The full
campaign, source/snapshot reconciliation, live journal mapping, broader lifecycle,
networking, traffic, review, publication and installed-artifact gates remain open.
All three fresh campaign allowances remain unused.

## Explicit current cleanup protocol

The private bridge now has a distinct schema-v2 current-destroy planning request.
It includes the frozen original final-capture snapshot in the exact input and
executable inventory. Existing read schemas remain separate. The explicit owned
cleanup consumer recomputes current ownership from independent live objects,
current state and original insert identities, then verifies terminal capture
before replacing the active receipt with a reviewed delete-only plan. Original
receipts and ownership remain immutable. Invalid returned plans cannot rebind
the active receipt; actionable resource changes are never submitted.

Consumed current preparation cannot be regenerated by a new coordinator or
routed through legacy cleanup. Read-only journal growth cannot mint another
planning attempt for the same receipt, state and terminal capture boundary.
Failing-first tests demonstrated both retry gaps before repair. A preexisting
cloud-client concurrency regression also exposed reservation after asynchronous
configuration I/O. Verified node names now allow reservation before the first
await, preserving invocation order and refusing concurrent requests.

Verification passes 324 Python tests across 29 suites plus 10 fresh offline
collector integration tests in 540.317 seconds, 140 Bun tests with 699 assertions
and two generic skips, 14 bundles, typecheck, Ruff/format and scoped privacy.
Eleven current-cleanup fixtures cover exact proof, changed ownership, invalid
plans, receipt separation, reviewed single submission and independent 21-object
absence, empty destroy, stable state and two read-only resumes. These are local
fixtures; no live cleanup or operational acceptance is claimed. Actual request
parsing accepts all three modes and refuses the historical source pin before
authentication. Original preparation and saved-plan hashes are unchanged.

The current consumer is an explicit private library path. Interrupted current
cleanup recovery, larger-journal qualification, the full campaign CLI and
source/snapshot reconciliation remain required. The audit identifies 11 plugin
files changed since q23's original implementation; its source pin remains held.
Live journal/runtime namespace mappings, lifecycle, networking/traffic, review,
publication and installed-artifact smoke remain open. All three fresh campaign
allowances are unused; frozen assets and historical partial cleanup are preserved.

## Read-only retained current cleanup recovery

The private bridge now has distinct schema-v2 destroy-receipt and actual-state
read modes. Requests bind either the immutable original create or the exact
recovered destroy receipt. Python retains destroy evidence separately from
historical active receipts and current resource evidence. Strict result checks
refuse wrong schemas, operations, private fields and missing identities.

A separate inspection verifies the original journal and resolved executor,
capture and guest barriers; exact retained proof, preparation and handoff request;
frozen final-capture journal prefix; original/current ownership; reviewed
delete-only receipt; actual state; and independent ownership. Consumed destroy
claims, duplicate anchors, missing or replaced originals, rollback and evidence
drift refuse. Changed executable hashes are reported without requalifying the
review. Inspection never plans, recreates a handoff, adopts receipts, regenerates
review or enables submission.

Fresh local verification passes 344 Python tests across 30 suites, including
10 offline collector integration tests in 585.733 seconds, 145 Bun tests with
757 assertions and two generic skips, 14 bundles, typecheck, Ruff/format and
scoped privacy. Five actual Python-to-Bun modes parse their exact inventories and
refuse the historical source pin before authentication. Original preparation
and saved-plan hashes remain unchanged. These are local fixtures; no live guest,
ownership, cleanup, traffic or operational acceptance is claimed.

Two additional shared Terraform regressions directly qualify destroy receipt
recovery and actual original-state reads behind empty destroy planned values.
They refuse removed operation bindings, sensitive fields, altered binaries,
private receipt metadata, consumed plans and changed actions. The runner suite
passes 52 tests with 343 assertions. Runtime code and artifacts are unchanged.

Recovered submission authorization and executor recovery, source/snapshot and
working-copy reconciliation, bootstrap journal timestamp and original runtime
namespace mappings remain required. Full lifecycle, networking/traffic, review,
publication and installed-artifact gates stay open. All three fresh campaign
allowances remain unused, and the PR remains draft.

## Current installation and documented access contract

The clean `c177be807588b9e730138a8d3f561606afedcd79` baseline has a fresh
attempt 189 supported isolated marketplace installation receipt. All 485 GCloud, Platform
and Terraform files matched; Platform dependency installation, explicit
Terraform installation, status, doctor, enable/disable, upgrade, ordinary
registered runtime state, byte retention and isolated removal passed. Fresh
configured-model inference independently verified the repaired gateway
authentication. Separate ordinary sessions selected the installed skill and
executed native upgrade and explicit Terraform failover tools. Both returned
`gcp_operation_not_qualified` with `mutationAttempted=false`. These are qualified
refusal checks; the requested operations remain unavailable.

A fresh 120-by-40 ordinary interactive session rendered the actual native
upgrade refusal and mutation state without capture truncation. This is bounded
terminal text evidence; full visual acceptance remains separate. Exact-head CI
at the stated baseline passed 20 checks with four skips.

A separate ordinary session executed the installed discovery tool against an
isolated GCloud configuration with independently verified zero active accounts.
It returned `validation_or_read_failed` and `mutationAttempted=false`. No
credential fallback or cloud mutation occurred. The actual generic failure
does not establish a more precise authentication diagnosis. The earlier gateway
failure is preserved; subsequent evidence closes that specific prerequisite.

Fresh official F5 GCP and Site v2 documentation agrees with the pinned XC
15.13.0 schema: the SSH public key belongs in Site admin credentials and permits
access as `admin`. The GCP metadata instructions specify `VmDnsSetting` and
token-only `user-data`. This resolves the metadata-path documentation assumption;
it does not prove original-node SSH access, bootstrap-period journal coverage or
runtime namespace mapping. All three fresh campaign allowances remain unused.

The [deployment context](gcp-deployment-context-20261025.md) includes this access
contract, supported Google network constraints and the five remaining F5 NCC
interface/session/policy/traffic joins. The later native result-framing repair
rejects empty or multiple result arrays and asynchronous non-operation replies
before recording completion. Original checkpoints and cleanup receipts are
preserved. Source tests and installed/live acceptance remain separate gates;
full issue 1559, review, publication and published installation remain incomplete.

## Native synchronous create identity recovery

New network/subnet completion receipts use schema version 2 and retain only the
exact original numeric identity and planned selfLink. Reconciliation and final
ownership capture refuse a replacement resource at the same name. Unknown
versions and malformed identities refuse before cloud observation. Legacy
unversioned completion receipts remain readable without submission or rewrite;
they do not acquire original-create identity evidence retroactively. Instance
operation and disk recovery paths remain intact. Failing-first tests retain the
original replacement failures and wrong-type stored identity failure. The
321-test CE suite and targeted TypeScript checks passed at attempt 184. Attempt
187 subsequently qualified installation of the current payload, including the
later asynchronous target repair. Live acceptance remains open; the preceding
installation and CI results belong to the explicitly stated current baseline.

## Native asynchronous operation target binding

The official Google discovery directory advertised Compute v1 revision
`20261016`. Its Operation schema defines `targetId` as a string uint64 that
identifies a specific incarnation of the target resource, and `targetLink` as
the modified resource URL. VM insert, start, stop and resize return Operation.
Two guessed documentation locations returned 404 and remain failed evidence;
the successful directory and advertised schema are retained separately.

New native VM operation receipts use schema version 2 and retain only the
original target ID and exact scoped selfLink alongside operation evidence.
Mutation submission checks the reviewed VM identity. Creation binds the
insert-operation target, then rejects replacement before boot-disk capture and
final ownership insertion. Async reconciliation retains and checks the original
target; missing or changed fields refuse. Field availability is not assumed
from the schema. Version 1 operation receipts remain readable without rewrite
or retroactive target evidence. No new engine or capability is enabled. Source
regressions and fresh installation still do not qualify live behavior; original
guest mappings, lifecycle/network traffic, recovery, cleanup, review and
publication gates remain open.

## Fresh guest troubleshooting contract review

Attempt 188 retained the official Site v2 troubleshooting guide through its
published link. It confirms VPM status and journal access, but its journal
examples omit year/timezone and use an unbounded follow command. It does not
document runtime namespace selection or `crictl` commands. The original journal
timestamp and runtime namespace holds remain unresolved. No guest access or
infrastructure submission occurred; all three campaign allowances remain unused.

The deployment context now records F5's SSD, sequential IOPS and etcd latency
recommendations. The proposed multi-zone topology still needs measured evidence
against these prerequisites. The documented disk diagnostic writes temporary
benchmark data and requires reviewed diagnostic scope. Documentation does not
qualify guest capture, topology performance, health, routing or traffic.

## Current runtime evidence boundary

Attempt 189 sealed its installation, actual model/tool transcripts, interactive
capture, negative discovery and removal receipts. The initial checker rejected
the intentional typed tool error. One failing-first regression and seven checks
qualified the retained refusal using exact call identity, project, engine,
rendered content and nonmutation evidence, without replaying the prompt.
The earlier broad-exception lint failure is retained; corrected capture helpers
pass style and privacy checks. Raw transcripts, credentials and state remain
private. The checkpoint SHA-256 is
`fe0381f558ab5734cd644847fbc0bb378e4fdefae6f1aa6e7c4de3ac5ff68b69`.

The [reviewed deployment prompt](gcp-reviewed-deployment-prompt.md) binds explicit
scope and researched controls. It does not authorize apply or clear guest
mapping, current-origin admission, lifecycle/network/traffic/recovery, cleanup,
review, merge, publication or published installation gates. All three fresh
campaign allowances remain unused.

## Reference guest command evidence

Attempt 191 verified bounded journal help/version/options and a fresh runtime
listing with one original-bound inspection on the existing KVM reference.
The [reference receipt](gcp-reference-command-contract-20261025.md) records the
observed systemd 252 compact UTC dialect, nine failing-first parser tests and
the existing shared parser's full container/namespace projection. Recent
journals and a listing that already includes namespaces do not clear either
GCP guest mapping hold. No infrastructure or guest configuration changed.

## Current q39 shared executor prerequisite

Attempt 293 reconciles the retained candidate with current main and adds a
trusted executor option to the shared Terraform service. The
[offline receipt](gcp-q39-shared-executor-offline-20261030.md) records 87 passing
source tests, two bundle checks and the retained failing-first results.

| Requirement | Implementation and tests | Installed and live evidence | Publication |
| --- | --- | --- | --- |
| Shared runner execution policy | Hook qualified offline | New bytes await normal installation | Held |
| Durable ownership and no replay | Service, runner and durable journal tests pass | Local interruption and real Terraform resumes pass; GCP pending | Held |
| Signal-free campaign execution | Local gate and saved-plan transport pass | GCP admission, bridge and guard pending | Held |
| Guest, lifecycle and traffic acceptance | Existing holds preserved | Fresh campaign evidence pending | Held |

The user removed the campaign-count allowance. Earlier allowance statements
remain historical evidence. Independent cleanup and a concrete qualified change
are still required before another campaign. Historical capture and reader
closure remain unresolved. Issue #1559 is incomplete.

Attempts 294 through 297 qualify the policy, durable journal, actual local gate
and their local transport composition. The
[local transport receipt](gcp-q39-local-transport-offline-20261030.md) records
21 policy, 12 journal, 20 gate and three integration tests. Real Terraform
admission remains disabled. These results do not qualify installed runtime,
live deployment or publication.

Attempt 301 qualifies actual Terraform 1.16.6 planning, single-use apply,
no-change reconciliation and typed teardown through the shared service with a
strictly local built-in resource. The
[local saved-plan receipt](gcp-q39-local-saved-plan-20261030.md) records 46 passing
tests and 194 assertions, exact admitted file hashes, original shared-workspace
claim binding and two resumes without execution after empty teardown. GCP
provider and credential admission, production orchestration, installed runtime
and every outstanding live or publication gate remain open. Reported CI checks
passed at predecessor `f7e60b79`; the PR remains draft.

Attempt 302 adds the shared provider package verifier. The
[provider package receipt](gcp-q39-provider-package-offline-20261030.md) records
read-only complete-package hash and architecture checks for the retained public
Google 8.7.0 and xcsh 15.13.0 Darwin ARM64 packages, plus 16 passing source and
shared-service tests with 62 assertions. No external provider execution or
production cloud consumer was enabled. Credential, configuration, saved-plan,
production process closure, bridge, guard and all live gates remain open.

Attempt 304 repairs the canonical presentation fingerprints after the shared
provider verifier changed their inputs. Twelve tracker and ownership tests
passed with 509 assertions. Exactly 59 rows reopened; prior evidence, receipts,
scopes and retirements were preserved. The PR remains draft.

Attempt 305 adds a private admission-only q39 successor. The
[input admission receipt](gcp-q39-input-admission-offline-20261030.md) records
exact frozen configuration and lock bindings, reviewed credential freshness and
lifetime checks, and exact saved create-plan identities. Synthetic offline
fixtures do not qualify live credential or plan evidence. No executor or cloud
consumer is enabled. Trusted live snapshot production, Platform workspace and
provider joins, independent absence and review, production deadlines, bridge,
guard, installation and all live and publication gates remain open.

Attempt 306 executes the locked external providers in a credential-free
validation fixture. The
[provider execution receipt](gcp-q39-provider-execution-offline-20261030.md)
records two natural command completions, complete schema and provider exit
evidence, and fresh independent absence checks for six recorded subjects. The
initial trace-size checker refusal is preserved and repaired by a separate
reader without execution replay. Production provider birth identities,
deadlines, live credential integration, bridge, guard and all live and
publication gates remain open.

Attempts 307 and 308 reverify current GCP account and project access, then
qualify original provider birth attribution in the credential-free fixture.
The [provider birth receipt](gcp-q39-provider-birth-offline-20261030.md) records
five Python tests, two actual validation tests with 24 assertions, seven
sampling rounds, independent birth reconstruction for both providers and fresh
absence checks. Historical closure flags remain false. Production deadline and
credential integration, bridge, guard, installed runtime, all live behavior,
cleanup, review and publication remain open.

Attempt 309 adds the shared immutable execution deadline component and a
versioned credential-free transport fixture. The
[deadline receipt](gcp-q39-deadlines-offline-20261030.md) records 57 passing
shared tests with 380 assertions, a real child running beyond sixty seconds,
and fresh independent absence checks for three original subjects. The
five-minute reserve is tested as a deadline contract; production final capture,
refreshable credentials, bridge, guard and all installed, live and publication
gates remain open.

Attempt 310 verifies the existing refreshable ADC path independently of CLI
authentication. The [ADC receipt](gcp-q39-adc-verification-20261031.md) records
seven passing guard and principal tests, verified server principal, audience,
scope and expiry, exact project access and four independent original read
group absences. The original credential file remained unchanged. Production
admission still needs an explicit ADC successor, exact workspace and environment
bindings and qualification of refresh during long execution. All subsequent
installed, live, cleanup, review and publication gates remain open.

Attempt 311 adds an explicit schema-two ADC admission successor. The
[ADC admission receipt](gcp-q39-adc-admission-offline-20261031.md) records
19 passing combined regressions and 11 passing final successor tests. Original
credential files, audience, environment and all saved-plan gates remain bound.
Long apply still requires separately reviewed refresh qualification and full
XCSH lifetime. No executor or cloud consumer is enabled; production snapshot,
workspace, bridge, guard and all subsequent acceptance gates remain open.

Attempts 313 and 314 qualify provider-refresh evidence consistency, a zero-cloud
local preparation plan and private capture components. The
[fixture receipt](gcp-provider-refresh-fixture-20261031.md) records 20 evidence
tests, 30 selected shared regressions, seven fixture-guard tests and an actual
saved plan with four natural closures. Terraform source version 2.4.5 retains
unchanged generated runtime bytes. The
[capture receipt](gcp-provider-refresh-capture-20261031.md) records 62 final tests
and a real disposable local process with four kernel/SDK identity boundaries and
independent closure. A failed capture's claim remains unresolved and preserved.
The actual tokeninfo callback and Google refresh across expiry have not run.
Neither preparation nor the new consistency checks admit apply. Production
controller, final capture, workspace, bridge, guard and every remaining live,
cleanup, review and publication gate remain open.

Attempts 316 and 317 repair the stale presentation tracker and qualify the
[controller clock and claim successor](gcp-controller-clock-20261102.md).
Thirty-seven focused tracker and renderer tests passed; all 23 reported CI
checks completed without failures at the delivered repair. Nineteen clock tests
and a real 48-second claim-lifetime test passed. Initial, periodic and final
system-clock samples retained the original deadlines, and independent process
group reviews preceded successful claim release. The frozen helper's expected
timeout and claim remain preserved. The actual controller, callback integration,
fresh local plan and Google token refresh across expiry remain unqualified.
No cloud apply is admitted; all subsequent live and publication gates remain open.

Attempts 318 and 319 qualify the
[original capture controller and callback fixture](gcp-controller-and-callback-fixture-20261102.md).
Eight budget tests and an actual disposable local controller passed, including
four original boundaries, three independent group absences and two read-only
resumes. Thirteen plan and context tests passed. A fresh saved plan contains
three local resources and three deferred Google reads, with zero cloud resources
and four natural execution closures. The actual original-budget apply controller,
dynamic callback context and real Google token verification across expiry remain
open. Changed callback bytes require fresh consumer bindings and review. The plan
is unsubmitted and every subsequent live and publication gate remains open.

Attempt 320 verifies
[current ADC and invocation trust](gcp-current-adc-trust-20261102.md).
Seven regressions passed. A fresh read-only refresh verified server identity and
project access while preserving the original credential bytes. Four original
read groups were independently absent. A stale source-boundary refusal and SDK
TLS-chain refusal are retained. The successful invocation used the existing
managed CA bundle through the documented process environment property; global
settings and credentials were unchanged. Actual original-provider refresh across
expiry, apply-controller context integration and every subsequent acceptance
gate remain open.

Attempts 322 and 323 now qualify
[real original-provider refresh and local cleanup](gcp-original-provider-refresh-live-20261103.md).
One original Google 8.7.0 provider produced independently verified distinct tokens
across real server expiry. Four raw kernel/SDK boundaries retained its original
identity, and the shipped shared verifier accepted consistency. Four original
groups were independently absent. Three owned local objects were deleted with
empty state and destroy planning, stable state and two read-only resumes. Zero
GCP resources were created. Production admission and every GCP lifecycle, guest,
traffic, review and publication gate remain open.

Attempt 324 repairs
[native sizing and tool contracts](gcp-native-sizing-and-tool-types-20261103.md).
GCloud 1.7.26 rejects invalid original NIC counts and uses typed schema builders
and error replies. The full 487-test suite and fourteen shared runtime/tracker
tests pass. Runtime builds pass and tracker history is preserved. The broader
TypeScript check has zero plugin diagnostics but still exposes 29 installed SDK
diagnostics; that qualification remains open. No lifecycle consumer or publication
gate is enabled by this repair.

Attempt 393 qualifies the [guest session adapter](gcp-guest-session-adapter-20261105.md).
The original-bound dispatcher and shipped PTY pass 60 shared Python tests,
830 shared TypeScript tests on Bun 1.4.2, strict source checks and three fresh
local SSH fixtures. The actual cloud and serial controller remains absent;
GCP Terraform apply, live guest capture, operational evidence, ordinary installed
runtime acceptance and all remaining delivery gates stay open.

Attempt 394 repairs the [process-lock fixture](gcp-lock-fixture-20261105.md)
with cooperative stdin closure and verified natural exit. Five focused lock
tests and 831 shared tests pass on Bun 1.4.2. The earlier constrained-execution
hold is resolved for this successor; actual cloud and serial capture, live
GCP acceptance, installed runtime, review, CI and publication remain open.

Attempt 395 qualifies [original-invocation final capture](gcp-final-capture-20261105.md).
Six dispatcher regressions and a real original-child timing regression pass,
with 27 focused and 838 shared tests on Bun 1.4.2. Final capture starts at the
failure boundary before natural completion waiting; original deadlines and
independent group-closure gates remain fixed. The actual cloud/serial controller
and all subsequent live, installed, review, CI and publication gates stay open.

Attempt 396 qualifies [engine persistence failure handling](gcp-engine-persistence-20261109.md).
Six failing-first regressions and 844 shared tests pass on Bun 1.4.2. Receipt
persistence failures cannot suppress matching final capture, erase earlier
failures or release a claim without required evidence. The original five-minute
reserve and independent closure checks remain fixed. Actual cloud/serial/SSH
capture and every subsequent live, installed, delivery and publication gate
remain open.

Attempt 397 implements the [source-owned cloud/serial reader](gcp-cloud-serial-reader-20261109.md).
Thirteen new regressions, 857 shared tests and a fresh actual Compute GET pass.
The installed-context entry point preserves admitted ADC/provider identities;
raw partial replies, original VM checks and documented serial offsets remain
bounded. The live read establishes one probe-name absence, with zero cloud
submissions. Live serial/guest evidence, original apply-provider and insert
attribution, the default controller and every subsequent acceptance gate
remain open.

Attempt 398 adds [original capture authentication and provider process inspection](gcp-capture-identity-and-process-reader-20261109.md).
Context version 2 binds the original authenticated principal/audience to its
admitted ADC snapshot. Ten real local process cases and 860 shared tests pass;
provider candidates remain explicitly unqualified for apply. Original Google
provider/reader live qualification, the full controller and all subsequent
acceptance gates remain open.

Attempt 399 qualifies the [provider reader exit boundary and independent cleanup](gcp-provider-reader-exit-and-cleanup-20261109.md).
The shipped reader retained the same real original Google provider twice and
independently observed original group closure after natural Terraform exit.
Both local objects and all 39 original process groups were independently absent.
A separate destroy-only recovery cleaned the earlier failed fixture without
resolving its failed capture or deleting locks. Fifteen Python cases and 960
shared tests pass. These are local component checks with zero GCP resources;
actual cloud apply attribution, the full cloud/serial/SSH controller and every
subsequent live, runtime, review, CI and publication gate remain open.

Attempt 400 qualifies the [original final reader reserve](gcp-final-reader-reserve-20261109.md).
A matching installed callback delivers the original parent's fixed five-minute
reserve to an isolated Python reader without extending Terraform's deadline.
Clones, changed original metadata and renewed actor windows refuse. The shipped
reader ran through a real local timeout boundary with all three original groups
independently absent. Six reader and two dispatcher regressions plus 968 shared
tests pass. Actual two-hour expiry and all cloud apply, full capture, lifecycle,
networking, traffic, installed runtime, review, CI and publication gates stay open.

Attempt 401 qualifies the [installed provider bridge](gcp-installed-provider-bridge-20261109.md).
Five shipped scripts are verified against compiled hashes before runtime use.
Three admission and eight bridge regressions plus 979 shared tests pass. The
actual installed resolver and authenticated contexts completed two default SDK
reads against one original Terraform invocation, including its fixed final
reserve. The empty plan has zero managed resources and all sixteen original
groups were independently absent. Cloud apply/insert attribution, full guest
capture, live lifecycle/network/traffic, ordinary installed runtime and every
review, CI and publication gate remain open.

Attempt 402 qualifies the [installed cloud reader lifetime](gcp-cloud-reader-lifetime-20261109.md).
Every authentication and Compute/serial request checks the original operation
or an admitted original final reserve. Five lifetime regressions failed first;
all fourteen isolated clock cases and 968 top-level shared tests pass. The fresh
authenticated source composition completed two default SDK reads and two real
Compute absence reads, including final capture. Its empty reviewed plan and
final no-change plan retain zero managed resources; all sixteen original process
groups were independently absent. Existing Python structure/module-resolution
CI failures are reproduced and require repair. The full installed controller,
cloud apply/insert attribution and every subsequent acceptance gate remain open.

Attempt 404 qualifies [reader structure and startup handling](gcp-reader-structure-and-startup-20261109.md).
Original executable, guard, budget, actor and capture structures now pass every
configured Python lint/type check. The frozen constructor reproduced two leaked
descriptors; the current failure path preserves unknown actor closure and
aggregates startup/persistence failures. All 49 Python regressions, 968 shared
tests and the complete hermetic plugin check pass. Fresh authenticated source
composition completed two SDK reads and two Compute absences against the same
invocation/final reserve, with zero managed resources and all sixteen original
groups independently absent. The default full controller, cloud apply/insert,
live guest/network/lifecycle/traffic, installed runtime and all delivery gates
remain required.

Attempt 405 qualifies the [insert operation candidate reader](gcp-insert-operation-candidate-20261109.md).
The official zonal operation GET supports names and numeric IDs. Five failing-first
cases preserve exact target identities, pending reconciliation, refusal and raw
evidence; 973 shared tests pass. A fresh default Compute GET verifies an attributed
probe-operation absence with zero cloud submissions. Green exact-head CI at the
prior reader checkpoint is verified. Legacy HTTP/protocol logging cannot alone
join original RPCs safely; operation candidates retain false qualification flags.
Original apply/audit/target joins, full capture and all live/delivery gates remain
required.

Attempt 406 qualifies [Terraform core apply hook candidates](gcp-terraform-apply-hook-candidates-20261109.md).
Thirteen tests and 64 assertions cover bounded framing, reviewed ordering,
identity, concurrency, replay, timing, malformed and ambiguous output. A fresh
pinned Terraform 1.16.6 builtin fixture passes original create and reviewed
teardown parsing, no-change planning, empty state and ten original group closures
without signals. Zero cloud requests were submitted. The installed apply gate
remains closed; core hooks do not establish original RPC, request/audit or insert
attribution. Full capture and all subsequent live, runtime and delivery gates
remain required.

Attempt 407 qualifies [deferred data hooks and the original Google trace contract](gcp-deferred-data-and-trace-contract-20261109.md).
The failing-first data-mode repair passes fourteen cases and 68 assertions.
An authenticated pinned provider read retains complete split HTTP blocks inside
a matching SDK read RPC, with the explicit reviewed reason in its header record.
A separate disposition corrects the marker-only metric while preserving the
original trace and receipt. Reviewed local teardown leaves stable empty state;
all eight original groups are independently absent and no cloud mutation occurs.
Google SDK normalization also has a documented fallback for an empty reason;
explicit configuration prevents it here. Original producer admission and create/
audit/insert joins, full capture and all subsequent acceptance gates remain open.

Attempt 408 qualifies [bounded HTTP/RPC trace candidates](gcp-http-rpc-trace-candidates-20261109.md).
Twelve trace and fourteen core-hook cases pass with 134 assertions. A fresh
authenticated pinned read matches one complete original RPC/HTTP transaction
against a scope fixed before apply. Reviewed local teardown leaves stable empty
state and all eight original groups independently absent. A failed predecessor
retains its capture and a separate reviewed recovery proves empty destroy and
ten group absences. No cloud mutation occurs. Original stream/producer admission,
reviewed apply and insert-incarnation joins, full capture and every subsequent
acceptance gate remain open.

Attempt 409 qualifies [original executor output capture](gcp-original-output-stream-20261109.md).
The source-owned reader binds actual writer handles, original child descriptors,
file/parent identities and bounded channel offsets before gate release. Nine
real-process cases include live appends, prefix rewriting and descriptor
redirection; 1,008 shared tests and all three native typechecks pass. A fresh
authenticated original Google read feeds both parsers through the capability;
9,592 valid records match the reviewed transaction and retained channel hashes.
Independent cleanup proves empty destroy, stable empty state and ten group
absences without signals or cloud mutations. Current main's single governed
runner-policy update was incorporated through the repository update-branch
workflow without changing feature bytes. Provider/RPC/reviewed-resource and
create/audit/incarnation joins, full capture and every subsequent acceptance
gate remain open. No installed execution or release authority is granted.

Attempt 410 qualifies [original runner admission and producer closure](gcp-runner-admission-and-closing-producer-20261109.md).
The installed bridge freezes the selected execution environment and admits exact
runner commands before adding fixed apply tracing. A documented native-thread
exit regression and a fresh authenticated standard-runner fixture qualify
bounded same-original-group closure and retained final bytes. The final shared
run passes 1,020 tests and all three native typechecks. The successful fixture
proves no-change planning, typed teardown, empty destroy, stable empty state,
two non-submitting resumes and 26 independent group absences without signals or
cloud mutations. Failed predecessors retain their capture flags and locks;
separate typed recovery proves 21 original/recovery group absences for each.
Synthetic unused Platform fields do not establish Platform or installed-tool
acceptance. Explicit reviewed template request reasons and original
provider/RPC/resource/create/audit/incarnation joins, full capture and every
subsequent acceptance gate remain open.

Attempt 411 qualifies [reviewed Terraform request reasons](gcp-reviewed-request-reasons-20261109.md).
New public sessions store an opaque versioned reason bound to their original
intent and reviewed provider configuration. Resumes retain the stored reason or
legacy absence without migration. A failing-first caller-mutation regression
fixes the original public-runtime context boundary. The final shared run passes
1,029 tests and all three native typechecks. A fresh authenticated source fixture
verifies the generated reason in its actual Google header, no-change planning,
typed teardown, empty destroy, stable empty state, two non-submitting resumes
and 26 independent group absences without cloud mutations. Source-only synthetic
scope fields do not establish installed or CE acceptance. Original
provider/RPC/resource/create/audit/incarnation joins, full capture and every
subsequent acceptance gate remain open.

Attempt 412 qualifies [original Google provider lifecycle candidates](gcp-original-provider-lifecycle-20261110.md).
The checksum-verified pinned upstream contract and strict serialized parser
preserve separate schema and execution processes. A fresh standard-runner
fixture joins one read HTTP candidate to the exact lifecycle RPC by request ID,
resource type, plan hash and both raw RPC record hashes. Focused tests pass
33 cases and the shared suite passes 1,036; all three native typechecks pass.
No-change planning, typed teardown, empty destroy, stable empty state, two
non-submitting resumes and 26 independent group absences pass without cloud
mutations. Original provider process and stderr pipe corroboration,
managed action/create/request/audit/incarnation joins, full capture and every
subsequent acceptance gate remain open. Qualification flags remain false.

Attempt 413 qualifies [original provider stderr FIFO corroboration](gcp-original-provider-stderr-pipe-20261110.md).
Six new real-process cases and fifteen existing process/reader cases pass;
the shared suite passes 1,036 tests and all three native typechecks pass.
A fresh standard-runner observer captures distinct original schema/execution
provider FIFOs and joins the exact read provider to lifecycle/HTTP evidence.
No-change planning, typed teardown, stable empty state, two non-submitting
resumes and 27 independent group absences pass without cloud mutations.
A pre-apply download failure retains its receipt and independent two-group
closure; the replacement selects the task temporary directory before admission.
Root disk pressure remains an operational repair requirement. Installed reader
and full controller integration, managed action/request/audit/incarnation joins
and every subsequent acceptance gate remain open. Authorization flags stay false.

Attempt 417 qualifies [latest provider observation windows and provisioner hooks](gcp-latest-provider-windows-20261110.md).
New defaults use authenticated Terraform 1.17.1, Google 8.10.0 and XCsh 15.15.6;
legacy sessions preserve their exact original artifacts. Forty-five focused cases
pass after failing-first version and provisioner regressions. The actual latest
standard runner retains the same original provider and FIFO across two compiled
windows, with 9,711 records, no-change planning, typed teardown, stable empty
state, two non-submitting resumes and 28 independently absent process groups.
Zero managed cloud resources or mutations occurred. The old failed long-window
capture and its independently cleaned retained locks remain unchanged. Full
installed capture, managed action/request/audit/incarnation joins, credential
expiry and all subsequent live, installed runtime and delivery gates stay open.

Attempt 418 adds [scoped insert audit reads and completed cleanup verification](gcp-insert-audit-and-cleanup-verification-20261110.md).
The default authenticated reader completed a fresh scoped audit query and two
independent probe absences. The combined source fixture remains failed after
a schema provider exited during process/FIFO capture; its failure and locks
are preserved. Typed local teardown and read-only verification leave stable
empty state, empty destroy, two non-submitting resumes and 24 independently
absent process groups. Failing-first audit, identity and recovery cases pass.
Coherent provider sampling, managed original-insert joins, full capture and all
subsequent live, runtime and delivery gates remain required.

Attempt 420 qualifies [coherent original provider acquisition and private failure causes](gcp-coherent-provider-acquisition-20261110.md).
The schema 3 installed reader publishes joint process/FIFO capabilities only after
coherent checks; prospective departures remain explicitly incomplete and issued
witness changes still refuse. The first kernel stat and SDK process start must
match. Exact future input failure causes remain private; attempt 418 remains
unknown. All 38 Python process/FIFO tests and 1,074 shared tests pass, with all
three native typechecks/builds/dependencies. The latest standard-runner source
fixture retained 9,709 records, matching original read-provider/FIFO evidence
across two windows, no-change planning, typed teardown, empty destroy, stable
empty state, two non-submitting resumes and 28 independent group absences.
No cloud resources changed. Full installed capture, original managed-action/
request/audit/incarnation joins, credential expiry and every subsequent live,
runtime and delivery gate remain open. Root disk pressure and safe older-global
Terraform upgrade remain open.

Attempt 421 adds [private insert bodies and source correlation](gcp-insert-body-source-correlation-20261110.md).
The latest-profile projection and reviewed resource/RPC/provider-window join
retain unqualified flags; audit, operation, VM and bootstrap ownership remain
required. Same-zone HA selects the original planned node without accepting
another node or a repeated matching request. Pre-existing coercible VM/operation
timestamps now refuse, and the delivered Python fixture annotation repairs CI.
Shared1,093tests5,008assertions and all three native types/builds/dependencies pass.
Fresh standard-runner read capture retains private bodies with matching hashes
and refuses consumption replay. No-change planning, typed teardown, empty destroy,
stable empty state, two non-submitting resumes and 28 independent group absences
pass without cloud mutations. Full managed insert/installed capture, observer
mappings, credential expiry and every remaining live/runtime/delivery gate stay
open. Source tests and authenticated read capture do not establish CE acceptance.

Attempt 422 adds [reader-owned operation/VM evidence and cleanup recovery](gcp-operation-vm-evidence-20261110.md).
Original file/scope/credential evidence, numeric incarnation, metadata/labels/NIC
correlation and a final VM recheck have source-test coverage. Full insert flags
remain false pending audit, Platform bootstrap ownership and original lifetime.
The first read capture remains failed after a natural parent-exit race; typed
cleanup, two read-only resumes and 23 independent group absences passed. The
corroborated-exit fix passed a fresh read capture, copied-evidence refusal,
no-change planning, teardown, empty state and 28 independent group absences.
Shared1,103tests5,047assertions and 41Python provider regressions pass. No managed
cloud resource changed. Every remaining full live/runtime/delivery gate stays
open, with original failed flags/locks and immutable historical assets intact.

Attempt 423 adds [latest xcsh provider qualification](gcp-latest-xcsh-provider-20261110.md).
New artifacts select Terraform1.17.1/Google8.10.0/xcsh15.15.7; prior current and
legacy version/lock profiles remain unchanged. Authenticated archives, standard
init/lock/validate/schema and the Ubuntu user Terraform1.17.1 command are verified.
Shared1,105tests5,056assertions, root164tests5,471assertions and all three native
types/builds/dependencies pass. The older JavaScript compiler's dependency-type
discrepancy remains recorded for investigation. Fresh default-reader source
capture and independent cleanup pass with no managed cloud changes, 28 group
absences, empty stable state and two non-submitting resumes. A historical audit
query returned no entries; no positive attribution or expiry evidence is inferred.
All full capture, live CE, runtime, review, publication and installed gates remain
open. The older global Terraform command has been upgraded through a versioned
user installation with its previous link and executable preserved. Disk pressure
still needs review against current measurements.

Attempt 424 adds [audit batch provenance and source correlation](gcp-audit-source-correlation-20261110.md).
Original query/page bytes, reader identity, principal, operation name, numeric VM
and request reason have failing-first coverage. Missing reason remains a refusal;
full insert flags remain false. Shared1,115tests5,095assertions and all three native
typechecks/builds/dependencies pass. Fresh source-read capture failed in prospective
SDK actor identity inspection; the failed identity state remains unretained.
Retained prospective PID snapshots join the initial provider startup and exit,
followed by a distinct provider for the actual read. Typed
local cleanup, empty stable state, empty destroy, two non-submitting resumes and
22 independent group absences pass, with original failed locks preserved. No cloud
resource changed. Precise failure retention, bootstrap ownership, source lifetime,
full installed capture and every remaining live/runtime/delivery gate remain open.

Attempt 425 adds [prospective identity failure evidence](gcp-prospective-identity-failure-20261110.md).
Exact failed kernel bytes/PID/state/UID/time are private and unqualified; retirement
and non-issuance remain mandatory. Identity and persistence failures both survive.
Python63/shared1,115/root164 tests and configured checks pass. A changed source-read
run passes with independent28group absences, empty stable state, typed teardown and
two non-submitting resumes. No managed cloud resource changed. Prior failed flags
and locks remain preserved. Initial schema-provider lifetime qualification, actual
expiry, bootstrap ownership, full capture and every remaining live/delivery gate
remain open; a passing short read does not close those requirements.

Attempt 426 adds [original descriptor/RPC source and window provenance](gcp-original-descriptor-rpc-20261110.md).
Original output capabilities, contiguous parser input/completion and reader-issued
window file identities have failing-first coverage. Correspondence remains
unqualified for full lifetime/insert. Shared1,119tests5,119assertions/root164tests
5,471assertions and all three native types/builds/dependencies pass. A fresh capture
failed at the strict sampling deadline before correspondence was reached. No retry
or deadline weakening. Typed local cleanup, empty stable state, two non-submitting
resumes and 22 independent group absences pass, with failed locks preserved and
zero managed cloud mutations. Sampling policy, full lifetime/bootstrap/capture and
all remaining live/runtime/delivery gates stay open.

Attempt 427 adds [completed-observation window version4](gcp-verified-window-policy-20261110.md).
The 45-second observation boundary and fixed command budget remain; late attempts
are separate and unqualified, while version3 semantics remain unchanged. Python68,
shared1,121 and root164 tests plus configured source checks pass. The new live run
failed at descriptor permission inspection; no elevation or bypass, no accepted
capture. Independent22group cleanup, empty stable state and two non-submitting
resumes pass with failed locks preserved and zero managed cloud mutations.
Provider lifetime/access, full capture/expiry/bootstrap and every remaining live
and delivery gate remain open.

Attempt 428 repairs [Python 3.12 fixture loading](gcp-provider-fixture-python312-20261110.md).
The original fixture child identified missing module registration before dataclass
execution. Fixed CI-matched Python 3.12 passes all 363 Terraform tests; Python 3.15
passes 49 focused regressions. All 12 plugin hermetic suites pass. A new CI run
then identified stale canonical tracker fingerprints after the version bump;
the supported tracker update and revalidation now pass without changing coverage.

Attempt 429 adds [denied descriptor diagnostics](gcp-descriptor-denial-evidence-20261110.md).
Three failing-first tests verify error causality, later metadata attribution,
replacement refusal and dual persistence failures. All 52 Python process/reader
tests, 71 related Python tests and all 1,325 shared/canonical tests pass.
Configured lint, three native typechecks and runtime builds also pass.
The historical state at denial remains unknown; no privilege bypass or accepted
live capture is inferred. Every remaining full capture, lifetime, expiry, live,
runtime and delivery gate stays open.

Attempt 430 retained a [pre-submission audit quota failure](gcp-startup-cause-and-nonsubmission-20261110.md).
Cloud Logging returned 429 RESOURCE_EXHAUSTED during capture startup; durable
executor completion proves no Terraform submission. The reader's empty capture
remains failed. A separate, identical-configuration empty destroy verification,
two non-submitting resumes and 14 independent process-group absences completed
cleanup, preserving original absent state and failed locks. No cloud mutation
occurred. The earlier descriptor permission cause remains unresolved.

Attempt 431 adds private startup callback and deadline cause evidence. Three
failing-first tests, all 27 executor regressions and all 1,328 shared/canonical
tests pass, along with three native typechecks and runtime builds. Immediate, late and persistence failures preserve
the original refusal and reserve. Full capture, lifetime, expiry, live/runtime
acceptance and delivery remain open.

Attempt 432 passes [prepared-context original provider read qualification](gcp-prepared-context-provider-read-20261110.md).
Initial absence/audit preflight runs before command release using the same
admitted context. Fresh source evidence joins the RPC to original executor,
provider and FIFO across two windows, retaining 9,711 records. No-change planning,
typed teardown, empty destroy, two non-submitting resumes and 28 independent
group absences passed, with empty stable state and zero managed cloud mutations.
Current source CI passed 28 checks with four skips. Earlier failures and locks
remain preserved. Full provider/insert flags remain false; managed insertion,
bootstrap ownership, actual expiry, full default capture, all native/Terraform
live behavior, installed runtime and delivery remain open.

Attempt 433 adds [Platform bootstrap source evidence](gcp-platform-bootstrap-source-20261110.md).
Original private HTTP body capture uses shared Platform storage, durable partial
prefixes, immutable file and owner provenance, explicit site/token scopes and
recorder-issued references. Metadata joins reject wrong engines, foreign nodes,
replaced UIDs, invalid JWTs and copied sources. Fresh bootstrap admission remains
strict; retained expired tokens support private diagnosis. All 19 focused tests
and three native typechecks/builds pass. Compiled native HTTP source reads retain
two scoped responses with zero mutations. Full bootstrap qualification remains
false until positive live mapping and original VM joins pass. Full capture,
expiry, native/Terraform lifecycle, installed runtime and delivery remain open.

Attempt 434 qualifies [latest Google 8.11 artifacts and original source read](gcp-google811-source-20261110.md).
Authenticated Linux/Darwin archives, standard init/lock/validate/schema, new
versioned default and historical profile preservation pass. The reader binds both
Terraform and Google executable hashes instead of selecting a Google family from
Terraform alone. The initial 8.11 request-reason refusal preceded executor startup;
its evidence remains. Schema-qualified mapping and a changed source campaign
passed with 9,744 records, original provider/RPC/FIFO joins across two windows,
typed teardown, empty destroy, two non-submitting resumes and 28 independent
group absences. No managed cloud resource changed. Full managed insert,
bootstrap/default capture, actual expiry, native/Terraform live acceptance and
delivery remain open.

Attempts 435 and 436 retain [owned Site/Token creation evidence](gcp-terraform-bootstrap-creation-20261110.md).
The latest provider creation hashes match original API resource UIDs. The original
field capture refused Platform-added labels and remains failed. A separately
reviewed cleanup successor retained positive metadata, verified both objects
absent, empty typed destroy, stable empty state, two non-submitting resumes and
25 independent executor-group absences, with zero GCP managed resources created.
Terraform plugin 2.4.71 adds a restricted original-state/API collector with exact
owned labels, Google marker and GCP wire checks, stable state across reads and
final JWT freshness. Eight failing-first regressions pass; bootstrap qualification
remains false. Fresh changed-collector composition and post-create no-change
planning, original VM/token/NIC/lifetime joins, durable single-use checkout, full
installed capture, actual expiry, all native/Terraform live/runtime and delivery
gates remain open. No failed flag, historical receipt or publication hold cleared.

Attempt 437 repairs the [compiled bootstrap producer bridge](gcp-compiled-bootstrap-bridge-20261110.md).
Actual compiled Terraform now uses the issuing Platform module for original body
and candidate verification and private JWT inspection. Copied, foreign-session
and modified references still refuse; absent historical source methods report
the prerequisite before state reads. Three failing-first compiled regressions
pass with the original failed probe preserved. This closes the demonstrated
source ABI defect, not fresh live composition, VM/token/NIC/lifetime ownership,
single-use checkout, full capture, expiry, native/Terraform live/runtime or delivery.

Attempt 438 passes [fresh live compiled Site/Token composition](gcp-live-compiled-bootstrap-composition-20261110.md).
One reviewed two-resource apply joined original real API UIDs to original runner
creation hashes through the compiled producer and consumer, verified private JWT
inspection, rejected a copied candidate and obtained no-change planning. A
separately reviewed typed teardown, two fresh independent API absences, empty
destroy, stable state, two non-submitting resumes and 34 absent executor groups
completed cleanup with no new unresolved locks and zero CE/GCP managed resources.
The original failed field and ABI captures remain unchanged. VM/token/NIC/lifetime
joins, single-use bootstrap, Google 8.11 managed insert, full default capture,
actual expiry, native/Terraform live/runtime and delivery gates remain open.

Attempt 439 adds [Google 8.11 original insert projection](gcp-google811-insert-projection-20261110.md).
Immutable upstream map/POST/query construction and source-issued original bodies
support the exact authenticated profile. Correspondence requires its provider
executable and completed version-4 window; historical 8.10 windows remain unchanged.
All 23 focused regressions pass. Original insertion and apply qualification remain
false until fresh actual managed VM/RPC/audit/token/NIC/lifetime evidence passes.
Full default capture, expiry, native/Terraform live/runtime and delivery remain open.

Attempt 440 integrates the [original-budget apply controller](gcp-original-apply-controller-20261110.md).
The installed runtime prepares its admitted worker before the 15-second child
release gate, retaining the original two-hour budget, context and single-flight
preparation. Issuer-bound startup/final callbacks match the original execution
and five-minute reserve. Late startup and copies refuse; capture still runs after
a failed initial final journal write, with all errors retained. Eight new
controller cases and 1,348 shared/canonical tests pass. Default guest capture,
actual expiry, managed insertion, native/Terraform live/runtime and delivery remain
open; no cloud campaign or execution qualification is inferred from these tests.

Attempt 441 repairs [original apply workspace and final authorization](gcp-original-apply-authorization-20261110.md).
Four failing-first regressions require the original workspace, immutable admitted
inputs and valid original final reserve before guest work. Independent journal
failures still permit authorized capture. Fresh registries confirm the latest
stable defaults remain Terraform 1.17.1, Google 8.11.0 and xcsh 15.15.7.
Default guest capture, actual expiry, managed insertion, full live/runtime
acceptance and delivery remain open. No cloud campaign was submitted.

Attempt 446 adds [guest control framing and source dispatch](gcp-guest-control-source-20261110.md).
Original nonce/sequence, bounded frames, exact parent guard responses and supported
Site CLI dispatch reject malformed, foreign and injected commands. Seven shipped
script hashes enter installed admission; 60 Python and 33 related native tests
pass. Native parent-process integration and the default capture factory remain
held, with complete guest, VM/token/NIC, expiry, live/runtime and delivery proof
still required. Offline framing tests do not replace real installed acceptance.

Attempt 448 completes [actual original-provider expiry and independent cleanup](gcp-original-provider-expiry-20261110.md).
The same original Google provider crossed the server-derived conservative expiry
bound and returned a fresh distinct token with unchanged principal and audience.
Eighty retained identity rounds and independent raw-response review passed within
the original two-hour budget. Separately reviewed typed cleanup deleted exactly
three owned local resources, with zero managed GCP resources, empty stable state,
two non-submitting resumes and 61 independent group closure checks. The earlier
expiry receipt keeps its original incomplete-cleanup flag; the later final receipt
binds it and proves cleanup. Historical failed evidence remains unchanged.
Managed insertion, bootstrap/guest completeness, current installed runtime,
full native/Terraform lifecycle and networking, review/CI/merge, publication and
verified published installation remain open. PR #1698 remains draft.

Attempt 449 repairs [original state projection and guest dispatch](gcp-original-state-and-guest-dispatch-20261110.md).
Reviewed managed/data state modes preserve foreign-resource and sensitive-field
refusal. Typed original methods, strict integer identities and direct closure
reserve boundaries pass 119 Python regressions. The 1,353 shared/canonical tests,
three native runtime builds/typechecks and configured source checks pass.
The failed CI run remains retained; passing required CI for the repaired source
remains a delivery gate. Full native parent/default capture, managed guest and
all live/runtime, review, publication and installation gates remain open.

Attempt 452 adds [pinned guest entrypoint and original control transport](gcp-pinned-guest-entrypoint-20261111.md).
The real standalone worker verifies complete source/input/descriptor identities,
compiles captured bytes without cache substitution, and refuses false/numeric
approval or denied input guards before SSH opens. Parent/FIFO control preserves
original budgets, precise identities and partial failures; only verified original
closure remains after failed capture. Original-process installed binding/default
capture, positive managed guest/live/runtime and every remaining full lifecycle,
networking, review, publication and installation gate remain open.

The [installed original guest worker adapter](gcp-installed-guest-worker-adapter-20261111.md)
adds source-process admission and separate closure evidence. Default capture,
positive GCP guest evidence and all remaining live and delivery gates stay open.

The [current-provider Site SSH mapping](gcp-current-site-access-mapping-20261111.md)
qualifies xcsh 15.15.7 configuration compatibility while preserving historical
access fingerprints. Positive SSH, default capture and live acceptance remain open.

The [final-capture clock fixture repair](gcp-final-capture-clock-fixtures-20261111.md)
addresses CI on fresh runners without changing installed clocks or fixed budgets.
Renewed exact-head CI and every remaining live and delivery gate are required.

The [original observer image producer](gcp-original-observer-image-20261111.md)
verifies the pinned image with retained authenticated source evidence. Observer
execution, default capture and every remaining installed/live/release gate stay open.

The [versioned Terraform installation](gcp-versioned-terraform-installation-20261111.md)
retains current and historical executable identities with supported user setup.
A fresh local-only campaign independently verified Terraform 1.17.2 refresh across
conservative token expiry through the same original Google provider. Installed
runtime and full managed live/release gates remain open.

The [observer graph source qualification](gcp-observer-graph-source-20261111.md)
adds the explicit 18 CE plus three observer candidate inventory in GCloud 1.7.48.
Actual Terraform/provider validation passes without submission. The default
installed capture, same owning runner projection, observer ownership and teardown
mapping must be integrated before public dispatch selects this graph. Legacy
stored deployment graphs and cleanup paths retain their original meanings.

The separate Terraform 1.17.2 expiry campaign retained complete before/after
captures, unchanged principal/audience, the same original provider PID/start/boot
and executable bytes, original fixed apply budget and verified runtime lifetime.
Its three local resources were independently reviewed and removed; empty destroy,
stable state and two non-submitting resumes passed. Cleanup used a separate fixed
budget after recovery; the original apply budget was preserved. This establishes
provider refresh and local cleanup, not managed insertion or authenticated guest
capture. Current-head CI and every remaining live/runtime/delivery gate remain open.

The [owning runner plan source](gcp-owning-runner-plan-source-20261112.md)
resolves capture access to the reviewed original plan while the same runner owns
apply. Private issuer registries reject copied or retired sources and projections;
original file watches, scope and deadline checks remain independent. Legacy
execution stays on its original path. A caller-receipt mutation race was reproduced
and fixed without rewriting stored receipts. Observer intent/ownership/teardown,
default installed capture and all live/runtime/release gates remain open.

The [versioned observer ownership and cleanup](gcp-observer-ownership-cleanup-20261112.md)
connects intent version2 to configuration version3 and all21original identities.
Independent observer account/NIC/source-image reads supplement state identities.
Typed full and disk-only cleanup regressions preserve empty destroy, stable state
and repeats without submission; legacy18-resource intent/configuration/receipt
semantics stay intact. CE operational/provider gates are unchanged. Default
installed capture, positive guest/live behavior and full delivery remain open.

The [original campaign SSH key preparation](gcp-campaign-access-20261112.md)
adds installed public-key preparation before version3 observer planning and
private original-file/intent custody. The public tool dispatcher now supports
full 21-resource and disk-only version3 cleanup independently of guest keys.
All 1,465 shared/canonical tests and three native builds/typechecks pass. These
source checks do not qualify normal installed behavior or managed guest capture.
Current HA provider, default capture and every remaining live/delivery gate
remain open. Previous-head 16929567 CI independently passed 28 checks with four skips;
this changed source requires its own exact-head checks.

The [campaign key CI repair and required OpenSSH host check](gcp-campaign-openssh-ci-20261112.md)
retains the failed broader job at a863c4c2 and separates portable no-spawn key
custody tests from actual OpenSSH format qualification. Both real keys pass
on Ubuntu; unavailable OpenSSH remains an unmet host gate. All-plugin hermetic
validation passes 3,032 tests with zero skips, and shared validation passes
1,465 tests. Current repair CI and all managed, installed and release gates
remain required. Production capture/HA holds and original receipts stay intact.

## Installed artifact and reader source continuation on November 12

The [xcsh reader entry point receipt](gcp-xcsh-reader-entrypoint-20261112.md)
records the exact 15.16.2 artifact mapping, repaired Google/Terraform 1.17.2
reader mapping, 39 new reader contract tests and ten shipped source hashes.
The current shared family and runtime regressions passed all 1,308 tests. Actual
CLI lifecycle, installed bridge/capture composition and live GCP gates remain
unqualified. The activation source is unchanged; no campaign was submitted.

## Original xcsh typed bridge qualification on November 13

The [original xcsh reader bridge receipt](gcp-original-xcsh-reader-bridge-20261113.md)
records actual source-issued runner and shared executor qualification against
the published xcsh 15.16.2 provider. Exact creation attribution, reader and
parent group closure, no-change planning, reviewed delete-only cleanup, empty
destroy and independent mock absence passed. This is synthetic loopback evidence;
it does not qualify GCP or ordinary installed execution.

Attempts 524–531 add failing-first protections for concurrent reader openings,
synchronous startup failure ownership, durable failure evidence, pre-witness
candidate exits and the empty interval before the first claim. Existing foreign
claim, replacement, ownership, expiry and failure refusals remain effective.
Continuous identity checks are available only after full hash admission and
retain all file and watcher identities. Production adoption remains unqualified;
the successful fixture keeps full hashes at admission, release and final capture.

The final current-source family suite passes 1,323 tests with 6,404 assertions.
The focused Python suites pass 101 tests. Three runtime bundles, the original
Terraform TypeScript 5.9.3 configuration, Biome, Ruff, Markdown and prose lint
pass. The eight authored privacy inputs total 125,743 bytes; Gitleaks and the
PII enforcement scanner report no findings.

The installed default capture factory, original Site/token/JWT/VM/NIC/insert/audit
joins, same-original-provider expiry refresh, fresh native/Terraform lifecycle
and networking/traffic acceptance, ordinary Ubuntu `bun dev`, required review
and CI, PR #1698 integration/merge, publication and user installation remain open.
No GCP campaign was submitted during this continuation. Historical failed flags,
unresolved locks, frozen collectors and immutable release assets remain preserved.

## Versioned original bootstrap joins on November 13

The [original bootstrap body join receipt](gcp-original-bootstrap-body-joins-20261113.md)
records the published 15.16.2 source/schema mapping, an explicit schema 2 collector
and a separate schema 3 pre-apply collector. Legacy schema 1 APIs and receipts
remain unchanged. The pre-apply path joins Site/Token from one original creation
result and delegates private JWT inspection to the original Platform issuer.
It requires exact scope, owner, origin, credentials, fresh complete bodies,
creation hashes, owned labels and supported wire forms. It reads no competing
Terraform state while apply is busy. It grants no bootstrap execution authority.

Final source and compiled-boundary tests pass 1,333 cases with 6,469 assertions.
The 33 focused tests, original TypeScript 5.9.3 configuration, three runtime
bundles, Biome, Markdown/prose and authored Gitleaks/PII checks pass. Executor
and transport fixtures are explicitly simulated; this qualifies source behavior
and the compiled ABI, not ordinary installed execution or live GCP behavior.

The original VM/NIC/insert/audit joins and durable single-use checkout still
gate the default capture factory. Production identity/digest boundaries,
same-provider refresh across expiry, guest capture, all original native/Terraform
networking/lifecycle/content traffic/recovery/cleanup/restoration campaigns,
ordinary Ubuntu `bun dev`, required review/CI, merge, publication and user
installation remain required. No cloud campaign or GitHub mutation occurred.

## Durable original bootstrap checkout on November 13

The [durable pre-apply checkout receipt](gcp-durable-preapply-checkout-20261113.md)
records a shared storage repair and original-evidence single-use checkout.
Checkpoint bytes, rename and directory placement are flushed before success.
Uncertain final persistence retains the consumed/claimed state and reports
failure. Original source/owner/plan/creation identity hashes bind the private
journal. Concurrent checkout permits one success, resumed storage cannot replay,
and failed post-consumption journaling returns no user-data. Existing records
and engine ownership are preserved.

Final source and compiled-family verification passes 1,337 tests with 6,498
assertions. Original Terraform and Platform typechecks, three bundles, Biome,
Markdown/prose, Gitleaks and PII checks pass. Simulated bootstrap tests and real
filesystem flush tests qualify their stated source boundaries. They do not
qualify live VM ownership, guest behavior or normal installed execution.

Original VM/NIC/insert/audit admission, source lifetime and expiry refresh,
builtin installed capture/guest factory, all original native/Terraform lifecycle,
networking/content traffic/recovery/cleanup/restoration, ordinary Ubuntu `bun dev`,
required review/CI, merge, publication and user installation remain open.

## Original bootstrap, VM and audit composition on November 13

The [bootstrap/VM/audit receipt](gcp-bootstrap-vm-audit-join-20261113.md) records
the original source context and parent linkage, creation plan and owned scope,
token-only certified user-data and Site-bound JWT join. Existing independent
VM and audit producers retain absence, numeric identity, metadata/NIC, operation,
principal and reason checks. Different plan, JWT, extra cloud-init commands and
copied evidence/context refuse. Private material is not serialized in summaries.

Final source and compiled-family tests pass 1,337 cases with 6,520 assertions.
Forty focused cases, original Terraform typecheck, three bundles, Biome,
Markdown/prose and authored Gitleaks/PII checks pass. Combined fixtures remain
explicitly simulated and do not qualify installed or live behavior.

Complete original provider temporal/expiry evidence, builtin installed capture
and guest composition, ordinary Ubuntu `bun dev`, all native/Terraform live
networking/lifecycle/traffic/cleanup/restoration, required review/CI, merge,
publication and user installation remain required. Original candidate insertion
and bootstrap qualification flags remain false; no cloud campaign was submitted.

## Original provider chronology on November 13

The [lifecycle chronology receipt](gcp-provider-lifecycle-chronology-20261113.md)
records a failing-first repair: reversed provider/RPC timestamps permanently
refuse. Original descriptor-issued schema 2 sources retain the start/exit and
receive/serve interval, bound to original executor completion and stderr bytes.
Equal-resolution records remain valid; serialized logs and copies grant no
process authority. Matching intervals to independent clock/process windows and
current-runtime real refresh across expiry remain required.

The source family passes 1,338 tests with 6,531 assertions. Corrected original
Terraform typecheck, three bundles, Biome, Markdown/prose and authored privacy
checks pass. Historical expiry proof remains attributed to its original source
and cleanup receipts. Builtin capture, ordinary Ubuntu `bun dev`, full original
native/Terraform live/lifecycle/traffic/cleanup/restoration and delivery gates
remain open. No new cloud campaign was submitted.

## Original provider window time correlation on November 13

The [window time receipt](gcp-provider-window-time-correlation-20261113.md)
records original reader-issued endpoint clock samples and conservative RPC
interval correspondence. Copies, file replacement, clock jumps and RPC times
outside independent observations refuse. Continuous provider lifetime and unseen
clock behavior remain unqualified. Existing receipt and engine ownership remain
unchanged.

The family passes 1,341 tests with 6,548 assertions; the Terraform typecheck and
three runtime builds pass. These source fixtures remain separate from the
running current-provider local expiry probe, which has zero cloud-managed
resources. That probe still requires final capture, closure and cleanup.
Builtin capture, ordinary installed Ubuntu `bun dev`, all original native and
Terraform live acceptance and delivery gates remain open.

## Current provider expiry and ordinary installed smoke on November 13

The [expiry and installed smoke receipt](gcp-current-expiry-installed-smoke-20261113.md)
records fresh same-provider token refresh, independent local-only cleanup and
ordinary Ubuntu `bun dev` with supported marketplace installation. Platform
dependency installation, registered project-tool execution, CE skill selection,
native-default guidance and explicit-Terraform unavailable-capability handling
passed their stated scope. Private complete session records and source/installed
byte hashes remain retained.

Doctor still inspects the legacy npm root and omits marketplace installations;
xcsh #5175 tracks its repair. Authentication-failure and complete installation
lifecycle checks remain open. Current provider packaging, builtin capture and
all original live GCP acceptance and delivery gates remain required.

## Current provider packaging and dependency prerequisites on November 13

The [current provider receipt](gcp-current-provider-packaging-20261113.md) records
the Terraform 1.17.2/Google 8.11/XC 15.16.2 artifact tuple, exact authenticated lock,
versioned published Site access mapping and preserved historical public/observer
profiles. Unknown tuples and modified identities still refuse. The 21-resource
observer graph and token-only bootstrap remain unchanged; execution holds remain.

Normal frozen dependency repair preserved manifests and locks. The scoped SDK
dependency guard passes 16 regressions. Both type checks and three bundles pass;
shared suites pass 1,339 cases and compiled/lifecycle/catalog checks 105 cases.
These are source checks, not fresh installed or live qualification.

SDK #5176 merged its doctor repair, with one cancelled macOS check rerun against
the original commit. Complete SDK CI/publication/consumer acceptance remains
unproven while pending. Builtin original capture, all original native/Terraform
network/lifecycle/traffic/recovery/cleanup/restoration, remaining installation
checks and required #1559 review/CI/merge/publication/user installation remain open.

## Original bootstrap grant source gate on November 15

The [grant publication receipt](gcp-original-bootstrap-grant-20261115.md) records
source-issued original scope/token joins, durable claims before one-use checkout,
exact provider signature mapping and bounded atomic Linux publication. Failed or
uncertain publication cannot authorize replay. Official endpoints confirm the
current Terraform, Google, XC, Bun and xcsh dependency versions.

This is source and offline fixture evidence. Builtin original capture/controller
composition, live provider grant consumption, all original GCP networking and
lifecycle acceptance, independent closure/cleanup, remaining installed checks
and review/CI/merge/publication remain open. No new cloud campaign was submitted.

## Installed original-scope and observation mapping on November 15

The [observation mapping receipt](gcp-installed-bootstrap-observation-20261115.md)
records the stale installed version predicate repair and Platform-owned GET
observation source. The actual compiled Terraform consumer accepts original
Platform-issued bodies and refuses access after observation retirement.

These are source and offline ABI checks. Builtin capture/controller composition,
actual provider grant consumption, all original live GCP acceptance and cleanup,
remaining installed checks and review/CI/merge/publication remain required.

## Original controller bootstrap stage on November 15

The [bootstrap stage receipt](gcp-original-bootstrap-stage-20261115.md) records
original callback/scoped reader/Platform observation/grant composition, asynchronous
publication, permanent failure retirement and retained final capture. Offline
three-node tests delay two tokens until the first grant without delaying startup.

The enclosing built-in factory still requires inventory, original insertion and
guest stages. Provider consumption, all original live GCP acceptance, independent
cleanup/restoration, remaining installed and delivery gates remain open.

## Authenticated inventory and callback lifetime repair on November 15

The [inventory receipt](gcp-authenticated-inventory-20261115.md) records scoped
disk/network/subnetwork/firewall reads, uint64 identities, retained partial
responses and original evidence references. CI exposed a startup callback used
for ongoing collection; the new operation-lifetime check preserves the original
startup, operation and final-reserve boundaries.

These are source and offline checks. Full built-in factory composition, original
insertion/guest capture, all original live acceptance and cleanup/restoration,
remaining installed and delivery gates remain open.

## Original inventory scope on November 15

The [scope receipt](gcp-original-inventory-scope-20261115.md) records exact owning
plan and persisted intent coverage for single-node and HA observer graphs. Scope
references, immutable input identities and cached store ownership remain bound.
Read-only final inspection does not renew an expired operation.

These are source and offline checks. Initial absences, full built-in capture,
original insertion/guest capture, all original live acceptance and delivery
gates remain open.

## Capture retirement and presence evidence on November 15

The [retirement receipt](gcp-capture-retirement-20261115.md) records source-owned
abort-and-settle closure, exact retained partial bytes and issuer-owned Platform
presence packets, including HTTP 404 evidence. Copied references and retired
issuers refuse. Presence provides no creation or bootstrap authority.

Current upstream versions are already selected. These are source and compiled
checks; full inventory and built-in capture, original live acceptance, remaining
installed checks and delivery gates remain open.

## Current development compiler on November 15

The [compiler receipt](gcp-current-development-compiler-20261115.md) records
TypeScript 7.0.2 for all three GCP plugin typechecks, tar-stream types 3.1.5,
exact package aliases and an independently preserved qmd peer requirement.
All strict typechecks, source regressions, compiled checks and inventory validation
pass after the fresh worktree dependency repair.

These are development-tool checks. Full built-in capture, original live GCP
acceptance, remaining installed checks and review/CI/merge/publication remain open.

## Original initial inventory stage on November 15

The [initial inventory receipt](gcp-initial-inventory-stage-20261115.md) records
complete original plan target coverage through actual Compute and Platform
evidence issuers, retained partial captures, single-use context state and
receipt/input freshness checks. The graph counts remain 8 for single-node and
21 for HA with observer. Source tests and the compiled export pass.

Fresh live initial absences, full built-in capture and all original live and
delivery gates remain required. The stage grants no execution authority.

## Original provider reader closure on November 15

The [reader closure receipt](gcp-provider-reader-closure-20261115.md) records
source-owned retirement, pending read settlement, immutable original child
receipts and separate verification of reader and apply-parent closure. Source
and compiled checks pass. A real zero-resource component probe confirms original
reader-child closure while the parent remains alive, followed by independent
group absence and empty local final plan/destroy/state.

The probe does not qualify cloud authentication, guest capture or normal
installed execution. Full built-in capture and all original live and delivery
gates remain required.

## Original apply stdout on November 15

The [stdout receipt](gcp-original-apply-stdout-20261115.md) records executor-owned
UI hook records, exact descriptor completion, strict event dates and verification
of the existing runner-to-tracing-compiler handoff. Source and compiled checks
pass. Two local native probes completed cleanup with zero cloud resources; the
final probe exercised the correct compiler path and independently confirmed
original process absence, hook ordering and empty state/destroy.

Full built-in insertion/provider/serial/guest capture, all original live GCP
acceptance and remaining installed/delivery gates remain required.

## Original insertion witnesses on November 15

The [insertion witness receipt](gcp-original-insert-witnesses-20261115.md) records
executor-owned HTTP evidence joined with the original owning plan, UI hooks,
provider lifecycle and independently observed RPC time window. Copied,
inconsistent, expired or changed source capabilities refuse. Source and compiled
checks pass; current dependency catalogs, a fresh authenticated observer-image
read and a real apply-time provider read are verified. Independent cleanup
confirmed 26 absent command groups, empty state/destroy and zero locks or cloud
resources.

Insertion and execution qualification flags remain false. Original VM/NIC/token/
audit joins, full built-in capture, all original live acceptance and remaining
installed/delivery gates remain required.

The additional workspace-binding regression is fixed. Its fresh provider probe
failed original group-closure capture after Terraform exited successfully.
Independent cleanup passed, but that capture remains rejected and the hidden
underlying error remains unresolved. Source failure diagnosis is the next gate.

## Original closure failure cause retention on November 15

The [private cause receipt](gcp-original-closure-cause-20261115.md) records a
failing-first repair of discarded process-group closure exceptions. Version 2
private failure records preserve the original type, code and bounded cause.
Source tests, compiled checks and typecheck pass. Published dependency metadata
confirms the additional development packages remain current.

The previous live failure's cause remains unknown. Fresh changed-source
provider read and original output capture passed, followed by independent empty
cleanup and 26 absent command groups. Full built-in capture, all original live
acceptance and remaining
installed/delivery gates remain required.

## Original early insertion response on November 15

The [early response receipt](gcp-original-early-response-20261115.md) records
original consumed-prefix verification and response availability before RPC
completion. The early numeric identity consumer joins the owning plan, current
profile and actual executor directory while preserving final ownership and
authorization gates. Source tests and compiled boundaries pass.

A fresh real provider read verified prefix capture with the original Terraform
parent alive, followed by full final output, no-change planning and independent
local-only cleanup. Twenty-six groups were absent, state/destroy were empty and
two resumes submitted no commands. GCP insertion and guest behavior remain
unqualified; full built-in capture and every original live, installed and
delivery requirement remain open.

## Original apply-bound inventory on November 16

The [apply-bound inventory receipt](gcp-apply-bound-inventory-20261116.md) records
fresh submission binding, original per-resource absences, immutable baseline
reads during the original operation and separate final reserve, and refusal of
late receipt or Platform mutations. Source and compiled checks pass.

These are component checks with explicit offline observations. Early numeric VM
and serial binding, observer insertion mapping, built-in capture, all original
live acceptance and remaining installation and delivery gates remain open.

## Original private early insertion bodies on November 16

The [private body receipt](gcp-private-early-insert-bodies-20261116.md) records
original request/response bytes for later independent VM correlation, immutable
body views, copied-reference refusal and permanent retirement after mutation.
Failed witness fixtures preserve their executor roots and private receipts.
Source, typecheck and compiled checks pass.

Exact numeric VM/serial binding, sealed-baseline VM integration, observer
insertion mapping, built-in capture and every original live, installed and
delivery gate remain open.

## Original early VM and serial binding on November 16

The [VM and serial receipt](gcp-early-vm-serial-binding-20261116.md) records exact
original callback/context/baseline/operation/numeric-VM correlation and guarded
serial reads before RPC completion. Immutable initial absence remains separate
from current observation freshness. Source and compiled component checks pass.

Observer mapping, full/final capture composition and every original live,
installed and delivery acceptance gate remain open.

### Sealed full VM correlation, 2026-11-16

Terraform 2.4.118 uses the original apply-bound baseline for full VM and audit
correlation. Installed readers refuse raw-absence shortcuts; current operation
and VM evidence remains fresh. Source/type/build regressions passed; see the
[bounded source receipt](gcp-sealed-full-vm-binding-20261116.md). Final-capture
handoff, observer mapping, built-in factory and all live/delivery gates remain
open. No fresh cloud submission or live acceptance is inferred.

### Original final output guard, 2026-11-16

Terraform 2.4.119 uses full original input checks during the actual final
callback, preserving original executable/output ownership and the fixed reserve
after operation expiry. Clock tests retain failed apply results and unresolved
claims. See the [source receipt](gcp-final-output-guard-20261116.md). Final VM
handoff, late group closure, observer/factory composition and all live/delivery
gates remain open.

### Later original group closure, 2026-11-16

Terraform 2.4.120 binds a later closure acknowledgement to the actual final
callback and original output completion, preserving the initial snapshot and
fixed reserve. Durable writes, concurrency, source copies and input mutation
are covered by [source checks](gcp-original-group-closure-20261116.md). Final VM
handoff, observer/factory and every live/delivery gate remain open.

### Original final VM and serial handoff, 2026-11-16

Terraform 2.4.121 preserves original identity/source files and the actual final
reader's reserve across VM/serial handoff. Before packets retire and failed or
expired evidence cannot renew. Reviewed machine/forwarding fields are enforced.
See the [source receipt](gcp-final-vm-serial-handoff-20261116.md). Real provider
refresh, guest/observer/factory and all live/delivery gates remain open.

### Original observer insertion mapping, 2026-11-16

Terraform 2.4.122 joins separate observer insertion, factory-issued image,
numeric VM/disk identity and serial ownership to the original plan and sealed
21-resource baseline. GCloud 1.7.55 repairs the internal observer compiler
fingerprint without rewriting original reasons or receipts. See the
[source receipt](gcp-observer-insertion-mapping-20261116.md). Fixture checks
do not establish live acceptance. Built-in factory, real provider refresh,
guest capture and every original live/runtime/delivery gate remain open.

### Reviewed observer SSH user, 2026-11-16

Terraform 2.4.123 repairs the guest proxy's observer account to match the
reviewed `ubuntu` metadata key. Actual session construction failed first;
78 guest Python and 51 capture-runtime regressions passed after the fix.
See the [source receipt](gcp-observer-ssh-user-20261116.md).
Source fixtures do not qualify real SSH, host trust, guest behavior or any
original live/runtime/delivery gate. Built-in factory composition remains open.

### Installed host-key consistency mapping, 2026-11-16

Terraform 2.4.124 ships the supported wire-key, generation/randomart and
final-section parser with exact source pins. Canonical uint64 and finite-clock
failures are repaired; 50 parser checks and 218 subtests pass. See the
[source receipt](gcp-installed-host-trust-mapping-20261116.md). Supplied receipts
establish no original VM provenance. The genuine original-serial/key-scan
consumer, built-in factory and every original live/runtime/delivery gate remain
open; frozen source and historical evidence are preserved.

### Host-trust Python CI repair, 2026-11-16

Source `73fd0322` failed Super-Linter Pylint and test Mypy checks. Terraform
2.4.125 refactors validation and manages/types fixture resources. The same
50 parser tests and 218 subtests pass with all four source/test files checked
by Pylint, Ruff and Mypy. See the
[repair receipt](gcp-host-trust-ci-repair-20261116.md). Fresh CI is required;
original-serial consumers, built-in capture and all original acceptance gates
remain open. Attempt 626's failing-first tests are retained separately.

### Original VM serial source binding, 2026-11-16

Terraform 2.4.126 binds privately read serial bytes to their own original early
or final CE/observer VM capture. Copies, unrelated records, ownership changes
and stale clocks refuse without renewal. Six source cases and 21 compiled
checks pass; see the [source receipt](gcp-original-serial-source-20261116.md).
Wire-key collection, host-trust consumer and built-in factory qualification,
plus every original live/runtime/delivery gate, remain open.

### CE RSA wire and serial source, 2026-11-17

The [source receipt](gcp-ce-wire-serial-source-20261117.md) records original
CE SLI, observer ABI, native wire capture and independent serial bindings,
plus repaired capture-start freshness, procfs ESRCH handling and SSH setup
classification. All 813 Terraform and 1,015 shared cases pass after repair;
the original failed run remains preserved. No live GCP or installed runtime gate
is established. Guest capture, proof renewal, default factory and every
remaining issue1559 acceptance gate remain open.

### CI fixture clock isolation, 2026-11-19

Terraform 2.4.131 scopes synthetic expiry to its original observation, preserving
the independent executor's final-capture clock. Platform 6.3.28 declares bounded
framework budgets for repeated placement collections and guards fixture identity
lookups. KVM passes with complete isolated Python prerequisites and unchanged
source. See the [source receipt](gcp-ci-clock-isolation-20261119.md). Focused
regressions, complete normal suites and full CLI isolation pass with unchanged
source/dependencies and zero recording CLI calls. Current-head CI remains pending.
Every original live, installed runtime, review and delivery gate remains open.

### CI dependency fixture support, 2026-11-19

The current-head Shell Unit Tests failure reproduced a missing supporting guard
in the dependency-repair fixture. The fixture now copies the real driver guards
and supporting hermetic driver. All 16 dependency checks and all 18 CI shell
scripts pass; see the [source receipt](gcp-ci-driver-fixture-support-20261119.md).
A separate managed-test absence finding remains queued for docs-control repair.
Current-head CI, original GCP live/runtime and publication acceptance remain open.

### Current artifact and Site schema mapping, 2026-11-20

The [current mapping receipt](gcp-current-artifact-site-schema-20261120.md) records
the exact Terraform 1.17.2 / Google 8.12.0 / XC 15.17.6 artifacts, both configuration
graphs and current Site admin/SLI schema. Failing-first tests, full shared suites,
types and compiled source checks pass. Historical locks and public admission
holds remain preserved. This establishes artifact/schema preparation only.
Original GCP guest/capture, V2/default factory, complete live behavior, independent
cleanup, current CI/review and publication/installation gates remain open.

### Current observer graph mapping, 2026-11-20

The [observer mapping receipt](gcp-current-observer-graph-20261120.md) records
failing-first fixes for the exact current provider tuple and request correlation.
The full 21-resource graph passes real provider schema validation and compiled
checks. Public selection/admission and every positive guest, live lifecycle,
networking, recovery, cleanup and publication gate remain open.

### Current capture profile mapping, 2026-11-20

The [capture mapping receipt](gcp-current-capture-profiles-20261120.md) records
current executable selection, accurate provider attribution and versioned
bootstrap evidence. Full family suites, types, native component, compiled and
packaging checks pass. Public selection and live admission retain their hold;
every original positive guest, lifecycle/network, traffic/recovery/restoration,
independent cleanup and final publication/installation gate remains open.

### Original preparation recovery, 2026-11-20

The [preparation recovery receipt](gcp-preparation-recovery-20261120.md) records
canonical default ADC discovery and narrowly bounded recovery of an absent
runner directory. Historical execution and authorization evidence cannot be
recreated. Explicit credential paths retain canonical ownership checks.

Fresh production-path planning retains exactly 21 creates and the default
capture hold. Separate saved-plan parsing and independent authenticated GETs
verify the original resource scope, observer restrictions and 21 initial
absences. No apply was submitted. The preceding-head presentation tracker CI
failure and all preparation/funding failures remain retained. Current source,
installed runtime, original guest capture, full live acceptance, parent review
and CI, merge and qualified publication/installation remain separate gates.

## Installed original guest round source continuation

The [installed round source receipt](gcp-installed-round-source-20261121.md)
records source-issued collection, retained private captures, freshness repairs
and original-descriptor guards. Native fixture capture and independent closure
pass within the original final reserve. Source, runtime installation, actual
GCP guest/bootstrap behavior, full lifecycle and networking campaigns, cleanup,
CI, review and publication remain separate gates. This source qualification
does not complete issue 1559 or release its publication holds.

## Final bootstrap source continuation

The [final bootstrap source receipt](gcp-final-bootstrap-source-20261121.md)
records actual after-callback GET joins, original identity binding, mandatory
fresh VM handoff and permanent refusal after token restoration. Offline fixtures
verify capture after operation expiry within the unchanged final reserve.
Complete factory composition, expected-expiry versus integrity-failure behavior,
realistic full-inventory throughput, supported installed/runtime acceptance and
every original live, cleanup, CI/review and delivery gate remain open.

## Bootstrap VM handoff after before-read expiry

The [bootstrap expiry source receipt](gcp-bootstrap-before-expiry-source-20261121.md)
records source-issued expiry classification and fresh final handoff while the
expired before reference remains refused. Prior expiry remains in the final
view; ownership and input failures remain permanent. This qualifies one source
boundary only. Complete factory composition and other reader/VM/access/guest
expiry paths, full inventory throughput, real runtime/live behavior, cleanup,
CI/review and publication/installation remain open.

## Continuous provider observation source

The [provider bridge source receipt](gcp-provider-window-bridge-source-20261121.md)
records conservative continuous RPC coverage across overlapping original
observations of the same provider incarnation and FIFO. Gaps, clock jumps,
copied/replaced evidence and restoration remain refused. Native source tests
and independent archive hashes pass. Factory integration, complete guest
coverage and every original installed/live/cleanup/CI/review/delivery gate
remain open.

## Original VM operation queue source

The [VM queue source receipt](gcp-vm-queue-source-20261121.md) records source-verified
final admission, serial operation ordering, bounded final draining and preserved
identity refusal. All 21 focused cases, current types and source lint pass;
independent archive review verifies the retained original events. The complete
factory remains inactive and lacks positive before/final, guest-round and full
witness qualification. Every original installed/live/cleanup/CI/review/delivery
gate remains open.

## Current CE insertion source witnesses

The [CE insertion witness receipt](gcp-ce-insert-witness-source-20261121.md)
records versioned multiple-window source consumption and target-specific
UI/HTTP/RPC dispatch. All 43 dependent cases, current types and source lint
pass; private source archives are independently hash reviewed. The factory
consumer remains inactive. Before guest rounds, observer/audit correlation,
full factory execution/throughput and every original installed/live/cleanup/
CI/review/delivery gate remain open.

## Original before guest-round source dispatch

The [before guest-round receipt](gcp-before-guest-dispatch-source-20261121.md)
records source-bound worker selection, concurrent scheduling, completion-based
round spacing and independent native closure/retention. Eight native/source
cases, current types and private archive review pass. The complete factory
remains inactive. Final observer image mapping, observer/audit joins, complete
factory execution and full inventory throughput remain open alongside every
original installed/live/cleanup/CI/review/delivery gate.

## Final observer image source mapping

The [final observer image receipt](gcp-final-observer-image-source-20261121.md)
records actual callback-bound image readers and original VM/disk recapture after
operation expiry. Before expiry remains refused and integrity restoration cannot
clear failure. All 52 affected source cases and current types pass; private
archives are independently hash reviewed. Complete factory execution, observer/
audit joins, shared-source concurrency, full inventory throughput and every
original installed/live/cleanup/CI/review/delivery gate remain open.

## Original final insertion audit dispatch

The [final insertion audit receipt](gcp-final-insert-audit-source-20261121.md)
records actual final callback/reader admission, sealed ownership and separate
CE/observer audit roles. All 54 dependent cases, current types and source lint
pass; private source archives are independently hash reviewed. Observer UI/RPC
joins, positive complete factory execution, full inventory throughput and every
original installed/live/cleanup/CI/review/delivery gate remain open.

## Original observer insertion source witnesses

The [observer witness receipt](gcp-observer-insert-witness-source-20261121.md)
records actual plan, complete UI stream, HTTP/lifecycle and conservative provider
window correlation for the distinct observer role. All 35 dependent cases and
current source types/lint pass; original descriptor/window archives are retained
and independently hash reviewed. Complete factory execution, before-worker
handoff, full inventory throughput and every original installed/runtime/live/
cleanup/CI/review/delivery gate remain open.

## Original guest lifetime failure retention

The [guest lifetime receipt](gcp-guest-lifetime-retention-source-20261121.md)
records genuine native callback retirement, source-bound classification and
sticky temporal/permanent failure bookkeeping used by the installed binder.
All 46 affected cases, current types/lint and independent retained-archive
hash checks pass. Positive full factory/binder handoff and full-inventory
throughput remain unqualified. Every original installed/runtime/live/cleanup/
CI/review/merge/publication/installation gate remains open.

## Original input identity and native inventory throughput

The [input identity receipt](gcp-guest-input-identity-source-20261121.md) records
source-admitted continuous identity checks, preserved full verification
boundaries and genuine native capture of 90 inspections and 90 full logs.
All 99 Python cases, current types/configured lint, 13 affected source cases and
the native inventory case pass; private archives are independently hash reviewed.
Offline inventory completes within the original five-minute reserve. Positive
full factory/binder execution and real GCP throughput remain unqualified.
Every original installed/runtime/live/cleanup/CI/review/delivery gate stays open.

## Delete-only capture source continuation, 2026-11-22

The [delete capture receipt](gcp-delete-capture-source-20261122.md) records the
genuine destroy-dispatch, closed-output and retired-plan failures and their
source repairs. Original native capture, wrong-source refusals and durable
closure checks pass. This remains an inactive, unpublished source draft;
positive full factory execution and every original installed/live/cleanup/
CI/review/delivery gate remain open. Updated private checkpoints preserve the
full goal, current drafts, saved create plan, keys and all failed evidence.

## Prepared scope closure after actual runner retirement

The [prepared closure receipt](gcp-prepared-scope-closure-source-20261122.md)
records the genuine eight-stage cold closure failure and durable input/revocation
repair. Current source/native tests pass and raw private archives are independently
hash verified. Complete live before/final factory execution and every original
installed/live/cleanup/CI/review/delivery gate remain open. A fresh 21-resource
original source plan and its independent initial absences are retained; no apply
has been submitted.

## Independent capture cleanup ownership inspection

The [cleanup inspection receipt](gcp-capture-cleanup-inspection-source-20261122.md)
records the immutable state-snapshot and malformed receipt failures, their
repairs, and the shared read-only inspection path through retained failed locks.
All 137 affected cases, current strict Terraform/GCloud types and the normal
three-plugin build pass. Concrete signal-free inspection, original reader-group
closure and real GCP/XC ownership admission remain the next gate. Every original
installed/runtime/live/cleanup/CI/review/delivery gate remains open.

## GCP capture cleanup admission and original empty verification

The [domain admission receipt](gcp-capture-cleanup-admission-source-20261122.md)
records original GCP scope/state joins, independent ownership checks, retirement
and permanent replacement refusal. Shared original-empty verification retains
its create checkpoint and binary while refusing every apply and permitting two
non-submitting empty resumes without serial invention. All 153 affected cases,
strict types and normal generated-runtime build pass; 29 native local captures
are independently reviewed. Durable interruption recovery and actual GCP/XC
ownership/guest-reader joins remain open, alongside every original feature,
runtime, installation, CI/review and delivery gate.

## Durable original cleanup admission and reviewed resume

The [durable source receipt](gcp-capture-cleanup-durable-source-20261122.md)
records shared immutable snapshots, original source/ownership and reviewed
destroy preservation, partial replan without applying-receipt replay, verified
cleanup effects and exact original-empty resumes. All 182 affected cases, three
strict typechecks and normal generated runtime build/export checks pass. A fresh
Bun process reconstructs the original persisted scope. Source observations remain
synthetic; original factory reader groups and real GCP/XC ownership, followed by
every original feature/runtime/live/CI/review/delivery gate, remain unfinished.

## Original native reader group closure

The [reader closure receipt](gcp-original-reader-closure-source-20261122.md)
records direct physical group checks, original native bootstrap/completion/gate
joins, owning provider attempt/capture coverage and immutable required-source
sets. All 98 affected cases and current source/build/type/lint checks pass.
Five actual native actors and physical absences are independently reviewed,
including retained incomplete capture evidence. Remaining real SDK/SSH/guest
source coverage and every original GCP feature/runtime/live/CI/review/delivery
gate remain open.

## Original source retirement after failed guest rounds

The [retirement receipt](gcp-capture-source-retirement-20261123.md) records an
exact retained-handler failure and its repair in the original Ubuntu worktree.
All 72 affected cases, 391 assertions, three full strict typechecks, configured
Biome checks and the normal runtime build pass; 16 private captures are retained.
Worker closure failures preserve their original bindings while independent
sources still receive retirement attempts. Remaining actual reader witnesses,
full factory cleanup bindings and every original installed/runtime/live/cleanup/
CI/review/delivery gate remain open. The factory stays inactive and untracked.

## Original native guest reader source closure

The [guest source receipt](gcp-original-guest-reader-closure-20261123.md) records
actual before/after/fault actor provenance, immutable source joins and failed-lock
preservation. All 126 source/native/runtime cases and 1,499 assertions pass;
three full strict types and the normal runtime build pass. Independent archives
verify 1,883 retained files and three original guest physical absences. The held
factory retains original guest attempt coverage while preserving failures.
Remaining actual xcsh/SSH/access/client source coverage, full durable factory
cleanup binding and every original feature/runtime/live/CI/review/delivery gate
remain open. No GCP apply was submitted.

## Original native xcsh reader source closure

The [xcsh source receipt](gcp-original-xcsh-reader-closure-20261123.md) records
independent native closure after failure, immutable parent/plan/provider/source
joins and refusal of synthetic or replaced source claims. All 72 affected
cases, final 59 source/runtime cases, three full strict typechecks, normal
build, configured lint and catalog checks pass. Independent archives verify
113 retained files and four native physical absences, including three immutable
xcsh admissions. Failed capture and lock evidence remain failed. Remaining
SSH/access/client closures, early startup paths, complete durable factory
coverage and every original feature/runtime/live/CI/review/delivery gate stay
open. No GCP apply was submitted.

## Original native access reader source coverage

The [access source receipt](gcp-access-reader-source-closure-20261123.md) records
seven actual access adapters, exact original child source collections and
immutable admission, stdin and final-capture provenance. Native source cases
include admission failure and capture after real operation expiry. Final
67-case source/runtime verification, corrected 13-case observer/source checks,
three strict typechecks, normal build and configured lint pass. Independent
review verifies 350 retained files and 30 native physical group absences.
Bootstrap handoff, complete durable factory coverage and every original
feature/runtime/live/cleanup/CI/review/delivery gate remain open. No GCP apply
was submitted.

## Installed runtime closure and immutable reader handoff

The [installed closure receipt](gcp-installed-runtime-source-closure-20261124.md)
records physical parent closure, nested source inspection after capture failure
and original immutable reader-input retention. Final 49-case focused and 68-case
closure/cleanup/runtime suites, three strict typechecks, normal build, dependency,
catalog and warning-clean lint checks pass. Capture failures and unknown source
coverage remain refusals. Complete factory execution, early startup provenance,
real expiry renewal and every original installed/runtime/live/cleanup/CI/review/
delivery gate remain open. No GCP apply was submitted.

## Original command refusal and final-reserve source facts

The [command refusal receipt](gcp-original-command-refusal-20261124.md) records
immutable pre-spawn guards, actual nested executor handoff and original final
reserve/physical-parent joins. All 102 executor/source/cleanup and 38 adapter
cases, final legacy/native integrity checks, three strict types, normal build,
configured lint, dependency and catalog checks pass. Failed captures and locks
remain failed. Complete factory/live source coverage and every original
installed/runtime/live/cleanup/CI/review/delivery gate remain open. No GCP apply
was submitted.

## Original output closure before failed parser coverage

The [trace closure receipt](gcp-trace-closure-before-parser-20261124.md) records
the native failed-startup cleanup handoff defect and its source repair.
All 59 affected cases, 473 assertions, strict Terraform types, warning-clean
formatting and the normal runtime build pass. The pinned native case verifies
29 source roles and immutable runtime handoff; independent review verifies 178
files and three physical group absences. Initial false closure snapshots,
incomplete reader capture and parser failures remain retained. The factory
stays inactive. Actual guest capture, cloud ownership/expiry admission and every
original installed/runtime/live/cleanup/CI/review/delivery gate remain open.
No GCP apply was submitted.

## First final bootstrap and ordered original inspection

The [source receipt](gcp-first-final-bootstrap-source-20261124.md) records the
missing final-only join, copied-identity claim poisoning and concurrent original
output-inspection failures and their repairs. All 49 focused cases and 42 related
cases pass, with 624 assertions; three strict typechecks, normal runtime,
catalog, dependency and warning-clean lint checks pass. The revised factory
remains inactive and untracked. Actual source/guest/expiry admission and every
original live/lifecycle/network/traffic/recovery/cleanup/CI/review/delivery gate
remain open. No GCP apply was submitted.

## Original final inventory after before retirement

The [source receipt](gcp-final-baseline-lifetime-source-20261124.md) records
failing-first final baseline handoff and wrong before-dispatch evidence. The
source repair preserves final validation after an original before lifetime end;
before work and changed evidence cannot revive. The held factory corrects its
before API call and verifies native capture flags against original completion
bytes. All 76 affected source/native cases pass with 631 assertions, three strict
typechecks, normal runtime generation, catalog, dependency and warning-clean
lint checks. The factory remains inactive and untracked. The changed Terraform
2.4.170 candidate needs fresh installation/runtime qualification, and all
original live/expiry/lifecycle/network/traffic/recovery/cleanup/CI/review/merge/
publication/published-installation gates remain open. No GCP apply occurred.

## Original delete source coverage and empty output

The [delete source receipt](gcp-delete-source-coverage-20261124.md) records
failing-first missing coverage and empty-stderr closure failures, exact original
output verification, and issuer-owned source collection after closure. Final
tracked source cases, related closure tests, three strict typechecks, runtime,
catalog, dependency, configured lint and privacy checks pass. The complete
factory stays inactive and untracked. Fresh normal session preparation preserves
complete original inputs; actual guest/expiry and every original live/lifecycle/
network/traffic/recovery/cleanup/CI/review/delivery gate remain unfinished.

## Current BYOL mapping after normal prerequisite refusal

The [current BYOL receipt](gcp-current-byol-mapping-20261124.md) records the
normal terms-authorization refusal, independent no-submission disposition and
the verified October image's unchanged license, billing product and legal
documents. The version 2 source contract passes 27 affected cases, strict types
and configured lint while preserving exact reviewed authorization. The complete
factory remains inactive. Actual guest/expiry, full feature acceptance and every
original runtime/cleanup/CI/review/delivery gate remain unfinished.

## Concrete owning-engine diagnostic after ordinary runtime acceptance

The [diagnostic receipt](gcp-owning-engine-diagnostic-20261125.md) records
actual native-default/explicit-Terraform tool execution and the retained generic
wrong-engine failure. The source repair passes three failing-first cases,
20 focused cases, all 469 shared GCP CE cases, strict types, normal build and
configured lint. Fresh changed-candidate runtime and authentication checks,
actual guest/expiry coverage and all original feature/live/delivery gates remain
open. The complete capture factory remains inactive.

## Current ordinary runtime and native startup refusal

The [startup receipt](gcp-native-startup-accounting-20261125.md) records verified
ordinary Ubuntu native-default/explicit-Terraform, concrete engine refusal and
isolated authentication behavior. The next source worker failed native startup
before submission; independent review verified 21 absences and 14 native group
absences while preserving its consumed checkpoint and failed capture flags.
Failing-first startup and safe final-reason repairs passed native/shared tests,
strict types, normal build and configured lint. Full changed-source startup,
actual guest/expiry and every original feature/live/delivery gate remain open.
The complete factory stays inactive.

## Provider capture identity path after full source startup refusal

The [provider identity receipt](gcp-provider-capture-identity-20261125.md)
records the retained full-source startup refusal and independent 21-resource,
12-native-group absences. Capture provider reads now retain original admitted
identity/watchers while full byte checks remain at execution/final boundaries.
All 64 affected cases, strict types, normal build, configured lint and privacy
checks pass. Full source startup, original guest/expiry and all original
feature/live/delivery gates stay open; the factory remains inactive.

## Output prefix lifetime checks after the full source probe

The [output prefix receipt](gcp-output-prefix-startup-20261125.md) records the
retained startup failure, independent 21 resource absences and 13 original native
group absences. The unresolved executor lock and failed captures remain intact.
Two failing-first regressions and 116 affected cases pass after prefix reads
adopted the already admitted identity path. Full admission, release and final
digests remain enforced. Full source startup, guest and provider expiry evidence,
all original feature and live gates, and delivery remain unfinished.

## Full pre-spawn admission and native output binding

The [native output admission receipt](gcp-native-output-admission-20261125.md)
records eight original stages started within the retained deadline with 45 ms
remaining. Full command release and live acceptance are still unqualified.
Independent closure verified 14 native group absences and 21 resource absences;
failed captures and unresolved locks remain unchanged. The failing-first native
phase regression and 117 affected cases pass after output binding adopted
continuous original identity checks following full pre-spawn admission. Release
and final digests remain required. All original feature and delivery gates stay open.

## Native captured-cleanup transport

The [cleanup transport receipt](gcp-cleanup-native-transport-20261125.md) records
the failing-first implementation and export checks and 87 passing affected cases.
The transport operates the original Terraform workspace through a separate native
gate while preserving failed claims and requiring source inputs and independent
group closure. It grants no deletion authority. The fresh 21-resource plan remains
unsubmitted until actual ownership observation and full cleanup composition are
qualified. All original live and delivery gates stay open.

## Captured-cleanup CLI observations

The [CLI transport receipt](gcp-cleanup-cli-transport-20261125.md) records the
failing-first implementation and runtime export, 99 passing affected cases,
strict types, normal runtime builds and source composition with two non-submitting
resumes. GCloud 1.7.76 exports exact original-scope reads through the shared native
executor without process signals. Live ownership and original reader bindings,
actual cleanup composition and every original live and delivery gate remain open.
The fresh 21-resource plan remains unsubmitted.

## Pinned system SDK execution

The [system executable receipt](gcp-pinned-system-executables-20261125.md) records
failing-first owner admission, native caller-identity and symlink lifetime checks,
and full affected source qualification. Terraform 2.4.178 and GCloud 1.7.77 retain
original hashes, owner and permission checks while admitting the ordinary system
SDK. Actual installed observations and cleanup composition remain required before
campaign submission; all original live and delivery gates remain open.

## Shared original-cleanup session

The [shared cleanup service receipt](gcp-captured-cleanup-service-20261125.md)
records the failing-first handoff and 167 affected passing cases. Terraform 2.4.179
and GCloud 1.7.78 carry compiled original recovery through the existing shared
service and runner, preserving failed claims, owner/workspace binding, replay
refusal and independent closure. Actual SDK authentication and original reader,
ownership and reviewed cleanup composition remain open before campaign submission.
All original live and delivery gates remain unchanged.

## Reviewed cleanup of captured source campaigns

The [original provenance receipt](gcp-captured-teardown-provenance-20261125.md)
records the source issuer and normal reviewed teardown ownership/context path,
530 passing affected cases and the complete 21-resource source cleanup workflow.
GCloud 1.7.79 preserves actual source authorization and durable original receipts
without substitute deployment journals. Real CLI/Platform/reader/worker bindings
and live cleanup remain required before the unsubmitted campaign can run. Every
original live and delivery acceptance gate remains open.

## Selected Platform credential refresh

The [shared context receipt](gcp-platform-selected-context-20261125.md) records
11 failing-first regression cases and 822 passing affected cases. Platform 6.3.34
refreshes credentials within the original tenant for cleanup, ordinary GETs and
private Terraform environment reads. Concrete cleanup composition and fresh
installed/live evidence remain open; this repair does not complete #1559.

## Captured cleanup runtime composition

The [compiled runtime receipt](gcp-captured-cleanup-runtime-20261125.md) records the
normal Platform and shared Terraform session composition, original-file loading,
input mutation guards and 834 passing affected cases. The original failed claim
and create receipt stay intact. Actual worker/reader/client bindings, successful
source-campaign cleanup and all original live/delivery gates remain unfinished.

## Successful source cleanup and fresh preflight

The [successful source receipt](gcp-applied-source-cleanup-20261125.md) records
original authorization, shared applied attestation and complete stable ownership
without fabricated capture flags or public journals. The new path passed its
failing-first cases, 855 affected cases, typechecks, builds and lint. Real installed
SDK reads and a separate original-provider/Platform review proved all 21 initial
absences. No apply was submitted; actual worker composition, live cleanup and
every original networking, lifecycle, runtime and delivery gate remain open.

## Durable successful-source cleanup recovery

The [durable successful-source receipt](gcp-applied-source-durable-cleanup-20261125.md)
records immutable applied provenance across destroy-plan overwrite, interrupted
deletion and completed resumes. It passed 41 focused cases, 876 affected cases,
strict types and runtime builds. Tests include a fresh Bun process, concurrency,
stale plans, replacement and malformed action evidence. Recovery invokes no
Terraform action and creates no failed flags or substitute deployment journals.
Live cleanup worker composition and every original full acceptance gate remain
open. The retained campaign is still unsubmitted.

## Successful cleanup runtime composition

The [successful cleanup runtime receipt](gcp-applied-cleanup-runtime-20261125.md)
records normal Platform/shared-runner composition and failing-first repairs for
storage changes during context lookup and completed checkpoint rewriting. Source
qualification includes credential refresh through actual shared-runner commands,
create/lifecycle refusal, interruption and two completed resumes. Concrete live
worker composition and every original acceptance/delivery gate remain open. No
apply was submitted.

## Refreshed staging runtime on November 26 UTC

The [refreshed runtime receipt](gcp-refreshed-runtime-qualification-20261126.md)
records supported GCloud 1.7.97 installation with automatic Platform 6.3.41,
explicit optional Terraform 2.4.198, reviewed setup, ready integrations and one
real canonical registered project-identity result in ordinary Ubuntu `bun dev`.
Existing user settings were preserved and the session exited normally.

xcsh #5250 merged through linked PR #5251; all changed blobs matched the qualified
source. Broader CI remains subject to the original watcher. Fresh Ubuntu Google
project access passed with valid credential reuse; original live-provider renewal
remains open. Independent checkpoint verification covers 2,163 files and both
sources, retaining original failures, ARM cancellations and immutable assets.
Original #5231 recovery integration and every unfinished live, cleanup, review,
publication and published installation gate remain open. #1698 stays draft.

## Latest stable releases without an age hold, November 26 UTC

The [latest stable dependency qualification](gcp-latest-stable-policy-20261126.md)
supersedes the seven-day eligibility window. Latest stable versions are selected
immediately. Exact campaign versions, hashes and cleanup identities remain
recorded. Terraform 1.17.2, Google 8.12.0, XC 15.17.9 and SDK 25.1.1 pass current
artifact, source, dependency, runtime build and regression qualification.
The validation harness now uses SDK 25.1.1 and QMD 2.9.0 after failing-first
verification and normal installation. All prior receipt attribution is retained.

| Gate | Current evidence | Remaining acceptance |
| --- | --- | --- |
| Release selection | Latest stable; minimum release age zero | Requalify newly selected releases immediately |
| Current source and mappings | Current provider profiles, 1,122 source/runtime regression tests, three typechecks | Changed installed runtime and live behavior |
| Validation graph | Published SDK parser, 26 workflow tests, 98 adjacent regressions, minimum-runtime checks | Fresh delivered CI and review |
| Reproducibility and cleanup | Exact current hashes and retained historical executor profiles | Original live identities, teardown and restoration proof |
| Full issue completion | Source qualification only; no new cloud submission | Installation, live campaigns, CI/review, merge, publication and published acceptance |

## Current provider and SDK source on November 29 UTC

The [current provider and SDK receipt](gcp-current-provider-sdk-20261129.md)
records immediate stable selection, current artifact/SDK coupling, failing-first
source and compiled verification, and completed current source suites.
Prior installation and live receipts retain their original attribution.
Current installed/live acceptance and all original delivery gates remain open.

### Bootstrap reader completion during grant publication

The original reader can finish while a grant publisher still uses an earlier
target snapshot. The coordinator now reads a fresh target snapshot after original reader completion
before reporting incomplete grant coverage. Grant reuse, reader failures, input
identity checks and the original operation, startup and reserve limits remain
enforced. Direct and coordinated HA regressions fail on the prior implementation
and pass after the repair; all fourteen bootstrap-stage cases pass with 149
assertions. A partial live campaign was independently disposed with twenty
deletes, twenty-one absences in each of two read-only rounds, empty destroy
plans and stable empty managed state. That CLI exception does not establish
typed cleanup or full HA acceptance.

### Original VM insertion time correlation

Google can record VM creation before it records the insertion operation. The
original HTTP request and response timestamps now remain private source
evidence. Observer and CE readers join that request, the matching operation
and immutable VM identity, with creation bounded by the original request and
observed or recorded operation completion. Asynchronous insertion remains
valid; malformed or inverted timestamps and resource/body/identity drift still
refuse. Source regressions cover creation before operation logging, asynchronous
completion and both invalid boundaries. Original callbacks, collectors and
startup, operation, reserve and freshness limits remain unchanged.

The live campaign created all twenty-one resources and three bootstrap grants
before this existing timestamp check refused observer capture. Its twenty-one
objects were independently disposed under the approved CLI exception, with two
rounds of twenty-one absences, empty destroy and stable empty state. Full HA,
health, traffic and typed cleanup acceptance remain open.

## Provider exit before issuance: source verification, December 2

The current campaign failed when a discovered original provider became a zombie
before the monitor issued its first process or FIFO capability. The original
failure and active Terraform invocation remain unchanged; this source check does
not establish deployment or cloud cleanup acceptance.

A cooperative EOF regression fails on the original source and passes the changed
monitor. Terminal classification requires the original PID, owner, parent,
process group and start tick to match the retained failed kernel read. It retains
that read with incomplete sampling, issues no capability and preserves original
input and parent checks. Previously issued capabilities, changed identities,
stopped actors, access denials and persistence failures retain their refusal.

Validation: 66 Python provider cases, 66 source and bridge cases with 295
assertions, six packaged cases with 28 assertions, four catalog cases and all
three plugin typechecks pass. Runtime source pins were rebuilt from the changed
script; no startup, command, observation, operation, reserve or coverage limit
changed. Installed and live acceptance remain pending original group closure,
independent disposition and a fresh reviewed campaign.

## Observer metadata and cleanup environment: source verification, December 3

The fresh campaign created all 21 resources and published all three bootstrap
grants under the unchanged startup and operation bounds. Its observer capture
then refused Google's documented output-only metadata discriminator. The actual
native apply exited successfully, while its original capture failure remained
unaccepted. A separately reviewed owning-engine CLI exception disposed the
resources; two read-only rounds confirmed 21 absences, an empty destroy plan and
stable empty state. That exception does not qualify typed cleanup.

A failing-first observer regression now accepts the documented live metadata
envelope. Unknown fields, wrong discriminator values, metadata drift, changed
resource identities and output-only fields in POST requests still refuse.
The original metadata items and all source, authentication and ownership joins
remain mandatory.

The original create-reader reference was published. Typed cleanup exposed a
second failure: standalone state inspection passed ambient values directly to
the installed compiler, omitting the owning runner settings. A failing-first
test composed with the actual compiler reproduces that refusal. Inspection now
shares the runner's environment builder; the compiler, original lock checks and
read-only command restrictions remain unchanged.

Validation: 31 observer cases, 41 cleanup/compiler cases and 146 neighboring
cases pass, with all three plugin typechecks and rebuilt packaged artifacts.
Current source and installation verification remain separate from the next
fresh live campaign, typed cleanup and full issue 1559 release acceptance.
