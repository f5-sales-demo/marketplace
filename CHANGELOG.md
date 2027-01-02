# Changelog

All notable changes to the f5-sales-demo marketplace will
be documented in this file.

The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Salesforce 3.1.0

- Supply progressive installed CLI command guidance with session caching and automatic version checks.
- Validate permitted CLI commands and supported org targeting before execution, including metadata-defined header values and bodyless GET enforcement.

## [Unreleased]

- **`terraform`** v2.4.433 closes GCP Customer Edge readers after the capture reserve expires once the original executor group is verified closed (#1559).

- **`terraform`** v2.4.432 correlates GCP inserts with provider-emitted RPC timestamps and validates their order against the forwarded records (#1559).

- **`terraform`** v2.4.431 keeps the consumed GCP destroy plan and checkpoint intact when final verification is interrupted. **`gcloud`** v1.7.205 and **`platform`** v6.3.127 include the rebuilt shared runtime (#1559).

- **`salesforce`** v3.2.7 makes the progress animation test deterministic under timer scheduling delays.

- **`salesforce`** v3.2.6 makes the documented typed Salesforce reads available to the delegated CLI operator. (#2101)

- **`kvm`** v3.2.7 checks host and Platform readiness before setup, reports unsupported hosts, propagates cancellation to controller processes, and preserves recovery receipts. (#2089)

- **`salesforce`** v3.2.5 reuses the authenticated Salesforce CLI org, verifies reviewed report mappings once before saving, retains actual scoped command evidence, and redacts credential arguments and diagnostics. (#2090)

- **`aws`** v2.4.0 verifies the AWS profile, caller identity, and region in setup and scoped tools. It sanitizes command evidence and recovers interrupted Customer Edge applies from durable checkpoints. (#2086)

- **`gcloud`** v1.7.0 verifies explicit Google Cloud project readiness and Person identity, adds scoped compute and storage reads, sanitizes CLI evidence, and preserves Customer Edge capability gates. (#2087)

- **`gitlab`** v1.6.0 binds setup, Person, and reads to GitLab.com. It adds project-scoped merge request and pipeline reads with bounded pagination and sanitized evidence. (#2088)

- **`asm-migration`** bumped to v2.3.6

- **`platform`** bumped to v6.2.7. Use F5 login profile terminology in guided setup.

- **`kvm`** bumped to v3.2.6

- **`gcloud`** bumped to v1.6.8

- **`chrome`** bumped to v1.3.6

- **`aws`** bumped to v2.3.9

- **`artex`** bumped to v0.8.3. Use F5 login profile terminology in the operator guide.
- **`azure`** v4.7.6 documents the F5 login prerequisite.

- **`herdr`** v1.3.7 installs missing Ubuntu tools with noninteractive sudo. (#2081)

- **`aws`** v2.3.7 declares noninteractive Linux prerequisite installation. (#2081)
- **`azure`** v4.7.5 declares noninteractive Linux prerequisite installation. (#2081)
- **`gcloud`** v1.6.7 declares noninteractive Linux prerequisite installation. (#2081)
- **`gitlab`** v1.5.7 declares noninteractive Linux prerequisite installation. (#2081)
- **`terraform`** v2.3.4 declares noninteractive Linux prerequisite installation. (#2081)
- **`chrome`** v1.3.5 declares noninteractive Linux prerequisite installation. (#2081)

- **`azure`** v4.7.4 verifies Azure CLI authentication and Resource Graph separately, contributes scoped Entra claims to Person, improves tool evidence, and revalidates interrupted Customer Edge actions. (#2079)

- **`github`** v3.4.2 contributes source-labelled GitHub profile details to xcsh’s private Person profile. (#2075)

- **`github`** v3.4.1 uses one GitHub.com device sign-in, reports OAuth scope coverage, and reuses saved or environment credentials. (#2073)

- **`chrome`** v1.3.4 describes natural-language Console actions, Audit Logs ranges, and current link IDs. (#2071)

- **`chrome`** v1.3.3 documents unattended deployment verification with baseline comparison. (#2069)

- **`chrome`** v1.3.2 adds scoped network capture, sanitized HARs, CSD correlation, and loopback fixtures. (#2067)

- **`chrome`** v1.2.1 opens the context-authorized XC Console in Chrome on Ubuntu and macOS. (#2065)

- **`gcloud`** v1.7.201 regenerates the installed runtime with the shared CE output capture implementation (#1559).

- **`platform`** v6.3.124 describes the stored credentials as part of the F5 login profile (#1559).

- **`platform`** v6.3.125 and **`terraform`** v2.4.427 bind GCP capture to the current F5 login profile store (#1559).

- **`gcloud`** v1.7.204, **`platform`** v6.3.126, and **`terraform`** v2.4.430 use the current signed XC provider and preserve explicit Google Cloud project readiness (#1559).

- **`terraform`** v2.4.430 checks the GCP observer’s overlapping cloud-init console output against the original host-key evidence (#1559).

- **`terraform`** v2.4.426 reuses verified CE VM and observer sources during the original guest capture (#1559).

- **`gcloud`** v1.7.203 aligns agent validation with the current SDK selection (#1559).

- **`gcloud`** v1.7.202, **`platform`** v6.3.123, and **`terraform`** v2.4.425 reconcile F5 login profiles and noninteractive prerequisites with the reviewed GCP CE lifecycle (#1559).

- **`terraform`** v2.4.424 reuses verified GCP CE inventory and observer peer evidence during capture and ABI renewal (#1559).

- **`terraform`** v2.4.423 preserves the original CE guest binding across final handoff and verifies observer ABI renewal against the issued peer challenge (#1559).

- **`terraform`** v2.4.419 uses the issued keyscan binding at setup and freshly verifies the original VM before spawn and release (#1559).

- **`terraform`** v2.4.418 overlaps observer startup checks with wire and trust preparation (#1559).

- **`terraform`** v2.4.417 shares concurrent verification of the same CE serial observation (#1559).

- **`terraform`** v2.4.416 verifies observer access inputs between the original VM and disk checks (#1559).

- **`terraform`** v2.4.415 reuses the verified observer peer from the ABI check when qualifying a CE scan (#1559).

- **`terraform`** v2.4.414 shares concurrent verification of the same original observer SSH command (#1559).

- **`terraform`** v2.4.413 uses the final publication ownership check after clearing native completion input (#1559).

- **`terraform`** v2.4.412 reuses the original scan context verified by the CE wire reader in each fresh host-trust check (#1559).

- **`terraform`** v2.4.411 verifies original native guest ownership once at the actual SSH release gate (#1559).

- **`terraform`** v2.4.410 joins guest binding inputs from the fresh CE and observer source checks (#1559).

- **`terraform`** v2.4.409 publishes the CE key and trust inputs from the original final freshness check (#1559).

- **`terraform`** v2.4.408 verifies the final CE target and serial together using the original VM reads that bracket the retained serial evidence (#1559).

- **`terraform`** v2.4.407 binds the original VM across the before and final readers and uses one fresh Compute read per final VM check (#1559).

- **`terraform`** v2.4.406 keeps the native guest transport's exact type check and removes its unused startup-error alias (#1559).

- **`terraform`** v2.4.405 verifies parent inputs inside the owned FIFO transfer while preserving original process, path, journal, and deadline checks (#1559).

- **`terraform`** v2.4.404 verifies the guest binding and both host-trust roles in one fresh parent response per ownership checkpoint (#1559).

- **`terraform`** v2.4.403 checks Site CLI ownership at the native write and verified result publication (#1559).

- **`terraform`** v2.4.402 overlaps independent CE trust and guest binding reads and shares in-flight checks of the same observer view (#1559).

- **`terraform`** v2.4.401 overlaps CE access and key scan preparation and reuses native input checks at release and output capture (#1559).

- **`terraform`** v2.4.400 checks both closed CE key scan streams together while retaining original input, descriptor, and process closure verification (#1559).

- **`terraform`** v2.4.399 retains bootstrap admission after the single full signer check at native release (#1559).

- **`terraform`** v2.4.398 verifies CE command identity during native admission and keeps the original full input check immediately before release (#1559).

- **`terraform`** v2.4.397 reduces repeated CE key-scan input reads while preserving the original capture and release checks (#1559).

- **`terraform`** v2.4.396 verifies the original observer host key when the final cloud-init fingerprint and public-key lists agree and a recognized console interruption damages only the echoed randomart (#1559).

- **`terraform`** v2.4.393 records final VM admission and per-target verification on the original capture clock (#1559).

- **`terraform`** v2.4.392 records each startup release check in native executor receipts (#1559).

- **`gcloud`** v1.7.200 refreshes shared Terraform output verification in the bundled cleanup runtime (#1559).

- **`gcloud`** v1.7.199 refreshes the bundled executor with startup release timings (#1559).

- **`terraform`** v2.4.391 retains verified creation receipts across witness expiry and requires fresh witnesses for new targets (#1559).

- **`terraform`** v2.4.389 discards an incomplete descriptor sample when the original provider is still live (#1559).

- **`terraform`** v2.4.388 overlaps the original Site and Token body checks that feed bootstrap publisher verification (#1559).

- **`terraform`** v2.4.387 overlaps original CE key-scan input checks and uses the verified observer command from the scan context (#1559).

- **`gcloud`** v1.7.198 refreshes the bundled original CE key-scan source bindings (#1559).

- **`platform`** v6.3.120 refreshes the shared capture source in the bundled Platform runtime (#1559).

- **`platform`** v6.3.119 refreshes the bundled original CE key-scan source bindings (#1559).

- **`salesforce`** bumped to v3.2.5

- **`platform`** bumped to v6.3.118

- **`gcloud`** bumped to v1.7.197

- **`aws`** bumped to v2.3.7

- **`terraform`** v2.4.386 reads leading Terraform diagnostics in bounded batches before provider admission while retaining the original source and deadline checks (#1559).

- **`docs-tools`** v1.3.4 ships a versioned intent library for xcsh classification. (#2063)
- **`sales-engineer`** v1.2.5 ships a versioned intent library for xcsh classification. (#2063)
- **`docs-pipeline`** v1.2.3 ships a versioned intent library for xcsh classification. (#2063)
- **`brand`** v1.2.3 ships a versioned intent library for xcsh classification. (#2063)
- **`meddpicc`** v7.8.6 ships a versioned intent library for xcsh classification. (#2063)
- **`platform`** v6.2.4 ships a versioned intent library for xcsh classification. (#2063)
- **`osint-framework`** v1.2.3 ships a versioned intent library for xcsh classification. (#2063)
- **`firecrawl`** v1.4.4 ships a versioned intent library for xcsh classification. (#2063)
- **`salesforce`** v3.2.4 ships a versioned intent library for xcsh classification. (#2063)
- **`cloudstatus`** v1.9.4 ships a versioned intent library for xcsh classification. (#2063)
- **`azure`** v4.6.7 ships a versioned intent library for xcsh classification. (#2063)
- **`aws`** v2.3.6 ships a versioned intent library for xcsh classification. (#2063)
- **`kvm`** v3.2.4 ships a versioned intent library for xcsh classification. (#2063)
- **`gcloud`** v1.6.6 ships a versioned intent library for xcsh classification. (#2063)
- **`gitlab`** v1.5.6 ships a versioned intent library for xcsh classification. (#2063)
- **`github`** v3.3.6 ships a versioned intent library for xcsh classification. (#2063)
- **`herdr`** v1.3.6 ships a versioned intent library for xcsh classification. (#2063)
- **`asm-migration`** v2.3.5 ships a versioned intent library for xcsh classification. (#2063)
- **`terraform`** v2.3.3 ships a versioned intent library for xcsh classification. (#2063)
- **`ansible`** v0.1.2 ships a versioned intent library for xcsh classification. (#2063)
- **`xorg`** v1.3.3 ships a versioned intent library for xcsh classification. (#2063)
- **`zoom`** v1.3.8 ships a versioned intent library for xcsh classification. (#2063)
- **`ghostty`** v1.2.4 ships a versioned intent library for xcsh classification. (#2063)
- **`artex`** v0.8.1 ships an inert restricted-operation fixture for xcsh classification. (#2063)

- **`terraform`** v2.4.384 verifies a mirrored Noble randomart row split by the supported cloud-init authorized-key table divider (#1559).

- **`terraform`** v2.4.383 retains corroborated provider executable-loss and empty terminal window evidence, and overlaps independent original observer delivery release checks (#1559).

- **`terraform`** v2.4.382 shares overlapping reads of the same final CE VM and bootstrap sources and begins independent CE wire and observer-client checks together (#1559).

- **`terraform`** v2.4.381 separates contiguous and interrupted Noble journal verification and keeps the completion split regression with console framing tests (#1559).

- **`terraform`** v2.4.380 verifies the supported Noble GCE completion banner that can split a mirrored Ed25519 journal row during observer host trust (#1559).

- **`terraform`** v2.4.379 overlaps final observer and guest preparation with provider correspondence, and overlaps independent trust and SSH input checks (#1559).

- **`terraform`** v2.4.378 removes repeated CE keyscan checks, records final guest startup timings, and timestamps provider observations inside the final FIFO identity check (#1559).

- **`terraform`** v2.4.377 serializes original before-apply VM admission and observation, including callback revalidation when queued work begins (#1559).

- **`terraform`** v2.4.376 retains observer clock proof inside the guarded native capture and removes repeated source reads before peer publication (#1559).

- **`terraform`** v2.4.375 overlaps independent CE access source checks and retains the cause of original creation-scope refusals (#1559).

- **`terraform`** v2.4.374 reconstructs a Noble cloud-init mirror row interrupted by a complete host-key printout and verifies the joined row against the original generation (#1559).

- **`terraform`** v2.4.373 simplifies the host-trust condition and runs the bare-closer regression alongside the existing Noble console tests (#1559).

- **`terraform`** v2.4.372 recognizes the bare Noble host-key listing closer when the original Ed25519 generation and scanned key agree (#1559).

- **`terraform`** v2.4.371 permits a fresh final observer image read after an original before callback retires inside an aggregated Compute read error (#1559).

- **`terraform`** v2.4.370 overlaps independent original CE access source checks and settles each pair before publishing a reader (#1559).

- **`terraform`** v2.4.369 generates the observer delivery script pins during packaging and avoids repeated VM reads when verifying retained final serial evidence (#1559).

- **`terraform`** v2.4.368 verifies Noble host-key evidence when the authorized keys heading interrupts a mirrored cloud-init row, and retains CE preparation timings when observer initialization fails (#1559).

- **`terraform`** v2.4.367 aligns native capture annotations and failure handlers with both Ruff profiles and refreshes the bundled script pins (#1559).

- **`salesforce`** bumped to v3.2.4

- **`salesforce`** v3.2.3 gives specific recovery guidance when the CLI is unavailable or Salesforce rejects a grouping field. (#2053)

- **`docs-tools`** v1.3.3 checks local document links alongside images and reports references it could not verify. (#2049)

- **`github`** v3.3.5 requests the email scope during setup and refreshes existing authorization only when GitHub reports a missing scope. (#2061)
- **`github`** v3.3.4 reports missing authorization for the associated-email collector when GitHub CLI supplies a credential-scope hint. (#2047)

- **`gcloud`** bumped to v1.7.196

- **`azure`** bumped to v4.6.6

- **`artex`** v0.8.0 adds TUI conversations for reviewing saved findings and
  verifying scoped XC control changes with ordinary fixture traffic and rollback receipts. (#2040)

- **`gcloud`** v1.7.194 and **`platform`** v6.3.116 package the updated native reader closure and executor (#1559).

- **`gcloud`** v1.7.195, **`platform`** v6.3.117, and **`terraform`** v2.4.366 pin the supported Ubuntu Noble observer image published on December 22 (#1559).

- **`terraform`** v2.4.366 combines original VM callback and evidence checks during CE access preparation and records per-node preparation timings (#1559).

- **`terraform`** v2.4.365 checks original observer and qualified client sources concurrently before publishing access (#1559).

- **`terraform`** v2.4.364 removes repeated observer peer and access reads around capture completion and publication (#1559).

- **`terraform`** v2.4.363 prepares the original observer serial and access alongside correspondence and reuses the verified key-scan view during reader setup (#1559).

- **`terraform`** v2.4.362 shortens verified Google provider sampling so the reader can capture short RPC tails before process exit (#1559).

- **`terraform`** v2.4.361 verifies the original Noble observer host-key mirror across a bounded Ubuntu serial login interruption (#1559).

- **`terraform`** v2.4.354 retains native observer ABI closure after a submitted failure reaches the final deadline, keeps bootstrap closure verifiable after plan retirement, and avoids a repeated delivery check at ABI admission (#1559).

- **`gcloud`** v1.7.193 verifies the publisher guide at its same-origin trailing-slash redirect (#1559).

- **`terraform`** v2.4.353 reuses the checked observer view at initial publication and compares unchanged provider witnesses without serializing them (#1559).

- **`terraform`** v2.4.352 verifies the Noble observer's complete public-key listing when the serial stream omits the opening fingerprint marker (#1559).

- **`terraform`** v2.4.351 claims the observer ABI command once and verifies the current delivery during native preflight and gated admission (#1559).

- **`terraform`** v2.4.350 retains the original observer ABI gate closure when the final reserve expires before command release (#1559).

- **`gcloud`** v1.7.192 validates the original ABI gate closure through the registered GCP teardown planner (#1559).

- **`platform`** v6.3.115 packages the shared executor used by the updated reader closure checks (#1559).

- **`terraform`** v2.4.349 reuses the original provider witness fields and keeps the fixture checks for terminal identity and timing (#1559).

- **`terraform`** v2.4.348 verifies admitted SSH input identities while reading observer output and retains full checks around capture (#1559).

- **`terraform`** v2.4.347 verifies the executor identity around joint provider sampling and checks its executable during both provider identity reads (#1559).

- **`terraform`** v2.4.346 checks the original Platform Site response against the reviewed SSH key and SLI service rules, including the API's wire spelling and null password field (#1559).

- **`artex`** v0.7.1 continues interactive installation into setup, offers a one-time generated admin password or a confirmed masked custom one, and authenticates campaign tools from the private stored credential. (#2019)

- **`artex`** v0.6.3 recovers complete contract responses from ARTEX's recorded exchange when the tool display clips them, and normalizes the UAT Swagger 2.0 document into valid OpenAPI 3.0 for XC API enforcement. (#2017)

- **`artex`** v0.6.0 adds a bounded guided or explicit autonomous campaign: exact host and XC load balancer binding, observed traffic and model budgets, target approval visibility, authoritative API contracts, reviewed WAF/API changes, drift checks and rollback. (#2015)

- **`artex`** v0.5.17 accepts source paths and masked model keys in the setup terminal, handles raw input and cancellation, and stages atomically while preserving existing service data. It handles Podman Compose providers without `ps -q` and keeps credential values out of setup errors. (#2013)

- **`terraform`** v2.4.345 verifies a late Noble cloud-init journal echo against the complete original SSH generation frame (#1559).

- **`terraform`** v2.4.344 checks observer VM and disk ownership around each serial poll and verifies later reads of the retained packet (#1559).

- **`terraform`** v2.4.343 checks admitted identities while reading observer ABI output, preserves full capture boundary checks, and reports the provider clock bounds used for an RPC coverage refusal (#1559).

- **`salesforce`** v3.2.3 stabilizes the progress renderer test under variable timer delivery (#1559).

- **`aws`** bumped to v2.3.6

- **`zoom`** v1.3.7 resolves Ubuntu package dependencies and verifies newly created Herdr camera sessions. (#2011)

- **`zoom`** v1.3.5 accepts newer Xorg and Herdr releases during setup. (#2009)
- **`docs-tools`** v1.3.2 declares readiness through discovery of its shipped content. (#2007)
- **`sales-engineer`** v1.2.4 declares readiness through discovery of its shipped content. (#2007)
- **`docs-pipeline`** v1.2.2 declares readiness through discovery of its shipped content. (#2007)
- **`brand`** v1.2.2 declares readiness through discovery of its shipped content. (#2007)
- **`meddpicc`** v7.8.5 declares readiness through discovery of its shipped content. (#2007)
- **`platform`** v6.2.3 requires a successful authenticated namespace list before reporting Ready and declares the context wizard. (#2007)
- **`osint-framework`** v1.2.2 declares readiness through discovery of its shipped content. (#2007)
- **`firecrawl`** v1.4.3 reports service outages as retryable and preserves authentication, rate limit, and response failures. (#2007)
- **`salesforce`** v3.2.2 describes reviewed CLI installation, org sign-in, and separate private configuration. (#2007)
- **`cloudstatus`** v1.9.3 declares immediate installation and checks service connectivity when a status command runs. (#2007)
- **`azure`** v4.6.5 declares account and Resource Graph readiness, supported hosts, and device sign-in requirements. (#2007)
- **`aws`** v2.3.5 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`kvm`** v3.2.3 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`gcloud`** v1.6.4 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`gitlab`** v1.5.5 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`github`** v3.3.3 declares the GitHub account as the primary readiness integration, with email discovery tracked independently. (#2007)
- **`herdr`** v1.3.5 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`asm-migration`** v2.3.4 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`terraform`** v2.3.2 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`ansible`** v0.1.1 declares immediate installation and checks controller prerequisites on first use. (#2007)
- **`xorg`** v1.3.2 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`zoom`** v1.3.3 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)
- **`ghostty`** v1.2.3 declares setup effects and installs the stable Snap with its required classic confinement when other packages are unavailable. (#2007)
- **`artex`** v0.5.13 declares supported hosts, readiness checks, and prerequisites for the plugin manager. (#2007)

- **`artex`** bumped to v0.5.12

- **`aws`** bumped to v2.3.5

- **`gcloud`** v1.7.189 includes the asynchronous startup probes in the packaged Customer Edge runtime (#1993, #1559).

- **`gcloud`** v1.7.190 and **`platform`** v6.3.113 include rebuilt runtimes for the original VM handoff fix (#1559).

- **`gcloud`** v1.7.191, **`platform`** v6.3.114, and **`terraform`** v2.4.342 reconcile their packaged Customer Edge runtimes with the catalog readiness declarations (#1559).

- **`terraform`** v2.4.341 reduces time between live provider FIFO samples while preserving input checks before and after acquisition (#1559).

- **`terraform`** v2.4.339 validates final guest VM packets concurrently and retains each guest capture failure in private receipts (#1559).

- **`terraform`** v2.4.338 verifies original input identities while reading observer key-scan output and keeps full VM and command checks before and after capture (#1559).

- **`terraform`** v2.4.337 starts the bootstrap and provider readers together after inventory binding and requires both to finish before Terraform release (#1559).

- **`terraform`** v2.4.336 verifies the complete observer host-key printout across a kernel journal interruption and corroborates an issued provider descriptor denial when the original actor has been reaped (#1559).

- **`terraform`** v2.4.335 verifies Ubuntu cloud-init journal summaries for repeated blank randomart rows against the original host-key generation output (#1559).

- **`terraform`** v2.4.334 corroborates a provider exit when its executable disappears during the first joint FIFO inspection (#1559).

- **`terraform`** v2.4.333 retains closure evidence for an independently verified provider exit and keeps acknowledged reader closure verifiable after the capture deadline (#1559).

- **`terraform`** v2.4.332 recognizes the Site registration labels returned during final bootstrap verification (#1559).

- **`terraform`** v2.4.331 removes repeated provider request and observer host-trust checks while retaining current identity verification (#1559).

- **`terraform`** v2.4.330 admits authenticated CE insertion responses during final VM capture after the before callback ends (#1559).

- **`terraform`** v2.4.329 preserves the original VM handoff when before capture ends and records observer host-trust timings (#1559).

- **`terraform`** v2.4.328 reduces source verification latency between live provider FIFO observations (#1559).

- **`terraform`** v2.4.327 preserves original reader inputs after failed GCP final capture so typed cleanup can verify the owning executor after its natural exit (#1559).

- **`terraform`** v2.4.326 waits for the first provider creation claim before inspecting the bootstrap sink descriptors (#1559).

- **`terraform`** v2.4.325 verifies ABI proofs once per read, retires the observer installation that was created, and takes provider FIFO samples with one fewer repeated input check (#1559).

- **`terraform`** v2.4.324 retains observer admission timings and verifies original provider inputs once at the end of each FIFO acquisition (#1559).

- **`terraform`** v2.4.322 overlaps original observer source checks and starts the next eligible provider sample without a scheduler yield (#1559).

- **`terraform`** v2.4.321 prepares the original observer delivery archive during the peer probe and verifies the full command once after native admission before release (#1559).

- **`terraform`** v2.4.320 prepares the local observer ABI command during installation-evidence retention and reduces provider sampling verification overhead (#1559).

- **`terraform`** v2.4.319 preserves the original Compute input refusal so observer capture can recognize a retired before callback (#1559).

- **`terraform`** v2.4.318 removes redundant provider sampling work and prepares each CE's guest sources during observer setup (#1559).

- **`terraform`** v2.4.317 validates the observed Ubuntu Noble cloud-init journal framing and timestamps provider observations at the final corroborated writer check (#1559).

- **`terraform`** v2.4.316 reuses the verified observer peer during the client ABI handoff and reduces repeated delivery verification during command preparation (#1559).

- **`terraform`** v2.4.315 removes repeated live peer reads during observer client delivery setup and keeps full verification at execution (#1559).

- **GCloud 1.7.188**, **Platform 6.3.112**, and **Terraform 2.4.314** use the verified December 10 Ubuntu Noble observer image. Ubuntu has deprecated the December 5 image (#1559).

- **`terraform`** v2.4.313 waits for the original observer serial output to contain host-key frames before issuing its trust packet. Provider samples use the clock after identity verification and require matching FIFO rereads before admission (#1559).

- **`salesforce`** v3.2.2 updates the presentation regression for cancelled and late progress reports (#1559).

- **`artex`** bumped to v0.5.8

- **`artex`** bumped to v0.5.9

- **`aws`** v2.3.4 runs the startup identity probe asynchronously with cancellation and a 30-second deadline (#1993).
- **`azure`** v4.6.3 runs the startup subscription probe asynchronously with cancellation and a 30-second deadline (#1993).
- **`gcloud`** v1.6.3 runs startup auth and config probes asynchronously under one cancellable 30-second deadline (#1993).
- **`gitlab`** v1.5.4 runs the startup identity probe asynchronously with cancellation and a 30-second deadline (#1993).

- **`artex`** v0.4.0 removes `artex_rollback` and the receipt's restore path. The plugin is prototype-stage, so
  the loop is forward-only: verify → remediate → re-verify, with the receipt recording what each change
  replaced. Also drops two exports nothing called. No alias or deprecation note, because nothing released
  depends on them (#1991).

- **`artex`** v0.3.1 waits for an acting layer only when the run actually blocked something, so a restored
  or served after-run finishes immediately instead of spending its attribution budget on a layer that
  cannot exist (#1989).

- **`artex`** v0.3.0 replaces the fixed settle window with convergence. After a template is written the
  suite's own probe payload is sent until the change is enforced (immediate first probe, growing delay,
  240 s budget), and a blocked after-run re-reads the telemetry window until it names the acting layer
  (150 s budget), so `masked` and `blocked` arrive with a layer in one call instead of `inconclusive` (#1987).

- **`artex`** v0.2.1 closes the verify → remediate → rollback loop. Every verification is a stored run id that
  `artex_verify_results` re-reads without traffic; suite verdicts gain `masked`, `inconclusive`, `partial` and
  `blocked-prerequisite` with the XC layer that acted; `artex_remediate` applies one template per failing suite
  and re-verifies after a settle window; `artex_rollback` restores the receipt's prior configuration (#1985).

- **`salesforce`** v3.2.1 loads CLI metadata on demand, runs independent pipeline reads concurrently within verified scope, and keeps collapsed results focused on answers with copyable commands in expanded details (#1982).

- **`artex`** v0.1.0 adds deterministic XC security verification: a fixed, versioned payload catalog across all eight protection layers runs through ARTEX's recording proxy, every response is classified against one baseline request, and the report pairs per-payload verdicts with the XC access-log response codes for the run window (#1979).

- **`salesforce`** v3.2.0 adds confirmed single-record create and update through the Salesforce CLI (#1975).

- **Terraform 2.4.304** ships the journal-echo and provider timestamp repairs with their grouped regression cases (#1559).

- **Terraform 2.4.303** anchors the provider observation after the original stderr descriptors have been matched and before their final identity recheck (#1559).

- **Terraform 2.4.302** records observer provider timestamps during the live identity and FIFO observation. The host-trust parser recognizes an exact Noble journal echo whose original init banner remains in the kernel frame (#1559).

- **GCloud 1.7.187**, **Platform 6.3.111** and **Terraform 2.4.301** retain an issued provider terminal observation when both the kernel and SDK confirm it was reaped. Observer ABI validation reuses the peer already verified with the delivery receipt (#1559).

- **Terraform 2.4.300** overlaps independent observer trust checks and shares concurrent VM and disk refreshes within the same original evidence source. Observer delivery reuses the command already joined to the verified SSH peer (#1559).

- **GCloud 1.7.186**, **Platform 6.3.110** and **Terraform 2.4.299** recognize the migrated F5 GCP deployment guide. Fresh image qualification verifies the guide article, its HTTP revision and the pinned artifact facts. Existing receipts remain readable for owned recovery (#1559).

- **Terraform 2.4.298** consolidates the provider reader’s original request and parent checks while retaining its sampling proof (#1559).

- **Terraform 2.4.297** shares directory checks within provider input verification and binds each window request to its verified file identity. This reduces sampling latency while retaining the fixed clock and coverage checks (#1559).

- **Terraform 2.4.296** recognizes systemd’s shortened console status lines interleaved with cloud-init host-key generation. Producer, journal mirror, fingerprint and wire-key verification remain required (#1559).

- **Terraform 2.4.295** accepts an exact journal mirror of the original Ubuntu observer host-key generation transcript after verifying the same host, producer, banner and all payload rows (#1559).

- **Terraform 2.4.294** records a scheduled provider reader that verifies original executor closure before readiness and preserves earlier verified observations. Observer host trust supports the pinned Ubuntu image's cloud-init generation and interleaved systemd status lines (#1559).

- **Terraform 2.4.293** verifies observer VM and serial evidence together, refreshes the VM and disk concurrently, and retires observer access after reserve expiry through acknowledged original group closure (#1559).

- **Terraform 2.4.292** verifies an empty destroy in a separate read-only executor after proving the original failed cleanup group has exited. The original lock and owning state remain bound to the verification. **GCloud 1.7.185** and **Platform 6.3.109** include the rebuilt shared runtime (#1559).

- **GCloud 1.7.184** ships the updated Terraform cleanup runtime (#1559).

- **Terraform 2.4.291** retries short writes to the owning cleanup state and finalizes an already-consumed destroy from verified empty state and the exact review receipt (#1559).

- **`terraform`** v2.4.312 retains verified provider evidence when executable-link revalidation meets an independently corroborated terminal transition. A missing executable link on a live provider still fails. Observer ABI setup reads bound metadata and performs full live validation at execution checkpoints. Initial inventory binding verifies independent retained reads in bounded batches.
  The provider reader waits for independently verified Terraform group closure when the original executor’s executable link disappears during sampling. The observer trust parser accepts a verified journal mirror split by the final cloud-init host-key output (#1559).

- Verify the recorded Google audit reason encoding and retain original destroy-plan evidence across empty destroy planning (#1559).

- Retain an XC provider exit during initial process or descriptor observation before a creation witness is issued. Issued witnesses and changed identities still fail closed (#1559).

- Bound parallel firewall identity reads during GCP destroy review and retain private ADC verification stages and provider clock margins (#1559).

- Original Google ADC authentication uses the installed Google auth SDK HTTP transport with unchanged credential, principal, audience, scope, lifetime and project checks. Responses remain bounded, original inputs rechecked and retries disabled; HTTP and stream-closure failures are retained together (#1559).

- BYOL authorization retains bounded private funding and terms failure evidence with fixed public stage/digest guidance. Native authentication errors and original review, funding, document and no-procurement guards remain enforced (#1559).

- Initial GCP Terraform apply retains bounded private source/runtime/controller failure evidence and exposes only its fixed stage and digest. Original errors, cleanup failures, freshness, identity and single-submission guards remain enforced (#1559).

- GCP serial capture retains the provider's original byte offsets and returned UTF-8 text separately. Bounded replacement-character expansion is recorded without a raw-console byte-equivalence claim; identity, offset-gap, source and SSH fingerprint checks remain enforced (#1559).

- Initial Terraform HA cleanup retains its current immutable review reference for read-only replanning. Expired reviews still refuse execution, and refreshed reviews still require their exact approved hash (#1559).

- Provider capture retains the same terminal identity and persistence checks through typed helper functions. Split Python regression modules remain in the packaged test entry point; repository lint limits remain unchanged (#1559).

- Observer reads accept the documented output-only metadata discriminator while preserving exact metadata item and ownership checks. Capture-locked cleanup inspection uses the same owning environment as normal Terraform execution; original failed locks and replay protections remain intact (#1559).

- Original provider discovery retains a matching process exit before capability issuance as private terminal evidence. It grants no live process or pipe capability; changed identities, denied reads, stopped actors, changed inputs and issued capability loss still refuse (#1559).

- **`salesforce`** bumped to v3.0.2

- **`meddpicc`** bumped to v7.8.4

- **`sales-engineer`** v1.2.3 keeps imported workspace timing scoped to supplied context and operational expectations; schedules require an explicit request and remain proposals until agreed (#1943).

- **`meddpicc`** v7.8.3 removes imposed schedules, review cadence and urgency from English qualification guidance. Engine hints and workbooks use customer-confirmed impact and agreed milestones, preserve legacy deal definitions and missing dates, and retain existing translation identifiers (#1943).

- **`salesforce`** v3.0.1 requires xcsh 25.2.0 for normal reviewed configuration setup on an authenticated org (#1941).

- **`salesforce`** v3.0.0 discovers reviewed private org configuration, reuses valid authentication, pins verified user/org scope and reports generic owner-or-team pipeline with separate currencies and product values. Requires xcsh 25.1.0 (#1941).
  Breaking change: embedded organization aliases, custom-field/product assumptions and inferred renewal/quota rules are removed; optional business mappings require confirmation.

- **`gcloud`** v1.7.183 connects explicit initial Terraform HA
  tools to reviewed apply and typed cleanup.
  Cleanup failures retain their original causes privately and return a fixed
  refusal with an evidence digest for diagnosis. Original invocations whose native
  gate never released have a separate source-owned proof for empty destroy
  review and completion. Failed capture locks and historical receipts remain
  intact; read-only completion cannot submit another apply. Unavailable launch checks retain
  attributed private source failures and HTTP status while public readiness
  remains free of raw provider errors. Original submissions and completed
  cleanup reopen without replay; closed incomplete creates retain their actual
  checkpoint and never manufacture capture-failure markers (#1559).
  Missing initial deployment or cleanup approval now reports its exact
  prerequisite before service selection or cloud reads. Missing original
  cleanup intent or scope reports the required retained fields without
  selecting services or echoing caller values; installed skill
  guidance describes the separate reviewed apply and cleanup requests.
  Installed access preparation preserves the exact ordered runtime, SSH,
  Platform, storage and key checks. Failure stages cross the SDK boundary with
  static prerequisites, while original private causes and partial state remain
  retained. Skill guidance specifies the six pre-plan fields separately from
  the later qualification intent.
  Current publisher support independently binds the exact latest BYOL image,
  its original source identity and F5's current x86_64 artifact guidance.
  Discovery and preflight retain absent reported architecture, recheck current
  support and refuse changed sources or newer unmatched candidates. Source
  readers require their original owning observation; Google authorization never
  reaches publisher documentation. Guest and publication gates remain separate.
  Initial qualification fixtures register cleanup in each actual test context,
  releasing scratch across shared-module test files; isolated child regression
  verifies every root is removed.
  Current observer plans pin the independently verified November 30 Ubuntu image.
  Discovery and preflight require explicit publisher architecture instead of
  inferring x86 identity from missing metadata; license observations remain separate.
  The installed runtime tracks the updated Terraform apply capture bundle (#1559).
  Reviewed initial cleanup checks ownership and the saved plan before readiness
  and again after the runner checkpoint, within the existing review lifetime
  (#1559).
  Reader closure verification shares each process scan across a bounded batch
  of original reader groups (#1559).

- **`terraform`** v2.4.287 binds observer and CE creation times to their original insert requests
  and matching operation/VM identities, including asynchronous completion. It refreshes original
  targets after reader completion during grant publication and retains incomplete coverage refusals.
  Final capture can verify the observer response when delivery outlives the original callback.
  ADC lease verification uses original inputs and timing after the collector retires.
  Provider windows retain first acquisitions and terminal or changed samples.
  They recheck admitted process and FIFO identities at a faster cadence so
  synchronous receipt writes leave more time for the final RPC observation.
  Cloud Audit label entries must match the original create request exactly.
  Final observer checks revalidate one fresh image receipt, and output
  retirement drains submitted file reads before closing their descriptors.
  It keeps bootstrap startup polling on original admitted input identities while preserving full
  signer checks at release and final capture.
  It selects authenticated Terraform 1.17.3 and XC 15.17.14 with their exact executable identities and native provider lock.
  User setup preserves the reviewed previous default while selecting current cached bytes for new deployments.
  It verifies bootstrap publisher output identities without repeating signer guards, preserves full release/final checks and refuses replaced original requests. It binds original bootstrap checkout to the remaining monotonic operation lease, preserves the provider-issued JWT expiry and refuses replay after uncertain consumption.
  It separates original output input-identity checks from collector verification so the complete startup preserves its 15-second bound, full release/final checks and original failure evidence. It verifies preserved closed incomplete
  create origins for installed cleanup, retaining original reader, identity
  and reviewed-plan bindings (#1559).
  Observer capture requires the current Ubuntu image name and numeric identity
  verified by independent named and family reads.
  Source-owned no-submission recovery preserves the real applying checkpoint,
  independently closed reader evidence and immutable create inputs when the
  native executor was never invoked and state is absent. Its shared runner
  permits empty destroy verification only. Registered initial cleanup now
  reviews all 21 independent absences and completes without applying, including
  interrupted approval/final planning and concurrent resumes. State appearance,
  changed authority, missing approval and stale reviews refuse completion.
  Source-owned absent-state inspection uses native empty destroy without a
  transient state lock and a separate read-only executor lock. Original failed
  captures remain preserved and repeated creation inspection stays unreplaying.
  Verified provider windows wait for the original Terraform apply graph and
  provider start records before acquiring that provider's stderr descriptor.
  The reader still reports readiness before Terraform starts. Descriptor
  denials for an eligible provider still fail capture (#1559).
  Insert evidence uses the sampling deadline for verified observations and
  the command deadline for receipt finalization (#1559).
  Observer wire-key capture uses the native executor's command verification
  at release and final input validation, and verifies its private capture directory
  at both boundaries (#1559).
  VM capture retains controller-verified before-callback retirement and allows
  an independently validated final sample for an already admitted target (#1559).
  Provider sampling checks group absence after its original actor becomes
  unavailable. Google resource reads carry the quota project admitted by the
  original ADC snapshot (#1559).
  Actual installed/live qualification remains required.

- **`platform`** v6.3.108 refreshes the shared GCP image verification, closed-create
  cleanup and original-authority bundle (#1559).
  Physical closure can check several recorded original groups in one bounded
  process scan (#1559).
  Shared state admission resolves the ordinary home alias to private canonical
  storage, preserves the original route, and continues to refuse explicit aliases.
  Initial qualification reports safe original failure stages for prerequisites,
  saved plans, review persistence and independent session closure.
  The installed Terraform runtime binds ordinary context aliases to their original
  private file and directory lifetime without changing the managed home route.
  New CE VM creation uses the documented per-instance zonal DNS override,
  replacing the unsupported metadata value in both engines and original insert verification.
  Initial planning retains bounded original failure details in owner-only storage,
  marks omissions explicitly and exposes only a private evidence hash with public stage guidance.

- **`terraform`** v2.4.199 registers installed GCP capture through the shared
  runner and ships complete runtime chunks within the existing artifact limit.
  Inventory test wrappers preserve original executor deadlines. CI verifies
  isolated Python dependencies before native fixtures run.
  It verifies static image lookups against original
  configuration, saved plans and independent state before cleanup ownership
  inspection. Unchanged lookups retained only in original prior state also require
  a literal saved declaration and exact provider pin. Compiled original cleanup
  admission continues through
  the normal shared service to the existing runner. Recovery metadata is frozen,
  cleanup is limited to the original GCP workspace and resume, and every operation
  rechecks independent closure. Create replay and foreign scopes remain refused
  (#1559).
  Creation observation uses the original apply budget and keeps a separate
  five-minute final capture reserve. Historical reader closure remains readable.
  Cleanup polling verifies original input identities between full byte checks
  at native admission, command release and final capture. Freshness and startup
  deadlines remain fixed; live qualification stays open (#1559).
  Physical closure reads process records in bounded concurrent batches and
  waits for in-flight reads before refusing closure. Full input checks and
  deadlines remain fixed; live qualification stays open (#1559).
  Retain bounded source-issued private diagnostics for rejected decoded process
  records while preserving strict closure refusal. Live cleanup and full GCP
  lifecycle acceptance remain open (#1559).
  Qualify bounded read-only cleanup observations with source-issued transport
  capability, ordered ownership results and complete in-flight draining. Fixed
  deadlines and original identity checks remain; live acceptance is open (#1559).
  Share pending immutable input verification across concurrent cleanup reads.
  Retain full byte checks, fresh later boundaries and permanent refusal after
  identity changes or closure. Live acceptance remains open (#1559).
  Reread the exact Linux dead-task unavailable-group sentinel once.
  Require a valid fresh record or actual syscall disappearance; retain
  the two-read bound and malformed-record refusal. Live acceptance is open (#1559).
  Verify independent firewall and observer identities with bounded reads.
  Keep the three-read bound, cancellation, drained refusals and sequential
  unqualified APIs. Live acceptance remains open (#1559).
  Permit qualified native cleanup producers to issue at most six reads.
  Keep copied APIs sequential, drain every started batch, and retain
  original deadlines and identity checks. Live acceptance is open (#1559).
  Bind reviewed original cleanup to its source-issued immutable image.
  Retain published deployment pins, exact ownership, topology and release checks;
  copied or retired source authority refuses. Live acceptance remains open (#1559).
  Hash original cleanup artifacts from bound descriptors with bounded buffering.
  Preserve complete byte verification, shared pending reads, retirement checks
  and the existing review deadline. Live acceptance remains open (#1559).
  Share pending original guard scans within each qualified cleanup transport.
  Keep full and identity admission separate, preserve per-caller retirement checks
  and fresh later boundaries. Live acceptance remains open (#1559).

- **`platform`** v6.3.41 refreshes the selected API credential for each GCP
  Verify an original worker and every member of its recorded process group before cleanup,
  preserving failed capture flags and existing executor locks.
  observation and private Terraform environment read. The original tenant stays
  bound before requests and after capture. Credential rotation is supported;
  changed or malformed contexts are refused. Live acceptance stays held (#1559).
  Physical closure reads process records in bounded concurrent batches and
  waits for in-flight reads before refusing closure. Full input checks and
  deadlines remain fixed; live qualification stays open (#1559).
  Retain bounded source-issued private diagnostics for rejected decoded process
  records while preserving strict closure refusal. Live cleanup and full GCP
  lifecycle acceptance remain open (#1559).
  Qualify bounded read-only cleanup observations with source-issued transport
  capability, ordered ownership results and complete in-flight draining. Fixed
  deadlines and original identity checks remain; live acceptance is open (#1559).
  Reread the exact Linux dead-task unavailable-group sentinel once.
  Require a valid fresh record or actual syscall disappearance; retain
  the two-read bound and malformed-record refusal. Live acceptance is open (#1559).
  Bind reviewed original cleanup to its source-issued immutable image.
  Retain published deployment pins, exact ownership, topology and release checks;
  copied or retired source authority refuses. Live acceptance remains open (#1559).
  Hash original cleanup artifacts from bound descriptors with bounded buffering.
  Preserve complete byte verification, shared pending reads, retirement checks
  and the existing review deadline. Live acceptance remains open (#1559).

- **`terraform`** v2.4.125 separates host-trust validation stages and
  explicitly types and manages fixture resources so full Python CI can check
  source and tests. Refusal contracts and live qualification gates are preserved.

- **`terraform`** v2.4.124 ships the qualified host-key consistency mapping
  through exact installed source pins. Canonical uint64 identity and finite
  capture clocks refuse malformed evidence; original-serial and live gates
  remain open.

- **`terraform`** v2.4.123 uses the reviewed observer metadata user
  `ubuntu` for the guest SSH proxy. Both host pins, the CE `admin` login
  and fixed capture limits remain enforced; live qualification stays open.

- **`terraform`** v2.4.122 joins original observer insertion, pinned image,
  numeric VM/disk identity and guarded serial evidence. Factory provenance,
  immutable ownership and freshness remain mandatory; live gates stay open.
- **`gcloud`** v1.7.98 composes durable successful cleanup with normal Platform
  observations and the shared Terraform runner. Original ownership, reader closure,
  context and input checks surround reads and commands. Create replay and completed
  checkpoint rewriting are refused. Live cleanup and full acceptance remain open
  (#1559).
  Cleanup polling verifies original input identities between full byte checks
  at native admission, command release and final capture. Freshness and startup
  deadlines remain fixed; live qualification stays open (#1559).
  Physical closure reads process records in bounded concurrent batches and
  waits for in-flight reads before refusing closure. Full input checks and
  deadlines remain fixed; live qualification stays open (#1559).
  Retain bounded source-issued private diagnostics for rejected decoded process
  records while preserving strict closure refusal. Live cleanup and full GCP
  lifecycle acceptance remain open (#1559).
  Qualify bounded read-only cleanup observations with source-issued transport
  capability, ordered ownership results and complete in-flight draining. Fixed
  deadlines and original identity checks remain; live acceptance is open (#1559).
  Share pending immutable input verification across concurrent cleanup reads.
  Retain full byte checks, fresh later boundaries and permanent refusal after
  identity changes or closure. Live acceptance remains open (#1559).
  Reread the exact Linux dead-task unavailable-group sentinel once.
  Require a valid fresh record or actual syscall disappearance; retain
  the two-read bound and malformed-record refusal. Live acceptance is open (#1559).
  Verify independent firewall and observer identities with bounded reads.
  Keep the three-read bound, cancellation, drained refusals and sequential
  unqualified APIs. Live acceptance remains open (#1559).
  Permit qualified native cleanup producers to issue at most six reads.
  Keep copied APIs sequential, drain every started batch, and retain
  original deadlines and identity checks. Live acceptance is open (#1559).
  Bind reviewed original cleanup to its source-issued immutable image.
  Retain published deployment pins, exact ownership, topology and release checks;
  copied or retired source authority refuses. Live acceptance remains open (#1559).
  Hash original cleanup artifacts from bound descriptors with bounded buffering.
  Preserve complete byte verification, shared pending reads, retirement checks
  and the existing review deadline. Live acceptance remains open (#1559).
  Share pending original guard scans within each qualified cleanup transport.
  Keep full and identity admission separate, preserve per-caller retirement checks
  and fresh later boundaries. Live acceptance remains open (#1559).

- **`terraform`** v2.4.121 binds final VM/serial handoff to the original
  identity, source files and actual reserved reader. Reviewed machine/forwarding
  checks, retirement and fixed deadlines remain mandatory; live gates stay open.

- **`terraform`** v2.4.120 acknowledges later group closure from the original
  completed output and final callback. Durable source checks preserve snapshots,
  single-use failures and fixed deadlines; live qualification remains open.

- **`terraform`** v2.4.119 preserves full original output checks during the
  separate final capture window after operation expiry. Final deadlines and
  failed apply results remain unchanged; live qualification is still open.

- **`terraform`** v2.4.118 binds full VM and audit correlation to the original
  sealed apply baseline. Installed readers refuse raw-absence shortcuts; current
  cloud observations stay fresh. Final capture and live qualification remain open.

- **`terraform`** v2.4.117 joins original early insertion, sealed absence,
  independent numeric VM evidence and guarded serial reads. Copied or replaced
  sources refuse; current observations stay fresh without renewing baselines.
  Full factory and live qualification remain open.

- **`terraform`** v2.4.116 exposes verified private early insertion bodies for
  independent VM correlation. Copies and changed sources refuse; failed witness
  fixtures retain executor evidence. Shared validation selects current xcsh
  23.10.13. VM/serial binding and live acceptance remain open.

- **`terraform`** v2.4.115 fixes the isolated loop-generated inventory test
  allowance and adds an explicit bounded CI latency probe. Production clocks
  remain fixed; fresh CI qualification is required.

- **`terraform`** v2.4.114 bounds process-backed inventory test harnesses
  independently of production capture clocks. Isolated tests retain adequate time
  on CI hosts; startup, command, freshness and final-reserve limits stay fixed.

- **`terraform`** v2.4.113 binds fresh initial inventory to the original apply
  callback and retains immutable per-resource absences through the operation and
  separate final reserve. Late receipt or Platform mutations permanently refuse.
  Original VM/serial binding, built-in capture and full live acceptance remain open.

- **`terraform`** v2.4.112 normalizes new authorization directories to exact
  private permissions before admitting their identities, including setgid-parent
  environments. Runtime validation stays strict; CI diagnostics identify the new
  bootstrap-scope regression family. Live acceptance remains open.

- **`terraform`** v2.4.97 prepares version2 creation scopes with an original
  authorization key, sibling grant directory and unchanged execution budget.
  The observer validates the mapping and retains read-only final evidence after
  authorization expires. Grant signing and live bootstrap qualification remain open.

- **`terraform`** v2.4.96 issues original per-target creation evidence during
  capture, before the remaining HA targets complete. Site and token bodies join
  through the same original reader request, with durable single-use checkout.
  Tampering, duplicate identities and final receipt replacement retire evidence.
  Full inventory, bootstrap signing and live qualification remain separate gates.

- **`terraform`** v2.4.95 binds original creation-reader and preapply/bootstrap
  evidence consumers to the authenticated XC provider 15.17.3 binary and lock.
  Source-issued evidence, original input checks and separate single-use
  authorization and live qualification gates remain required.

- **`gcloud`** v1.7.54, **`platform`** v6.3.23 and **`terraform`** v2.4.94
  select authenticated XC provider 15.17.3 with Terraform 1.17.2 and Google
  8.11.0. Bind the normal registry lock, installed binary and Site SSH schema;
  preserve original stored deployment locks for recovery and teardown.
  Bootstrap capture, guest access and live deployment qualification remain open.

- **`terraform`** v2.4.93 adds atomic publication of complete bootstrap grants
  without replacing existing evidence. It retains failed publication artifacts
  and bounds capture polling with admitted identity checks. Builtin and live
  capture qualification remain open.

- **`terraform`** v2.4.89 separates original reader admission, preparation and
  capture while preserving strict identities and deadlines. Python regression failures
  expose bounded exception categories and source locations; raw traces remain private.

- **`terraform`** v2.4.88 preserves original capture admission through a grouped
  scope binding and shares cooperative Python fixtures independently of test collection.
  CI validation and full live acceptance remain pending.

- **`gcloud`** v1.7.51 prepares original campaign-only public SSH access before
  observer planning and routes version3 full or partial cleanup through the public
  dispatcher. Private keys stay in bound storage; managed live qualification is pending.

- **`gcloud`** v1.7.50 adds versioned observer intent, original 21-resource
  ownership, image/account/NIC joins and typed full or partial-disk cleanup.
  Legacy graphs remain unchanged; live qualification and default capture remain open.

- **`platform`** v6.3.27 and **`terraform`** v2.4.85 bundle the versioned
  observer input contract while preserving original receipts and execution gates.

- **`gcloud`** v1.7.49 bundles the owning runner read channel while preserving
  legacy execution and cleanup. Full managed capture and live acceptance remain incomplete.

- **`terraform`** v2.4.87 separates portable key custody tests from required
  OpenSSH host qualification. The host check verifies both actual keys and refuses
  a missing executable; production key generation and capture gates are unchanged.

- **`terraform`** v2.4.86 generates distinct original campaign Ed25519 keys,
  binds their private file identities to one intent and refuses replacement or
  missing authorization evidence. Installed capture and live qualification remain open.

- **`terraform`** v2.4.84 adds a source-qualified owning runner plan channel for
  current GCP execution. Capture receives the original read-only projection without
  overlapping runner inspection; stale, copied and retired sources refuse.

- **`gcloud`** v1.7.48 adds a source-qualified Terraform HA observer graph with
  a pinned Ubuntu image, separate disk and restricted SSH firewall. The original
  21-resource inventory is explicit; installed capture and live acceptance remain incomplete.

- **`terraform`** v2.4.83 and **`gcloud`** v1.7.47 select authenticated
  Terraform 1.17.2 with Google 8.11.0 and xcsh 15.15.7. Setup retains known
  historical executables in a version cache and preserves the existing default.
  Legacy cleanup selects its stored version and retains unresolved execution locks.
  Full provider refresh, installed runtime and live acceptance remain incomplete.

- **`terraform`** v2.4.82 adds fixed observer-image reads and original private
  image evidence. Exact numeric identity, namespace, timestamps and owned files
  are rechecked; partial failures and expired evidence retain explicit refusal.
  Observer execution and default installed capture remain unqualified.

- **`terraform`** v2.4.81 binds explicit source-test final-reader clocks while
  installed callers retain Linux monotonic time, fixed budgets and original authority.
  Short-uptime fixtures exercise expiry without negative operation start times.

- **`gcloud`** v1.7.46 and **`platform`** v6.3.21 package the current Site SSH
  mapping with corrected historical changelog attribution. Live acceptance remains incomplete.

- **`terraform`** v2.4.80 and **`platform`** v6.3.20 bundle the current-provider
  Site SSH mapping dependency while preserving the original live capture holds.

- **`gcloud`** v1.7.45 maps the published xcsh 15.15.7 Site admin-key and
  SLI service fields. Historical access fingerprints stay stable; explicit current
  mappings receive their own fingerprint. Live capture and lifecycle gates remain open.

- **`terraform`** v2.4.79 adds the installed original guest worker adapter.
  One retained signal-free execution binds the original context, complete source
  pins and owned IPC; later closure evidence preserves initial capture failures.
  Default guest capture and live qualification remain incomplete.

- **`terraform`** v2.4.78 adds the pinned standalone GCP guest worker and original
  parent control/FIFO foundation. Exact request, source, executable and descriptor
  checks preserve failed capture evidence while allowing verified original closure.
  Installed default capture remains held pending integration and live qualification.

- **`terraform`** v2.4.77 projects exactly reviewed managed/data state fields
  while preserving foreign-state accounting and sensitive-field refusal. Guest
  control uses typed original methods and refuses closure at its fixed deadline.
  Default capture remains held pending complete integration and live proof.

- **`gcloud`** v1.7.44 consumes the shared runner's reviewed data-source
  ownership projection without exporting sensitive fields or accepting foreign state.

- **`platform`** v6.3.19 repairs namespace-refusal fixture formatting for CI.

- **`salesforce`** v2.3.18 repairs long corrective-detail fixture formatting
  while preserving its complete literal-content checks.

- **`terraform` 2.4.76** adds bounded original-session guest control frames and
  parent-verified Site CLI dispatch with strict command, sequence and guard checks.
  Default installed capture remains held pending complete integration and live proof.

- **`terraform` 2.4.75** binds capture to the original execution workspace,
  passes immutable admitted inputs and requires valid final authorization before
  guest work while retaining independent journal failures.

- **`terraform` 2.4.74** prepares original capture before the release gate and
  binds startup/final callbacks to the original context, identity and budget,
  retaining final evidence and failures without renewing its reserve.

- **`terraform` 2.4.73** accepts the source-verified Google 8.11 insert projection
  and requires its exact provider executable and version-4 observation window.
  Original insertion and bootstrap execution qualification remain held.

- **`gcloud` 1.7.43 / `platform` 6.3.18 / `terraform` 2.4.72** repair compiled
  bootstrap reference verification through the issuing Platform service, preserving
  original-body provenance and private inspection across plugin bundles.

- **`terraform`** v2.4.74 delegates original reference verification to the issuing
  Platform module and binds GCP Site and Token API identities to
  shared-runner creation hashes, verifies declared labels and the Google provider
  marker, and refuses state changes while preserving bootstrap admission holds.

- **`gcloud` 1.7.42 / `terraform` 2.4.70** select authenticated Google 8.11.0
  artifacts and explicit binary-bound reader profiles while preserving historical
  provider locks and refusing ambiguous provider-family selection.

- **`gcloud` 1.7.41 / `platform` 6.3.17 / `terraform` 2.4.69** retain original
  private bootstrap HTTP bodies and partial captures with exact site/token scopes
  and shared strict JSON identity checks; full GCP capture qualification remains open.

- **`terraform` 2.4.68** retains private startup callback and deadline causes
  without changing submission refusal or the original final capture reserve.

- **`terraform` 2.4.67** preserves denied descriptor evidence and later actor
  snapshots without qualifying capture or replacing the original failure.

- **`terraform` 2.4.66** fixes Python 3.12 reader fixture module registration
  and reports safe failing test names while keeping raw diagnostics private.

- **`gcloud` 1.7.38 / `platform` 6.3.16 / `terraform` 2.4.57** reconcile
  Bun 1.4.4 and type dependencies with current main while retaining exact
  stored deployment artifacts and source acceptance holds (#1559).

- **`salesforce` 2.3.17** incorporates the merged Bun 1.4.4 dependency graph.

- **`aws` 2.3.4** incorporates the merged Bun 1.4.4 dependency graph.

- **`terraform` 2.4.56** uses a documented synthetic project identifier in
  the audit ownership rejection fixture and preserves privacy enforcement (#1559).

- **`terraform` 2.4.55** adds bounded scoped insert audit reads and rejects
  duplicate authentication and VM identity fields; cleanup verification resumes
  from an applied destroy checkpoint without permitting another apply (#1559).

- **`gcloud` 1.7.37** includes the shared read-only completed cleanup verification
  path while preserving failed capture locks and deployment ownership (#1559).

- **`gcloud` 1.7.36** formats the latest artifact regression and reconciles source
  acceptance fingerprints without changing runtime behavior (#1559).

- **`gcloud` 1.7.35** defaults new deployments to authenticated Terraform 1.17.1,
  Google 8.10.0 and XCsh 15.15.6 while preserving exact legacy session artifacts (#1559).

- **`terraform` 2.4.54** retains bounded original-provider observation windows,
  compiles admitted Python source bytes and binds provisioner hooks to reviewed
  configuration and authenticated version profiles without granting cloud authority (#1559).

- **`terraform` 2.4.53** corroborates original Google provider stderr FIFO ownership
  through kernel and SDK witnesses while retaining managed-action and installed capture holds (#1559).

- **`terraform` 2.4.52** binds serialized Google provider lifecycle candidates to
  original RPC record hashes while retaining independent process and insert admission holds (#1559).

- **`terraform` 2.4.49** inspects bounded HTTP dump blocks inside original RPC traces,
  retaining explicit source/insert admission holds and fixed credential lifetimes (#1559).

- **`terraform` 2.4.48** preserves reviewed deferred data-source identities in core apply hooks
  while retaining original provider RPC and GCP insert qualification holds (#1559).

- **`terraform` 2.4.47** parses bounded reviewed core apply hooks while preserving explicit
  provider RPC and GCP insert qualification holds (#1559).

- **`terraform` 2.4.5** checks original-provider Google ADC refresh evidence against reviewed input
  hashes, expiry and process identity. Live refresh qualification remains required (#1559).

- **`salesforce` 2.3.16** verifies visible progress through bounded render callbacks when timer delivery
  is delayed, while retaining completion, cancellation and late-update assertions (#1559).

- **`terraform` 2.4.4** accepts Terraform's minimal empty-state summary only when stable private raw state proves
  the pinned version, zero resources and zero outputs; ambiguous summaries still refuse (#1559).
- **`gcloud` 1.7.25** checks SSD-backed quota for Balanced Persistent Disk and rejects missing, duplicate or
  insufficient SSD quota without substituting standard-disk quota (#1559).

- **`gcloud` 1.7.24 / `platform` 6.3.9** add the opt-in, versioned Site-level admin SSH profile for the two-interface
  Terraform HA candidate. The reviewed intent binds one Ed25519 public key; SSH is permitted on SLI and blocked on SLO,
  with local DNS and web UI blocked on both. Legacy configurations and cleanup fingerprints remain unchanged. Fresh
  guest access and full lifecycle acceptance remain unverified (#1559).

- **`gcloud` 1.7.23** declares the required Platform installation dependency, uses the installed shared Terraform runner on public paths, exposes scoped refusals for unqualified lifecycle operations, and measures recovery from disruption or restoration-command start without resetting the 120-second clock (#1559).

- **`zoom`** v1.3.2 retains automatic opaque-result evidence once, with scope and unverified-readiness guidance for malformed observations (#1759).
- **`herdr`** v1.3.4 derives setup receipt versions from the shipped manifest and pins independently verified Herdr 0.19.4/protocol 27 assets on all supported platforms (#1800).

- **`sales-engineer`** v1.2.2 inspects local status prerequisites without credential reads or demo preparation, reports unknown readiness and preserves scoped, redacted evidence across shipped workflows (#1764).
- **`brand`** v1.2.1 — resolve shipped review guidance and report safe reference status with explicit incomplete outcomes
- **`meddpicc`** v7.8.2 quotes every legacy migration argument and identifies the running executable and CLI source path so corrective advice reconstructs exactly in Bash and Zsh (#1775).

- **`osint-framework`** v1.2.1: scoped catalog summaries, twelve-row previews and explicit evidence completion.
- **`meddpicc`** v7.8.1 scopes status to identified deal files, validates before engine status/scoring, quotes exact deal arguments, and reports evidence, completion, twelve-row previews and unavailable results (#1586).

- **`ghostty`** v1.2.2 reports missing Python as an actionable setup dependency, rejects malformed status envelopes and preserves complete lifecycle evidence and literal corrective guidance (#1749).
- **`docs-tools`** v1.3.1 — resolve the shipped reviewer skill, preserve explicit scope, and report incomplete reviews with complete findings
- **`docs-pipeline`** v1.2.1 recognizes content repositories without local Astro configuration, reports independent readiness indicators and incomplete outcomes, and separates status inspection from preview startup (#1757).

- **`xorg`** v1.3.1 preserves failed controller stderr and literal guidance, checks exact capability versions, reports missing CLI setup, declares shared executable argv and previews twelve desktop rows with domain columns (#1602).
- **`zoom`** v1.3.1 preserves literal lifecycle guidance, reports missing Python and malformed observations safely, shows meeting and camera summaries, and retains complete expandable command evidence (#1603).
- **`herdr`** v1.3.2 preserves installation evidence and reports degraded runtime status when the server returns malformed or non-object JSON (#1599).
- **`terraform`** v2.3.1 reports a missing Terraform executable as setup required while preserving unexpected probe failures (#1601).

- **`kvm`** v3.2.2 shows host readiness, deployment acceptance, named VM states, capacity units and complete corrective guidance through shared presentation. Exact controller commands share execution arguments, lists preview twelve rows, and partial outcomes remain pending (#1735).

- **`asm-migration`** v2.3.3 — classify a missing Bun executable as an actionable setup dependency, preserve unexpected probe failures, and verify strict presentation types.

- **`asm-migration`** v2.3.1 shows native request scope, policy and contract identity, conversion completeness, twelve-row warning and resource previews, deployment and rollback outcomes, and complete corrective guidance once through shared presentation (#1600).

- Remove the deprecated `devcontainer` plugin from the marketplace and retire its presentation tasks with historical receipts preserved (#1707).

- **`firecrawl`** v1.4.2 verifies the configured API identity, distinguishes optional health failures, retains complete sanitized status evidence, and reports exhausted operator polling as incomplete (#1590).

- **`cloudstatus`** v1.9.2 separates collection and source update times, retains component identities and complete update evidence once, preserves multi-source failures, and refines default summaries and twelve-row previews.

- **`gcloud` 1.7.22 and `platform` 6.3.8** support scoped GitHub authentication
  for pinned GCP CE release metadata, including owned cleanup when anonymous
  quota is exhausted. Asset downloads remain anonymous and retain immutable
  digest checks. Real xcsh development-runtime registration, shared services,
  authenticated contract reads and credential-expiry refusal passed; HA live
  acceptance remains separate (#1559).

- **`gcloud` 1.7.20 and `platform` 6.3.4** add the scoped operational-health
  collector for public Terraform ownership, persist complete original placement
  once, and verify immutable profile, qualification and parser identities.
  Unavailable qualification returns scoped v2 unknown; failed reads preserve
  known failures. Terraform HA reviews bind lifecycle and health fingerprints;
  the fixed profile requires qualified image/provider pins and permits cleanup
  without live health collection. The release pin and public HA admission await fresh live
  qualification (#1559).

- **`aws` 2.3.3** uses a placeholder account in the presentation fixture so
  changed-content privacy validation accepts the synthetic test evidence.

- **`terraform` 2.4.3 and `gcloud` 1.7.19** bound executor identity persistence
  and gate release to fifteen seconds. Startup failures verify child exit before
  releasing owned locks; unresolved stops continue to block recovery. Private
  gate transitions retain executable and process identity without exporting
  arguments or credentials (#1559).

- **`gcloud` 1.7.17 and `platform` 6.3.3** collect scoped HA component status and independent
  service inventory, checking original site and node identities before and after
  reads. Status and diagnostics report a versioned HA result with per-node health,
  required coverage counts, observation times and sanitized receipt hashes. Missing
  or duplicate identities, stale evidence and failed reads retain unknown health.
  Public HA deployment remains gated by owning health qualification.

- **`gcloud`** records a fresh private HA health qualification gap. Three original
  nodes reached ONLINE with both NIC joins and no-change planning. Health API
  failures, duplicate inventory identities and missing service coverage prevented
  qualified HA health through the thirty-minute convergence window. Public HA
  admission and owning API publication remain gated.

- **`gcloud`** records private three-node HA interrupted-success recovery and
  partial orphan-disk cleanup. Recovery refuses a live executor without mutation
  and preserves the original binary before no-change planning. Each separate
  delete-only cleanup completed an empty destroy plan, stable state and eighteen
  independent absences without replay. Public HA admission and exhaustive health
  remain gated; receipts bind the actual executable sources and frozen bundles.

- **`gcloud`** binds HA firewall ownership to completed Google insert receipts,
  equal provider-retained and live creation timestamps, and exact live target IDs.
  Creation must fall within one completed insert operation's recorded interval;
  operation start time need not equal resource creation time. Google 8.7.0 has no
  numeric firewall ID in Terraform state; missing or ambiguous evidence requires reconciliation.

- **`gcloud`** owns four guide-required SLO/SLI interface firewall rules in
  candidate HA Terraform configuration and verifies their exact cloud identities
  and scope. Independent cleanup covers eighteen objects; public HA admission remains gated.

- **`gcloud`** prepares HA ownership and read-only prerequisites: every zone and
  node contributes to quota checks; all fourteen three-node cloud/XC objects
  retain exact identity and absence coverage, including later-node orphan disks.
  HA interface comparison ignores JSON key order, and sanitized status includes
  the exact owned instance ID. Public HA deployment and cleanup remain gated by
  API contract qualification and installed/live evidence (#1559).

- **`terraform`** and **`gcloud`** preserve exact 64-bit provider identity integers
  during private Terraform JSON parsing. This fixes subnet ownership comparison
  and recovery without replaying the original apply (#1559).

- **`gcloud`** adds public Terraform saved-plan authorization, original-attempt
  recovery and separate delete-only partial cleanup for the single-node BYOL
  profile. Reviews bind the F5 context name and actual API endpoint; cleanup
  completion also requires the unchanged final empty-plan state snapshot.
  Deployment completion binds a stable no-op state snapshot; resumed completion
  requires that exact state and all original live identities without replay.
  The versioned configuration owns the boot disk explicitly. Deployment
  uses the published and installed-qualified XC v15.13.0 provider, Terraform
  1.16.6 and Google 8.7.0 with a verified Darwin ARM64/Linux AMD64 lock. Fresh
  public installed/live deployment, interrupted recovery and partial disk cleanup
  passed, including typed teardown and independent eight-object absence (#1559).
  **`terraform`** tracks the original executor process before submission and
  refuses recovery while that process remains live.

- **`terraform`** exposes restricted inspection of the exact original interrupted
  apply checkpoint and state. Inspection preserves pending state and does not
  attest success or authorize resubmission; owning adapters must independently
  verify the outcome before reconciliation (#1559).

- **`terraform`** adds restricted applied-state identity projection bound to the
  original reviewed binary, isolated state lineage/serial and stable snapshot.
  **`gcloud`** captures exact Terraform creation ownership with independent cloud
  identities and ordered disk/NIC checks. Public Terraform deployment remains
  unavailable while review/apply and interrupted recovery are integrated (#1559).

- **`gcloud`** adds an explicit native single-node deployment plan/apply candidate
  with server-collected prerequisites, persisted overall review, unchanged corporate
  funding/BYOL bindings and durable authorization for asynchronous resume. Completed
  creation journal resources support partial native cleanup. Fresh isolated installed
  public native deployment, two healthy observations and typed teardown passed on
  the narrow disposable profile, followed by eight independent absence checks (#1559).

- **`gcloud`** binds native and Terraform billable execution to confirmed corporate
  funding and the unchanged existing billing association. The pinned BYOL product
  supports exact document authorization for access/use separately from procurement
  consent and license acquisition; it creates no resources or orders (#1559).

- **`gcloud`** adds candidate Terraform teardown through the owning plan/apply
  lifecycle, with stored session inputs, original Platform identity, exact saved
  destroy projection, interrupted outcome reconciliation and final absence checks.
  Installed XC identity capture and fresh live cloud teardown passed on the narrow
  disposable single-node profile, with final empty destroy and eight absence checks (#1559).
- **`terraform`** attests exact completed saved plans before post-apply ownership
  capture. **`platform`** provides scoped site/token identity observations and a
  private Terraform execution context without exporting bootstrap material (#1559).
- **`gcloud`** automatically prepares missing `alpha` and `beta` command groups
  before commands and help, with noninteractive installation, coordinated
  preparation, verification and explicit component-manager failures (#1559).
- **`gcloud`** documents Google's prerequisite Cloud terms and returns the
  acceptance link, account guidance and verification steps when API enablement
  reports `UREQ_TOS_NOT_ACCEPTED` (#1559).
- **`gcloud`** adds programmatic Marketplace consent review and grant through
  scoped Google APIs, with exact image/license/document binding, server dry runs
  and independent acceptance checks. Live procurement grant remains unqualified; the BYOL path uses its separate
  qualified terms mechanism and no usage fee is treated as acceptance (#1559).
- **`gcloud`** v1.7.43 adds GCP registration/interface correlation, restricted bootstrap
  checkout, current-provider Terraform site/VM configuration, scoped NAT/static-route
  and power/resize candidates, immutable SLO replacement classification, and exact
  async resource identity. Resize candidates reject non-integer and non-finite
  current NIC counts. Live lifecycle gates remain explicit (#1559).
- **`gcloud`** adds reviewed native single-node teardown through typed plan/apply
  tools, with exact ownership checks, durable interruption authorization and final
  absence evidence. Installed qualification covers synthetic Compute identities
  and live owned XC cleanup; fresh installed native live cloud teardown and eight
  independent absence checks now pass on the narrow disposable single-node profile (#1559).
- **`platform`** v6.3.18 registers shared CE storage/runtime service with portable
  process locks and GCP ownership scope while keeping unqualified mutation unavailable.
  Terraform HA ownership observations now bind each of the three original node tokens,
  allowing initial absence and partial cleanup reads while rejecting foreign or ambiguous nodes.
  Initial operational placement handles global runtime rows without node information
  and rejects foreign runtime nodes before persisting the original binding.
- **`gcloud` / `terraform`** fix GCP destroy review by projecting exact nonsensitive
  disk/NIC fields and array counts instead of sensitive provider blocks. A preserved
  live saved-plan replay and fresh installed live typed Terraform teardown pass,
  with exact saved-plan apply, final empty destroy and independent absence (#1559).
- **`terraform`** v2.4.3 loads the isolated CE runner alongside existing CLI integration,
  preserving provider locks, saved-plan identity and deployment ownership.
- **`gitlab`** v1.5.2 shows issue identity, twelve-row lists, partial search coverage and complete guidance through shared presentation. Exact CLI commands share execution argument builders; expanded evidence preserves full output and stderr once, with automatic fallback for malformed results (#1694).
- **`gitlab`** v1.5.3 shows issue identity, twelve-row lists, partial search coverage and complete guidance through shared presentation. Exact CLI commands share execution argument builders; expanded evidence preserves full output and stderr once, with automatic fallback for malformed results (#1694).

- **`github`** v3.3.2 exposes repository, issue, PR, workflow and Actions summaries with twelve-row previews, complete evidence and exact typed CLI commands (#1691).

- **`platform`** v6.2.2 shows site identity, twelve-row network tables, exact plan hashes and artifacts, bootstrap scope and unavailable telemetry through shared presentation. Expanded views preserve complete safe evidence once; HTTP operations no longer imply executable CLI commands (#1688).

- **`aws`** v2.3.3 replaces collapsed Customer Edge summaries with complete domain evidence in expanded views, preserving literal guidance without repeating structured fields (#1679).

- **`azure`** v4.6.2 shows subscription identity, twelve-row resource previews, pagination and Customer Edge summaries through shared rendering; declares exact CLI argv and preserves output flags, tag filters, help cancellation and safe expanded evidence. CE status preserves unknown F5 health and unavailable Azure read coverage (#1677).
- **`aws`** v2.3.1 exposes caller identity, twelve-row lists, exact executable commands and guarded Customer Edge summaries through shared presentation. Preserve S3 prefixes, large sizes and object-key spaces; report malformed listings and failed help accurately. Requires xcsh 23.8.0 or newer (#1672).

- **`salesforce`** v2.3.16 returns exact safe executed CLI argv to the model, including failed attempts and pipeline discovery, while withholding sensitive invocations and keeping shared human output concise (#1656).

- **`salesforce`** v2.3.14 — show connection status, schema catalog counts and filtering guidance, fiscal-year bookings with explicit unknown currency, and actionable anomaly explanations in the default shared-renderer output.

- **`salesforce`** v2.3.13: preserve exact lifecycle aggregate amounts without inventing currency; use safe typed org status and human-owned authentication guidance.

- **`salesforce`** v2.3.12 delegates all six tools to shared runtime rendering, preserves full fields and twelve-row previews, and uses runtime command wrapping and progress cleanup (#1618).

- **`salesforce`** v2.3.11 refreshes the animated Pipeline spinner throughout execution and stops the session timer on completion (#1577).

- **`salesforce`** v2.3.10 uses plain missing-cell dashes and explicit empty report-breakdown labels (#1575).

- **`salesforce`** v2.3.9 groups Pipeline currency once, uses natural empty outcomes, and places missing-value legends beside their tables (#1573).

- **`salesforce`** v2.3.8 animates Pipeline progress using the active host spinner frames (#1571).

- **`salesforce`** v2.3.7 shows one concise Pipeline progress status and readable deal, renewal and monthly distribution tables, with complete evidence retained in expansion (#1569).

- **`salesforce`** v2.3.6 keeps result tables, scope and consequential states concise, with live host symbols, quiet missing cells and complete literal evidence in expansion (#1567).

- **`gcloud`** v1.6.2 shows configuration identity, twelve-row lists and CE readiness summaries through shared rendering. Exact command argv retains JSON projections; authentication failures preserve corrective guidance. Requires xcsh 23.8.0 (#1684).

- Add GCP CE project identity, exact F5 image discovery, cloud inventory and hashed
  readiness planning to the Google Cloud plugin, with topology, sizing and engine
  validation. Lifecycle mutation remains unavailable pending qualified GCP API
  mappings and shared Platform/Terraform integration (#1559).

- **`salesforce`** v2.3.5 renders formatted Describe, Org and Pipeline evidence as Markdown in expanded
  views, preserving literal commands, arbitrary CLI output and complete metadata. Requires xcsh 23.5.1
  (#1557).

- **`salesforce`** v2.3.4 resolves authenticated identity before optional report discovery, preventing
  profile collection deadlines from discarding a valid connection. Pipeline reports discover and cache
  schema and territory scope on demand for the verified org. Requires xcsh 23.5.1 (#1555).

- **`salesforce`** v2.3.3 uses native terminal, query, metadata, connection and reference icons from the
  active xcsh theme. All six tools use concise contextual layouts with one runnable command, retained
  scope, currency, warnings and omission details, and complete expanded evidence. Requires xcsh 23.5.1
  (#1551).

- **`salesforce`** v2.3.2 makes generated CLI commands directly copyable and runnable, including required
  arguments and shell-safe quoting. Explicit continuations preserve exact argv across narrow terminal
  views; pipeline source queries are runnable on expansion. Requires xcsh 23.5.1 (#1549).

- **`salesforce`** v2.3.1 refines all six tool presentations: readable command and SOQL context once,
  precision-preserving query metrics and prioritized records, compact schema capabilities, explicit org
  identity evidence, ordered CLI help, and fiscal/team-first currency-separated pipeline summaries.
  Complete arguments, metadata, records, logs and source evidence remain expandable. Requires xcsh
  23.5.1 (#1547).

- **`docs-tools`** v1.3.0 uses the shared themed command and skill surfaces, qualified with shipped content.
  Requires xcsh 23.5.1 (#1537).

- **`sales-engineer`** v1.2.0 uses the shared themed command and skill surfaces, qualified with shipped
  content. Requires xcsh 23.5.1 (#1537).

- **`docs-pipeline`** v1.2.0 uses the shared themed command and skill surfaces, qualified with shipped
  content. Requires xcsh 23.5.1 (#1537).

- **`brand`** v1.2.0 uses the shared themed command and skill surfaces, qualified with shipped content.
  Requires xcsh 23.5.1 (#1537).

- **`meddpicc`** v7.8.0 uses the shared themed command and skill surfaces, qualified with shipped content.
  Requires xcsh 23.5.1 (#1537).

- **`devcontainer`** v1.4.0 uses the shared themed lifecycle surfaces with consistent setup and unavailable-
  host output. Requires xcsh 23.5.1 (#1537).

- **`platform`** v6.2.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`osint-framework`** v1.2.0 uses the shared themed command and skill surfaces, qualified with shipped
  content. Requires xcsh 23.5.1 (#1537).

- **`firecrawl`** v1.4.0 uses the shared themed lifecycle surfaces with consistent setup and unavailable-host
  output. Requires xcsh 23.5.1 (#1537).

- **`salesforce`** v2.3.0 reuses shared conversion, tables, and command formatting while preserving scoped
  pipeline and currency logic. Requires xcsh 23.5.1 (#1537).

- **`cloudstatus`** v1.9.0 uses the shared themed advisory surface, qualified with actual advisory matching.
  Requires xcsh 23.5.1 (#1537).

- **`azure`** v4.6.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`aws`** v2.3.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`kvm`** v3.2.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`gcloud`** v1.5.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`gitlab`** v1.5.0 adds shared scoped result profiles and reports unavailable or partial search evidence
  truthfully. Requires xcsh 23.5.1 (#1537).

- **`github`** v3.3.0 adds shared scoped result profiles, structured search records, and complete displayed
  command output. Requires xcsh 23.5.1 (#1537).

- **`herdr`** v1.3.0 uses the shared themed lifecycle surfaces with consistent setup and unavailable-host
  output. Requires xcsh 23.5.1 (#1537).

- **`asm-migration`** v2.3.0 adds shared scoped result profiles, readable collections, and complete expanded
  data. Requires xcsh 23.5.1 (#1537).

- **`terraform`** v2.3.0 uses the shared themed lifecycle surfaces with consistent setup and unavailable-host
  output. Requires xcsh 23.5.1 (#1537).

- **`xorg`** v1.3.0 adds shared scoped result profiles, readable collections, and complete expanded data.
  Requires xcsh 23.5.1 (#1537).

- **`zoom`** v1.3.0 adds shared host result profiles and readable command messages, including explicit failure
  warnings. Requires xcsh 23.5.1 (#1537).

- **`ghostty`** v1.2.0 uses the shared themed lifecycle surfaces with consistent setup and unavailable-host
  output. Requires xcsh 23.5.1 (#1537).

- **`salesforce`** v2.2.0 completes the six-tool pilot: account-evidence query guidance, complete expanded schema/CLI/report data, scoped and aligned tables, explicit zeros and unavailable states, selected-org fiscal periods, progress/cancellation, and strict synthetic registration/TUI acceptance (#1533).

- **`ghostty`** v1.1.2 preserves package-manager launcher invocation paths, allowing existing Snap Ghostty installations to verify correctly (#1531).

- **`ghostty`** v1.1.1 derives integration and setup receipt identity from its shipped package version, fixing released-version setup rejection (#1529).

- **`docs-tools`** v1.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`sales-engineer`** v1.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`docs-pipeline`** v1.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`brand`** v1.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`meddpicc`** v7.7.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`devcontainer`** v1.3.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`platform`** v6.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`osint-framework`** v1.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`firecrawl`** v1.3.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`salesforce`** v2.1.0 adds immediate aggregate values, aligned pipeline tables, readable errors and exact command previews; pipeline identity falls back to the authenticated context. Requires xcsh 23.4.1 (#1524, #1525).

- **`cloudstatus`** v1.8.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`azure`** v4.5.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`aws`** v2.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`kvm`** v3.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`gcloud`** v1.4.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`gitlab`** v1.4.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`github`** v3.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`herdr`** v1.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`asm-migration`** v2.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`terraform`** v2.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`xorg`** v1.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`zoom`** v1.2.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`ghostty`** v1.1.0 inherits xcsh's shared presentation and themed lifecycle output; requires xcsh 23.4.1 (#1524).

- **`osint-framework`** bumped to v1.0.11

- **`meddpicc`** bumped to v7.6.4

- **`docs-tools`** bumped to v1.1.9

- **`docs-pipeline`** bumped to v1.0.9

- **`brand`** bumped to v1.0.9

- **`salesforce`** bumped to v2.0.5

- **`platform`** bumped to v6.0.5

- **`kvm`** bumped to v3.0.5

- **`github`** bumped to v3.1.5

- **`firecrawl`** bumped to v1.2.5

- **`devcontainer`** bumped to v1.2.5

- **`cloudstatus`** bumped to v1.7.5

- **`azure`** bumped to v4.4.4

- **`aws`** bumped to v2.1.4

- **`meddpicc`** v7.6.1 adds overview and command help to the CLI.
  Use `--help`, `-h`, or `help`, or request help for one command.
  Invalid and mixed help requests fail before inputs are read or outputs
  are written. Empty invocation remains an error (#1477).

- **`zoom`** v1.1.11 preserves the accepted Linux 720p terminal-camera
  profile and verifies Zoom HD on joins and video activation.

- **`salesforce`** v2.0.1 — review and execute the configured Salesforce My Domain login URL. Setup normalizes Lightning domains, honors `SF_ORG_INSTANCE_URL` and CLI configuration, and requires fresh review when the login URL changes.
- **`zoom`** v1.1.10 enables and verifies the virtual camera on every
  matching meeting join, including an already-joined meeting with video off.

- **`zoom`** v1.1.9 stops the previous camera producer before checking
  whether its owned loopback needs recovery.

- **`zoom`** bumped to v1.1.8

- **`zoom`** v1.1.8 captures the verified existing Xorg session without
  requiring a competing systemd worker for its display.

- **`zoom`** bumped to v1.1.7

- **`zoom`** v1.1.7 recovers an unformatted owned camera only when no other
  loopback or opener exists, and waits for producer readiness before rollback.

- **`zoom`** bumped to v1.1.6

- **`salesforce`** v2.0.0 — reuse a working host CLI before browser sign-in. Setup uses the shared xcsh host/software API, Homebrew on macOS without sudo, and verified per-user official archives on Linux. Requires xcsh 22.4.6 or later. Removes legacy profile/platform detection and npm/Scoop fallbacks.

- **`zoom`** v1.1.6 reads the isolated display from the Xorg environment for
  readiness and keeps successful setup reruns unchanged.

- **`zoom`** bumped to v1.1.5

- **`meddpicc`** v7.6.0 allows authorized real account data in installed
  qualification, update, review, Salesforce, JSON, Markdown, and workbook
  flows without an extra mode, policy gate, alias substitution, or redaction.
  Committed and public examples remain synthetic (#1438).

- **`zoom`** v1.1.1 resolves Xorg and Herdr from the marketplace-managed
  user-local executable directory, so terminal setup works when a normal
  desktop shell does not inherit `~/.local/bin` (#1443).

- **`zoom`** v1.1.0 replaces the static virtual-camera test card with an
  isolated 1920x1080 Ghostty, Herdr, and xcsh capture, pins Zoom Workplace
  7.2.1.5760 by digest, adds transactional provenance and readiness checks,
  and refuses physical-camera fallback (#1441).

- **`ghostty`** v1.0.4 replaces the malformed Kitty graphics fixture with a
  visible high-contrast RGB checkerboard and requires Ghostty's image
  acknowledgement before the published terminal-capability UAT can pass
  (#1426).

- **`ghostty`** v1.0.3 aligns the Linux/Xorg terminal with the MacBook demo
  view by recommending 13-point text and a borderless Ghostty window while
  preserving explicit user configuration and stable reruns (#1434).

- **`herdr`** v1.1.5 pins the marketplace installer to immutable Herdr 0.19.2
  release URLs and published SHA-256 digests for every supported platform,
  eliminating mutable `latest` manifest drift (#1439).

- **`xorg`** bumped to v1.1.9

- **`ghostty`** v1.0.2 republishes the unchanged terminal setup and UAT payload
  against the corrected, discoverable Herdr dependency (#1422).

- **`herdr`** v1.1.3 declares its integration entrypoint in the canonical plugin
  manifest so installed xcsh sessions load the setup plan and can install and
  verify the published Herdr executable (#1422).

- **`ghostty`** v1.0.1 is the immutable post-failure UAT candidate for the
  corrected xcsh marketplace-extension reload path. Its verified terminal setup
  payload is unchanged from v1.0.0.

- **`ghostty`** v1.0.0 adds a verified Ubuntu 24.04 installation and curated,
  advisory terminal setup for Xorg and Herdr. It preserves compatible installs,
  validates published package digests, respects recursive user configuration and
  deletions, records redacted owner-only provenance, revalidates readiness, and
  ships a real-PTY UAT harness plus a terminal-capability fixture (#1418).

- **`xorg`** v1.1.8 aligns the virtual camera with the existing managed-display
  default of 1920x1080. Camera setup explicitly configures and produces YU12
  Full HD output, and readiness rejects the former 1280x720 format (#1416).

- **`xorg`** v1.1.7 detects a wedged controller-owned virtual camera and safely
  reloads v4l2loopback only when `/dev/video10` is unused and is the sole
  loopback device, then settles udev before restarting the producer (#1414).

- **`xorg`** v1.1.6 primes a fresh v4l2loopback output before starting the
  virtual-camera producer, requires stable service readiness, and leaves a
  healthy current-version console worker running during repeated setup (#1412).

- **`xorg`** v1.1.5 reclaims an orphaned controller-owned `console` worker
  before enabling or restarting its user service. Setup preserves the configured
  display and session identity, leaves unrelated sessions untouched, and waits for
  the replacement worker before provisioning virtual media (#1410).

- **`xorg`** v1.1.4 unconditionally restarts the `console` worker after launcher
  installation, replacing stale workers before virtual-media provisioning. It retains
  the v1.1.3 readiness check and publishes the console `DISPLAY` and `XAUTHORITY` to the
  user systemd activation environment so D-Bus-activated applications can open
  the owned display after stopped-session recovery (#1406).

- **`kvm`** v3.0.4 runs readiness probes with the active session's `XCSH_*`
  context while excluding unrelated environment values. It keeps current-schema
  ownership, LAN, plan, and acceptance
  receipts valid across controller patch upgrades; requires explicit
  reconciliation when an owned local CE outlives its XC site; restricts recovery
  replacements to the owned CE bootstrap resources; and retries only bounded,
  read-only XC failures. New deployments use the explicit application namespace
  or active `XCSH_NAMESPACE`, with no tenant-specific default or stale-receipt
  migration, and permission failures include actionable context guidance.
  Receipt schema remains the compatibility boundary;
  controller version remains provenance (#1402).

- **`kvm`** v3.0.1 places the private origin pool and advertised HTTP-LB in the
  selected application namespace (`multi-cloud-networking` by default), while
  the Secure Mesh site and platform-managed objects remain in `system` (#1399).
  The selected namespace is persisted, substituted into Terraform, and checked
  during ownership, status, and teardown.

- **`xorg`** v1.1.2 makes lifecycle probes and post-setup verification invoke
  the installed absolute launcher, so non-login shells do not depend on
  `~/.local/bin` being present in `PATH`; accessibility setup and readiness
  checks also target the invoking user's canonical session bus instead of
  inheriting stale or incomplete desktop-shell state (#1396).

- **`xorg`** v1.1.1 rebuilds an incomplete managed Python environment with
  Ubuntu's system interpreter so stale Anaconda symlinks cannot survive setup (#1394).

- **`platform`** v6.0.1 reads active-context settings from each native tool
  execution rather than from the registration API; capability, site, and
  bootstrap tools now follow context switches and explicit environment precedence
  in fresh xcsh sessions (#1389).

- **`platform`** v6.0.0 replaces the retired external KVM maurice prerequisite
  with the verified Site-UID image-resolution contract from immutable API v7.0.9
  (#1389). This removes the public `kvmImagePrerequisite` field in favor of
  `kvmImageResolution`; KVM v2.0.2 is unchanged.

- **`platform`** v5.1.2 routes missing-credential setup through xcsh's native,
  masked context wizard instead of presenting an empty confirmation plan (#1387).

- **`github`** v3.1.1 — updates the standalone and installed-cache UAT gate to
  verify argv-only execution, typed lifecycle stages, advisory overrides,
  headless mutations, profile collection, and cache loading without obsolete
  blocking-policy assertions or a Git checkout requirement.

- **`kvm`** v2.0.2 — declares the Platform runtime dependency so fresh installs
  defer KVM setup until Platform is authenticated instead of launching the
  controller prematurely and reporting a generic install-step failure.

- **`sales-engineer`** bumped to v1.0.15

- **`cloudstatus`** v1.7.0 — replaces the session-wide Regional Edge blocker with
  exact-capability, request-scoped advisories that never replace requested tool results (#1372).

- **`github`** v3.0.0 — replaces the blocking monolithic lifecycle with independent typed stages,
  argv-only Git and GitHub operations, normalized evidence, and non-blocking governance advisories
  (#1372).

- **`herdr`** v1.1.2 distinguishes the downloaded Windows archive checksum
  from the installed executable checksum and makes the native Windows
  idempotence smoke observe PowerShell's information stream (#1371).

- **`cloudstatus`** v1.6.2 — runs the Regional Edge collector on Python 3.9 and
  later, resolves multiple live region scopes, keeps map output below xcsh's
  result limit, scopes its guard to one request, and atomically hydrates the map
  tool from a successful correlated collector result without model copying or
  invented coordinates (#1370).

- **`xorg`** v1.0.9 — creates the managed Python runtime with Ubuntu's system
  interpreter and launches workers from that runtime, even when another Python
  distribution appears first on the invoking user's `PATH` (#1368).

- **`xorg`** v1.0.8 — restricts setup permission changes to Xorg-owned user
  services so unrelated masked units cannot block clean-host prerequisite installation (#1366).

- **`xorg`** v1.0.7 — keeps the reviewed prerequisite installer within xcsh's
  supported integration timeout contract so published clean-host setup can load and run (#1364).

- **`xorg`** v1.0.6 — makes reviewed setup self-contained on clean Ubuntu 24.04:
  provisions an owned Xvfb desktop when no accessible console exists, installs and
  verifies packages, fonts, accessibility, Piper assets, PipeWire virtual audio,
  the `xcsh Camera`, user services, and conditional NVIDIA VirtualGL/EGL support
  with idempotent recovery and explicit readiness results (#1362).

- **`xorg`** v1.0.5 — restarts every active configured session worker during
  reviewed setup and reports per-session runtime readiness, preventing stale
  workers from masking incomplete audio stimulus results.

- **`xorg`** v1.0.4 — keeps manifest, extension, and `xorgctl` runtime versions
  synchronized so reviewed setup can bootstrap every published upgrade.

- **`xorg`** v1.0.3 — runs setup from the newly installed plugin payload so an
  older `xorgctl` can bootstrap the replacement instead of rejecting its version.

- **`zoom`** v1.0.5 — requires an eight-second, complete speech result from Xorg so
  receiver verification cannot pass on clipped audio (#1354).

- **`xorg`** v1.0.2 — measures synthesized WAV duration in memory, rejects a
  clipping playback bound, and speaks one concise token without retaining media (#1354).

- **`zoom`** v1.0.4 — selects and verifies the xcsh virtual microphone, session
  speaker, and Original Sound for Musicians before bounded audio stimuli (#1354).

- **`zoom`** v1.0.3 — restores the active Meeting window before stopping a share when
  Zoom exposes only its home window, and keeps direct `/zoom` output concise (#1354).

- **`zoom`** v1.0.2 — makes `/zoom` a direct deterministic command, scopes awareness to
  the active meeting process, retries bounded accessibility snapshots, isolates share overlays,
  verifies musician mode for virtual audio, and stops sharing after the Meeting window unmaps
  ([#1354](https://github.com/f5-sales-demo/marketplace/issues/1354)).

- **`zoom`** v1.0.1 — adds verified invitation-link joins, idempotent meeting identity,
  semantic audio/video/hand/reaction/share controls, virtual audio stimuli, and persistent
  AT-SPI/EWMH awareness while keeping all Zoom behavior outside the Xorg substrate (#1352).

- **`xorg`** v1.0.1 — provides the generic Ubuntu 24.04 JSON/process substrate,
  deterministic setup readiness, bounded AT-SPI observation, virtual media, browser sharing,
  screenshots, recording, VNC, GPU probes, cancellation, and supervised recovery (#1352).

- **`kvm`** v2.0.1 — requires xcsh v21.39.1 for install-scoped, idempotent setup and
  preserves the v2 controller contract introduced in v2.0.0 (#1380).

- **`salesforce`** v1.4.0 — requires xcsh v21.31.0 and uses the canonical person profile API
  for profile reads and collector registration. Legacy loader and direct-file fallbacks are removed
  ([#1336](https://github.com/f5-sales-demo/marketplace/issues/1336)).

- **`gitlab`** bumped to v1.3.4

- **`github`** v2.1.1 — loads tool schemas exclusively from xcsh's host-provided TypeBox API, so
  clean marketplace-cache installs no longer depend on an absent plugin-local `node_modules` tree
  ([#1349](https://github.com/f5-sales-demo/marketplace/issues/1349)).

- **`gcloud`** bumped to v1.3.4

- **`azure`** v4.3.3 — reads the provider-neutral Customer Edge automation contract from the
  renamed Multi-Cloud Networking Pages endpoint
  ([#1342](https://github.com/f5-sales-demo/marketplace/issues/1342)).

- **`platform`** v5.1.1 removes the discontinued `F5XC_*` environment contract and
  resolves `XCSH_*` credentials from the active xcsh context for readiness and
  Secure Mesh Site v2 tools (#1378).

- **`aws`** v2.0.2 — reads the provider-neutral Customer Edge automation contract from the
  renamed Multi-Cloud Networking Pages endpoint
  ([#1342](https://github.com/f5-sales-demo/marketplace/issues/1342)).

- **`azure`** v4.3.1 — preserves all-or-nothing privacy for `azure_ce_inventory` failures while
  returning allowlisted collector-stage and error-category diagnostics for setup, Resource Graph,
  VM runtime, Activity Log, envelope serialization, and artifact persistence boundaries. Caller
  identity validation is now explicit, and omitted versus empty platform evidence remains distinct
  ([#1317](https://github.com/f5-sales-demo/marketplace/issues/1317)).

- **`azure`** v4.3.0 — adds a deterministic, read-only `azure_ce_inventory` workflow for existing
  Customer Edge resources. It paginates typed Resource Graph discovery, collects privacy-safe VM
  runtime and bounded Activity Log evidence, correlates optional platform sites by hashed MAC or
  hostname evidence, keeps control-plane dimensions independent, and saves a canonical digest-bound
  artifact. CE routing now distinguishes inventory from deployment intent; inventory uses only
  `az_account_show` followed by the composite inventory tool and never generic execution, web
  research, deployment discovery/planning, or mutation
  ([#1309](https://github.com/f5-sales-demo/marketplace/issues/1309)).

- **`azure`** v4.2.0 — adds the typed, read-only `az_activity_log_list` evidence primitive with a
  retention-safe relative 89-day default, bounded scope and event inputs, deterministic UTC
  coverage and normalization, conservative create/modify/unknown attribution, identity-kind
  classification, and allowlisted privacy-preserving output. Customer Edge attribution now uses
  this primitive instead of generic Azure CLI execution or absolute retention-boundary dates;
  caller provenance is explicitly not an ownership claim
  ([#1308](https://github.com/f5-sales-demo/marketplace/issues/1308)).

- **`azure`** v4.1.0 — adds a typed, read-only Azure Resource Graph query tool with strict KQL and
  JMESPath separation, validated paging and subscription scope, structured partial and failure
  outcomes, dynamic-install suppression, and explicit setup confirmation for the required extension
  ([#1307](https://github.com/f5-sales-demo/marketplace/issues/1307)).

- **`azure`** v4.0.0 — decouples VM runtime-state inventory from public endpoint disclosure.
  `az_vm_list` now includes power state by default while omitting public IP and FQDN fields from
  both result channels. This is a clean breaking change: replace `show_details: true` used for state
  with the default or `include_power_state: true`, and add `include_network_identifiers: true` only
  when the user explicitly requests public endpoints. No legacy alias is provided
  ([#1306](https://github.com/f5-sales-demo/marketplace/issues/1306)).

- **`asm-migration`** v2.1.1 — migration tools coexist with Salesforce, research, and project work. Remove ASM prompt replacement, tool filtering, restrictive command guidance, and the unused Platform dependency. Apply and cleanup use the receipt plan digest under normal xcsh authorization without confirmation phrases; native artifact, ownership, drift, and credential protections remain.

- **`asm-migration`** v2.0.5 — updates the development-only `bun-types`
  dependency to v1.4.0.

- **`github`** v2.0.3 — preflights Git and authenticated GitHub CLI availability
  before mutation, and safely verifies and removes task worktrees and branches
  after merge while preserving unrelated resources.

- **`asm-migration`** v2.0.4 — emits a single XC-compatible query-parameter
  predicate containing bounded RE2 complement expressions, preserving absent
  parameters while rejecting values outside configured integer ranges
  ([#1275](https://github.com/f5-sales-demo/marketplace/issues/1275)).

- **`asm-migration`** v2.0.3 — emits XC-compatible RE2 parameter-range
  predicates without lookahead while preserving presence semantics. Config
  packs generated by earlier versions must be reconverted ([#1273](https://github.com/f5-sales-demo/marketplace/issues/1273)).

- **`asm-migration`** v2.0.2 — makes the acceptance prompts Ubuntu-portable, documents the official install command, and accurately describes guarded live deployment.

- **`asm-migration`** v2.0.1 — imports the latest published enriched API
  contract and emits the required neutral `waf_action: { none: {} }` for
  ordinary service-policy rules while preserving bypass and signature-control
  variants ([#1269](https://github.com/f5-sales-demo/marketplace/issues/1269)).

- **`asm-migration`** v2.0.0 — adds a receipt-backed XC deployment lifecycle with deterministic planning, ownership and namespace guards, digest-bound apply/cleanup confirmations, TOCTOU checks, rollback, drift-aware verification, and idempotent cleanup. Credentials remain environment-only and conversion still emits exactly four files ([#1257](https://github.com/f5-sales-demo/marketplace/issues/1257)).

- **`asm-migration`** v1.0.1 — hardens slash-command and natural-language
  routing so missing inputs are never guessed and native validation/conversion
  is the sole execution path. Native results now include policy mode,
  unsupported features, contract identity, resource counts, filenames,
  warnings, and deployment-review guidance, with stable macOS symlink advice
  ([#1255](https://github.com/f5-sales-demo/marketplace/issues/1255)).

- **`cloudstatus`** v1.5.2 — adds an xcsh JSONL prompt-trace acceptance matrix
  for Regional Edge routing. It verifies one registry collector, visual-only
  single-map rendering, factual non-rendering, ordering, and prohibited-tool
  behavior against both hermetic and authenticated local runs ([#1192](https://github.com/f5-sales-demo/marketplace/issues/1192)).

- **`herdr`** v1.1.1 installs the fork's current stable release with immutable
  URLs, verified checksums, atomic activation, owner-only receipts, and native
  installation/context/runtime health. It also vendors the complete current
  F5 fork skill and adds Linux, macOS, and Windows setup qualification (#1371).

- **`azure`** v2.0.1 — makes current official F5 and Microsoft research plus live Azure
  Marketplace enumeration a mandatory Customer Edge gate. Natural-language CE paraphrases receive
  deterministic runtime routing, discovery no longer requires guessed image or VM identifiers, and
  synthesized prompt traces verify research and tool order through xcsh. Numeric tool schemas are
  also compatible with Gemini providers ([#1176](https://github.com/f5-sales-demo/marketplace/issues/1176)).

- **`azure`** v2.0.0 and **`platform`** v4.0.0 — add deterministic F5 Distributed Cloud
  Customer Edge administration for Azure Secure Mesh Site v2. The release adds live
  subscription-aware discovery, immutable plan/apply and resume, lifecycle and diagnostics,
  one-use opaque bootstrap checkout, cross-plane status evidence, and the `azure-ce` skill. It
  removes legacy Azure VNet Site, Fleet, and shared registration-token routes without compatibility
  shims ([#1174](https://github.com/f5-sales-demo/marketplace/issues/1174)).

- **`cloudstatus`** v1.5.1 — makes `cloudstatus:location` the sole registry-only
  workflow for every F5 Distributed Cloud Regional Edge request. It adds compact
  `cloudstatus.locations/v1` map output, direct parent-session collection, and
  routing guards against delegated or ad hoc location research ([#1170](https://github.com/f5-sales-demo/marketplace/issues/1170)).

- **`cloudstatus`** v1.5.0 — adds request-scoped `locations [query]` discovery, current
  provenance-normalized `MapLocationV1` evidence, live representative metro research, and one-call
  parent-session `render_map` visualization. It requires xcsh 20.19.0 or later and ships no
  gazetteer, coordinate table, address inventory, topology snapshot, or durable location cache
  ([#1166](https://github.com/f5-sales-demo/marketplace/issues/1166)).

- **`cloudstatus`** v1.4.0 — adds xcsh-native live Internet and F5 network intelligence for
  hostnames, addresses, prefixes, ASNs, routes, peers, IXPs, facilities, and bounded path
  diagnostics. The release resolves current topology from Statuspage, PeeringDB, RIPEstat, and
  RDAP; distinguishes observed facts from correlation and inference; keeps partial-source results;
  and removes the prototype cached facility matrix, fixed live totals, and exact-location claims
  ([#1142](https://github.com/f5-sales-demo/marketplace/issues/1142)).

- **`meddpicc`** v7.5.8 — lets Bun flush piped JSON output before the process exits,
  preventing truncated MEDDPICC command results in non-interactive workflows.

- **`docs-tools`** v1.1.5 — publishes the deterministic namespacing metadata introduced by
  #1111 as an installable plugin version.

- **`sales-engineer`** v1.0.10 — publishes the deterministic namespacing metadata introduced by
  #1111 as an installable plugin version.

- **`docs-pipeline`** v1.0.5 — publishes the deterministic namespacing metadata introduced by
  #1111 as an installable plugin version.

- **`brand`** v1.0.5 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`meddpicc`** v7.5.7 — publishes the deterministic namespacing metadata introduced by #1111 as
  an installable plugin version.

- **`devcontainer`** v1.1.12 — publishes the deterministic namespacing metadata introduced by
  #1111 as an installable plugin version.

- **`platform`** v3.1.6 — publishes the deterministic namespacing metadata introduced by #1111 as
  an installable plugin version.

- **`osint-framework`** v1.0.7 — publishes the deterministic namespacing metadata introduced by
  #1111 as an installable plugin version.

- **`firecrawl`** v1.1.3 — publishes the deterministic namespacing metadata introduced by #1111 as
  an installable plugin version.

- **`salesforce`** v1.3.12 — publishes the deterministic namespacing metadata introduced by #1111
  as an installable plugin version.

- **`cloudstatus`** v1.3.3 — publishes the deterministic namespacing metadata introduced by #1111
  as an installable plugin version.

- **`azure`** v1.2.7 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`aws`** v1.2.7 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`gcloud`** v1.2.7 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`gitlab`** v1.2.6 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`github`** v2.0.2 — publishes the deterministic namespacing metadata introduced by #1111 as an
  installable plugin version.

- **`herdr`** v1.0.2 — restores the byte-identical upstream skill and records its canonical
  `skill://herdr:herdr` integration URI outside the vendored file.

- **`github`** v2.0.1 — system prompt optimization aligning agent prompts, system prompt guidelines, and workflow skills with Anthropic 8-point system prompting standard.

- **`aws`** v1.2.6 — system prompt optimization aligning agent prompts, system prompt guidelines, and workflow skills with Anthropic 8-point system prompting standard.

- **`azure`** v1.2.6 — system prompt optimization aligning agent prompts, system prompt guidelines, and workflow skills with Anthropic 8-point system prompting standard.

- **`sales-engineer`** bumped to v1.0.9

- **`devcontainer`** bumped to v1.1.11

- **`sales-engineer`** v1.0.8 — command headings and report templates now use explicit,
  lintable Markdown structure.

- **`meddpicc`** v7.5.6 — deal workflow commands now include explicit top-level headings.

- **`github`** v1.2.5 — CLI prompts, response templates, and authentication guidance now
  use explicit headings, fence languages, and aligned tables.

- **`github-ops`** v2.3.3 — lifecycle shell examples and delegation templates now carry
  accurate fence languages, and duplicate headings are disambiguated.

- **`firecrawl`** v1.1.2 — command, report, and delegation examples now use explicit
  Markdown fence languages and repository-standard site terminology.

- **`docs-tools`** v1.1.4 — review commands and report examples now have explicit headings
  and appropriately typed fences.

- **`docs-pipeline`** v1.0.4 — pipeline commands now have explicit top-level headings and
  consistently aligned Markdown tables.

- **`cloudstatus`** v1.3.2 — command examples, status reports, and delegation templates now
  declare their Markdown fence languages.

- **`brand`** v1.0.4 — review templates and visual examples now use explicit Markdown,
  Mermaid, and plain-text fence languages.

- **`meddpicc`** v7.5.5 — CLI parsing and validation now derive from one command declaration,
  rejecting stray positional arguments and exposing every declared option as named parsed input
  ([#946](https://github.com/f5-sales-demo/marketplace/issues/946)).

- **`salesforce`** v1.3.11 — CLI prompts and SOQL examples now have meaningful headings
  and explicit fence languages.

- **`salesforce-legacy`** v1.0.4 — command headings and response templates now use explicit
  Markdown structure.

- **`platform`** v3.1.5 — console automation pseudocode, result reports, and command prompts
  now use explicit headings and fence languages.

- **`osint-framework`** v1.0.6 — delegation, query, formula, and path examples now declare
  their plain-text fence language.

- **`meddpicc`** v7.5.4 replaces identity-shaped fixtures with reserved role aliases, requires
  sanitized synthetic inputs and access-controlled artifact storage, and correctly decodes XML
  entities split across Excel shared-string runs.

- **`devcontainer`** v1.1.10 — agent examples now use explicit fence languages, malformed
  nested fences and duplicate protocol headings are repaired, and tool guidance is spell-clean.

- **`herdr`** v1.0.1 — freshness verification follows the transferred upstream repository and
  relocated skill path while preserving the byte-identical vendored skill.

- Pinned every GitHub Actions dependency that remained on a mutable major-version tag, disabled
  persisted checkout credentials, and limited release write permission to the release job
  ([#1021](https://github.com/f5-sales-demo/marketplace/issues/1021)).

- **`github-ops`** polling tests now replace retry waits with a deterministic test-local sleep,
  preserving the `Retry-After` contract without depending on workstation timing
  ([#1024](https://github.com/f5-sales-demo/marketplace/issues/1024)).

- **`github`** v1.2.3 — `gh_exec` now returns stderr from successful commands when stdout is empty,
  so commands such as `gh auth status` expose their result to the calling model. Successful commands
  that emit both streams continue to prefer stdout, and the existing output limit applies to either
  selected stream ([#1010](https://github.com/f5-sales-demo/marketplace/issues/1010)).

- **`salesforce`** v1.3.8 — runtime manifests and the lockfile now require xcsh 20.2.7,
  pi-utils 20.2.7, Anthropic 0.115.0, ACP 1.3.0, and Google GenAI 2.15.0. The plugin
  runner detects and repairs stale physical dependency links from frozen lockfiles before tests and
  batches its sanitised-PATH setup instead of spawning one link process per executable.

- Plugin verification now requires a frozen lockfile for every Bun-tested plugin, disables
  Puppeteer browser downloads, stops immediately when dependency installation fails, and
  runs on current Bun 1.3.14. **`meddpicc`** v7.5.1 now declares its engine workspace and
  freezes that test graph in a repository lockfile
  ([#1012](https://github.com/f5-sales-demo/marketplace/issues/1012)).

- **`meddpicc`** v7.5.0 — French, Spanish, German, Brazilian Portuguese, Korean,
  Simplified Chinese, Traditional Chinese, Italian, Hindi, and Thai complete the
  left-to-right workbook locale set.
  - Every catalogue explicitly covers the same 199 workbook-owned sources as Japanese,
    including the seven agreed English sentiment and rating identities, preserved product names,
    and natural-language boolean labels, with the full-source freshness stamp and reverse-mapping
    collision guards intact.
  - Locale-specific column widths and row-height scales accommodate longer Latin,
    Devanagari, Thai, Korean, and Chinese text without changing the workbook grid.
  - Each locale is verified through planning, formulas, conditional formatting,
    serialization, and read-back under an English process locale; the workbook's own
    `MeddpiccLocale` property remains the only authority during reading.

- **`meddpicc`** v7.4.0 — Japanese is now a shipped workbook locale. `generate --locale ja`
  translates the tab, labels, schema guidance, dropdowns, formulas, conditional formatting, notes,
  and completion statuses while leaving deal-owned values untouched.
  - The catalogue covers all 199 workbook-owned source strings, carries a full SHA-256 freshness
    stamp, and is refused when a required source is missing, stale, empty, ambiguous, or outside the
    documented sizing bounds.
  - One loaded locale context drives planning and serialization. Japanese enum and boolean values
    read back from either their canonical, English, or translated forms, and the workbook records
    `MeddpiccLocale` so reading never depends on the machine's ambient language.
  - Japanese column-width and row-height overrides preserve the grid while accommodating CJK text.
    The real-Excel UAT verifies all thirteen completion formulas, localized dropdowns and formatting,
    autofit sizing, notes, edits, overflow refusal, and the partly-qualified deal in both English and
    Japanese; the six Japanese captures show no clipped or stranded text.

- **`meddpicc`** v7.3.0 — a workbook now records the words it put in its label cells, so a revised
  translation is no longer reported as rows having moved.

  `MeddpiccFingerprint` covers the deal's identity and the input-cell layout, and deliberately not the
  displayed text: a workbook on someone's desk has to survive an edit to the JSON that moves no cell.
  Revising a label moves no cell either. So the stamp matched to the character while every label
  anchor read different words, and the only conclusion available was the wrong one — measured on the
  example deal, 115 revised strings produced five rejections all announcing that the rows had moved
  and that no cell could be trusted. Nothing had moved, and the sheet in front of the reader looked
  untouched.

  The new `MeddpiccAnchorText` property is a hash of exactly the strings the reader compares, which is
  what makes the three cases exhaustive — if it differs then some anchor differs, so there is no
  fourth case where it disagrees and the workbook still reads back. An anchor failure now says which
  happened:
  - **the hash matches** — the rows really have moved, and no cell can be trusted to be the one it was;
  - **the hash differs** — the labels were revised afterwards, so they can no longer confirm that the
    rows are where they were, whether or not anything moved as well. It does not claim the cells are
    still in place: the hash proves the two label sets differ and is silent on everything else, and a
    workbook can have both a revised translation and a locally tidied sheet;
  - **the property is absent** — the workbook predates the stamp and cannot answer. It names both
    possibilities and asserts neither, because the advice is the same either way and picking the wrong
    one sends somebody hunting for an edit they never made.

  Nothing is refused that was not refused before: an unchanged workbook still reads back, and the
  hash is only consulted once an anchor has already failed.

- **`salesforce`** v1.3.7 — replaces legacy account, opportunity, My Domain, and email fixtures with
  canonical Example values.

- **`salesforce-legacy`** v1.0.2 — uses the canonical `example-corp` My Domain prefix in setup
  documentation.

- **`osint-framework`** v1.0.3 — replaces legacy business-search examples with Example Corp.

- **`meddpicc`** v7.2.2 — replaces the legacy deal fixture with Example Corp and Example Partners.

- **`meddpicc`** v7.2.1 — a serialization contract for text the writer does not control. No behaviour
  change: every part of the generated workbook is byte-identical except `docProps/custom.xml`, which
  records the engine version, because no value in play today contains any of these characters. (The
  entry first claimed the whole file was byte-identical with the same sha256. That was measured before
  the version bump and stopped being true with it.)

  Three hazards, all silent, none of them an XML problem — Excel's own grammar is what breaks, so escaping
  the XML leaves the text intact and wrong.
  - **A comma in a dropdown value became two entries.** The inline list is a quoted, comma-joined string
    with no escape for a comma, so `Yes, please` offered `Yes` and a second entry beginning with a space — and the reverse map would
    then fail to recognise whichever a rep picked. Refused at build time, naming the value and the range;
    escaping is not an option, and backing the validation with a hidden range is a much larger change that
    buys nothing while no value needs it.
  - **A quote in a dropdown value ended the list early**, the whole list being one quoted string. Not
    refused, though: unlike a comma, a quote **is** representable by doubling. Verified in Excel — a list
    written `"He said ""yes"",No"` reads back as `He said "yes",No` and offers the two entries intended. My
    first version refused it, which review rightly called an avoidable outage the first time a translation
    used ordinary punctuation. The 255-character budget is measured on the escaped text, since that is what
    Excel receives and a value full of quotation marks costs twice what it looks like.
  - **A quote in a formula word closed its string early.** `He said "yes"` emitted `"He said "yes""` where
    Excel needs `"He said ""yes"""`, leaving Excel to parse the remainder as syntax. Now doubled — and
    **verified in Excel**, which evaluates the emitted formula to `He said "yes"` and echoes it back
    doubled, since only Excel can settle its own grammar.
  - The **255-character cap** on an inline list was already enforced and had **no test** — the other `255`
    assertions in that file are about the print header. Covered now, because CJK and Devanagari
    translations are what will push a list toward it.
  - **All four sinks share one helper.** A label reaches an Excel formula in four places, and the first
    version escaped one: review found a section label in an `INDEX/MATCH`, the compiled completion statuses,
    and the words the conditional formats compare. `excelString` is what they all call now.

  Latent today, in the same way #929 was: localisation (#925) is what makes it live, where 192
  model-authored strings per locale meet punctuation that is unremarkable in prose.

- **`salesforce`** v1.3.6 — the pipeline report is built from the org's discovered schema
  rather than one org's custom fields. Behaviour on an org that has those fields is unchanged;
  every other org gets a report instead of an empty one.

  The report named seven fields no Salesforce org is guaranteed to have — `FYB_Total_Price__c`,
  `Subscription_Renewal__c`, `Renewal__c`, `True_ACV__c`, `Upsell_ACV__c`,
  `Product_Segmentation__c`, `Use_Case_Category__c` — plus a specific territory field. Elsewhere
  those queries fail, the error is swallowed, and the empty result renders as an empty pipeline.
  "No renewals" and "could not look for renewals" are very different claims.
  - **Capability is decided before a query is built**, from the field catalog the context probe
    caches. `planPipelineQueries` is pure and covered by 13 cases; the generator selects and
    filters only on fields the plan names, so a query naming an absent field cannot be formed.
  - **Sections that cannot be built say so**, under a "Not Available For This Org" heading,
    naming the field that was missing.
  - **Adaptation is per field.** Line items survive a missing renewal filter; renewals survive on
    the flag alone, valued by the standard `Amount`; ACV fields are taken individually;
    classification degrades to `other` with no segmentation field. An undescribed org attempts
    everything as before, so a stale cache cannot downgrade a working report.
  - The context probe now describes `OpportunityLineItem` alongside `Opportunity`, and the fiscal
    year opens on a configured month instead of a hardcoded November.

  Measured against a real org, same quarter, before and after: net new 5 accounts / $1,484,038.01,
  renewals 3 / $1,807,244.10, 30 line items, 23 SKUs, FY26 — identical. Declaring stock
  capabilities against that same org: 3 queries, 0 failures, no custom field named, and still a
  populated report from `Opportunity.Amount`.

- **`meddpicc`** v7.2.0 — the locale is decided once, early, from every input. `generate` takes
  `--locale`. English output is unchanged, because English is still what everything resolves to.

  It used to be decided inside `workbookProperties`, which runs _after_ the sheet is laid out, and from
  one input: `metadata.locale`. So nothing in planning could know the locale, the refusal for an
  unsupported one arrived after all the layout work, and a rep whose machine is in Japanese had no way to
  ask for anything else.
  - **Precedence**: `--locale` > `metadata.locale` > `MEDDPICC_LOCALE` > `LC_ALL` > `LC_MESSAGES` > `LANG`
    > macOS `AppleLocale` > `en`. That is POSIX order for the language of user-facing messages, which is
    > what a workbook's text is: `LC_ALL` overrides everything, `LC_MESSAGES` governs the message category,
    > `LANG` is the default for every category.
  - **Normalization**: `fr_CA.UTF-8@euro` → `fr-ca` → French, once French ships. Canonical form is the
    lowercase slug — `pt-br`, `zh-cn` — matching the schema enum and i18n-core's `slug`, not BCP-47's
    `pt-BR`, because two spellings of one locale is how a workbook records one nothing recognises.
    Chinese resolves by script where given and by region otherwise: `zh_Hant_TW` and `zh_TW` → `zh-tw`,
    bare `zh` → `zh-cn`.
  - **Explicit and ambient failures are opposites.** `--locale ko` is refused and names what is shipped —
    somebody asked for something specific. `LANG=is_IS` falls back to English silently, because a rep
    wants a workbook, not a lecture about Icelandic. Same unsupported locale, opposite right answers,
    which is why one function decides.
  - **The stamp must agree with the deal.** Moving resolution to the caller opened a hole a pre-existing
    test caught: `generateWorkbook` without a locale would have stamped English over a deal explicitly
    asking for Korean, which is worse than the refusal it replaced. It now refuses when the two disagree —
    not resolving twice, but checking that whoever resolved honoured the deal.
  - **Also fixed, and wider than the locale**: `flag()` matched `--out deal.xlsx` and not
    `--out=deal.xlsx`, for every flag the CLI has, so `--out=path` wrote to the default path with exit 0
    and nothing said. One parser now reads both spellings, refuses a flag given twice or given nothing, and
    treats a following flag as no value rather than as the value.
  - **Not in this change**: the locale is not yet threaded into `planWorkbook`. It has nothing to do there
    until translated strings exist, and a parameter nothing reads would be speculative. It lands with the
    loader.

- **`salesforce`** v1.3.5 — schema is discovered at runtime instead of guessed, and a rejected column
  now says which one. Three defects compounded into a query the agent could not recover from.

  The query prompt told the model to read `Opportunity.CompetitorName`, which exists on no org — it
  belongs to the child `OpportunityCompetitor` object. Given a name that cannot work, the model
  emitted the nearest plausible spelling, `Competitor__c`. `detectSfError` then looked for the error
  code in the sf payload's `message`, but sf puts it in `name`, so every real `INVALID_FIELD` fell
  through to a generic exec error whose one actionable line came last — exactly the line a host UI
  truncates. And nothing offered a way to look a field up, so the agent shelled out to raw `sf`.
  - **New `sf_describe` tool.** Returns an object's real fields filtered by a concept match on both
    API name and label, with active picklist values and matching child relationships. Bounded on
    purpose: a mature Opportunity carries several hundred fields, so an unfiltered call returns the
    standard ones plus a count. Cells escape `|`, which a real picklist value contains.
  - **Errors classify on `name`/`code`** and lead with `No such column 'X' on entity 'Y'` plus a
    pointer to `sf_describe`. Covers `INVALID_FIELD`, `MALFORMED_QUERY`, `INVALID_TYPE` and
    `INVALID_QUERY_FILTER_OPERATOR`; tests use payloads captured verbatim from a live org, because the
    test that previously covered this fed a message shape sf never emits.
  - **Nothing org-specific is hardcoded**, since the plugin ships beyond one org. The query prompt no
    longer names particular territory fields or stage literals. The context probe reuses the describe
    it already ran to cache the field catalog, replacing six booleans keyed off one org's field names.
    Territory selection is empirical — candidates are ranked by schema, then probed against the user's
    pipeline — replacing a hardcoded field that was not even `groupable`, so it could not back the
    `GROUP BY` it was used for. Discovered stage names and forecast categories reach the session hint.
  - Live UAT (`scripts/tests/live-uat.ts`) drives the real tools against an authenticated org and
    skips cleanly without one.

- **`meddpicc`** v7.1.0 — the engine can enumerate the text it renders, and prove the list complete.
  Additive: a new module and its tests, no generation path touched.

  Localisation (#925) needs that list, and three attempts at writing it down by reading the code gave
  three different answers — 129, then 198, then 199 — each wrong in a way nothing could catch, because
  there was nothing to check against.
  - `engine/translatable.ts` declares six sources and returns every string the engine chooses to render,
    with which source each came from. **199 strings**, and the number comes from running it.
  - **The test is the point.** It generates a workbook, extracts every string the workbook shows, and
    asserts the catalogue covers exactly that — nothing missing, nothing surplus. It cannot miss a source
    because it does not depend on knowing what the sources are.
  - Two things that only came out by asking the artifact. **All 40 rubric lines live inside a formula**:
    the "What This Score Means" column is `IF(D20=4,"Committed — …",IF(D20=3,"Quantified — …",…))`, so it
    follows the score live in Excel. They are the most prose-heavy text on the sheet and not one of them
    is a cell value anywhere, so an oracle that skipped formula cells — as mine first did — declared the
    catalogue complete while missing them. And a deal-supplied value must never be catalogued, which is
    what `plan.inputCells` is asked rather than guessed at: an account name is rendered, and translating
    it would be corrupting the deal.
  - `note: "elementDefinition"` is excluded by name: `NoteSource` is a discriminator, not prose, and a
    key-name heuristic cannot tell a type tag from text.

- **`meddpicc`** v7.0.1 — three formulas stop spelling enum words by hand. No behaviour change: every
  OOXML part of the generated workbook is byte-identical to v7.0.0 except `docProps/custom.xml`, which
  differs only in the recorded engine version, and the resolved formulas still read `"Green"` and
  `"Unknown"` exactly as before.

  `generate.ts` has a `FORMULA_WORDS` table for one purpose, and says so: _"One source of truth for a
  spelling that appears in two places — the cell and the formula that counts it."_ Three formulas did
  the thing that comment forbids — `scoreRating` emitted `"Green"`/`"Yellow"`/`"Red"`, and the two
  sentiment tallies matched `"Unknown"` and `"Negative"` — while `xlsx.ts` held a third copy of the
  rating words in its conditional-format rules, beside two presets that already routed through
  `enumLabel`.
  - Nothing was broken. Every spelling agreed, so this was latent — and latent in the way that matters:
    rename a sentiment value in the schema and the `COUNTIF` silently returns nought, reporting no
    negative-sentiment stakeholders when there are four. No error, no failed test, nothing to notice.
  - **Three guards, because the table alone cannot promise much.** `FORMULA_WORDS` is a module constant
    and the schema arrives as an argument, so it cannot read the schema; and `enumLabel` falls through
    for a value it has no entry for, which means `enumLabel('Red')` is `'Red'` whatever the schema says.
    So the tests do the real work: no spec formula may spell an enum word by hand, every word the table
    offers must still be one a dropdown shows, and every word a conditional format compares must be too.
    A rename now fails the build instead of going half-done.
  - This is also what lets localisation (#925) translate the sentiment and rating dropdowns at all.

- **`meddpicc`** v7.0.0 — a deal has to say which deal it is. **Breaking**: a deal file whose
  `dealId`, `accountName`, `dealName`, or whose first stakeholder's `name` or `title`, is an empty
  string was valid and is now refused, with the path named.

  `required` asks whether a key is present, not whether it says anything, so
  `{"dealId": "", "accountName": "", "dealName": ""}` validated cleanly — and the engine went on to
  name the file and the round-trip stamp after nothing at all.
  - **The keyword had to be implemented, not just written down.** The validator is a hand-written
    draft-2020-12 subset, and `minLength` was not in it. Adding the constraint to the schema alone
    would have read as a constraint and enforced nothing.
  - **So an ignored keyword now fails the build.** `validate.ts` declares which keywords it enforces,
    which it is deliberately lenient about (`format`, `pattern`), and which are annotations; a test
    refuses any keyword the schema uses that appears in none of them, and a second test proves every
    keyword claimed as enforced really does reject something, so the declaration cannot lie.
  - **Bounded only where emptiness means nothing**: the three identity fields, and a stakeholder's
    name and title, both of which are already `required`. Prose, evidence and notes stay legitimately
    empty — a deal is worked over weeks, and the completion rules depend on telling blank from filled.
  - **A space is not a name either**, and that one was worth closing rather than documenting. A deal
    with `dealId: " "` validated, generated, and then failed on read-back of its own unchanged
    workbook, because the reader trims and proposes clearing the id — a file that cannot survive its
    own round trip, which is the whole thing an identity field exists to prevent. Said in the
    vocabulary the specification already has, `pattern: "\S"`, rather than by giving `minLength` a
    private trimmed meaning that would mislead everyone reading the schema.
  - **`pattern` is enforced now**, which also turned on the three Salesforce-ID prefixes (`^006`,
    `^001`, `^005`) that had been accepted unconditionally. Checked against both the example deal and
    a real one before flipping it, and a pattern the engine cannot compile is reported against the
    schema path rather than crashing or being skipped.
  - A zero-width character still counts as content, to `validate` and the reader alike: `\S` and
    `String.prototype.trim` draw the line in exactly the same place, and a validator stricter than the
    reader would be the same mismatch pointing the other way.

- **`meddpicc`** v6.3.0 — the completion statuses follow the sheet. Not breaking: no address moved, so
  a v6.2.0 workbook still reads back.

  The thirteen section statuses were literals, computed when the workbook was written. Fill in the
  missing evidence during a live review and the sheet went on calling the section not started — in the
  one column whose job is to say where the deal stands.
  - **One rule, two readers.** Each section's rule is data now: two predicates, `complete` and
    `started`, over deal paths, in a vocabulary of six leaves and two combinators. The engine evaluates
    them against the deal and the generator compiles the same ones into formulas, so there is no second
    set of rules free to drift. Six kinds covered all thirteen rules; a seventh would have been a rule
    the sheet could not express, which is worth discovering in TypeScript rather than in Excel.
  - **Nothing in the compiler knows a coordinate.** `plan.inputCells` already maps every deal path to
    the cell it landed in, so a rule naming `qualification.metrics.evidence` resolves to a cell and that
    element's responses to the range of its rows — and a rule naming a field the sheet does not show
    refuses to compile rather than emitting a formula that reads `#NAME?` mid-review.
  - **The scorecard follows for free.** `sectionsComplete` already counted the status column, so the
    count and the completion percentage are live too.
  - **What makes a row an entry belongs to the list.** `ENTRY_FIELDS` names each list's declared fields
    once, and both halves of a rule read it — as does the compiler, which looks each one up as a column.
    So the two readers count the same rows by construction, and a rule naming a field the workbook does
    not show fails at generation rather than counting a row the sheet cannot see. Three rounds of review
    got here: first the leftmost column, then every column, then the fields themselves, when the reviewer
    pointed out that the schema does not forbid extra properties — `[{"unmappedField":"x"}]` validates,
    and the sheet has nowhere to show it.
  - **A score cell is read the way the reader reads it.** `N("3")` is nought, while the round-trip reader
    accepts a textual "3" and applies it as 3 — so a pasted score showed 3 on the sheet, left the status
    partial, and changed meaning on read-back. `IFERROR(VALUE(…),0)` reads it as the reader does and keeps
    a blank or a word at nought, as the engine does.
  - **A completion block can sit anywhere in the spec.** The statuses were compiled at the end of each
    sheet, against the input cells known so far — so a two-sheet spec that passes `check-spec` failed to
    generate when the Completion block came first. They are compiled once, after every sheet is laid out.
  - **An entry counts when it has something in it — in the engine too.** The old rule counted the array's
    length, so `team.internal: [{}]` completed the whole Team section: one object with no fields, which
    the schema permits and which is not a team member in any sense. No sheet could ever agree, because an
    entry with every cell empty is indistinguishable from one of the pre-allocated blank rows. So both
    readers ask the same question now, and it is the defensible one. This is the **one** class of answer
    that moved, and the suite records it against the frozen oracle rather than quietly absorbing it.
  - **A cell on another sheet is named with its sheet.** Latent today, since the workbook is one laid-out
    sheet — but a two-sheet spec passes `check-spec`, and a bare `$D$20` would then mean whatever sits at
    D20 on the sheet the formula is on. Excel evaluates that without complaint, which is the worst way
    for it to be wrong. The quoting rule comes from the same `sheetPrefix` that `{{ref:…}}` already uses.
  - **A row is an entry when ANY of its fields is filled in.** The schema permits an entry that fills
    in anything but its first field — `team.internal: [{"role":"SE"}]` validates, and the engine calls
    the team complete — so counting the name column alone made the sheet answer not_started on exactly
    that data. Found by the second-opinion review, and now a fixture of its own in the Excel run. One
    case is left and cannot be closed from a sheet: an entry whose every field is empty is
    indistinguishable from one of the pre-allocated blank rows.
  - **The whitespace the two readers disagree about is removed first.** Excel's `TRIM` takes ordinary
    spaces only, while the engine's `trim()` also takes tabs, newlines and non-breaking spaces — so a
    value pasted from a web page read as filled to the sheet and empty to the engine. `CLEAN` handles
    the control characters and the non-breaking space is substituted, which also cut the longest
    compiled formula from 5483 characters to 2602 against Excel's cap of 8192. The writer refuses a
    formula past that cap now, because Excel's answer to one is to prompt for repair and empty the cell.
  - **The refactor is proved rather than reviewed.** The previous implementation is frozen in the suite
    as an oracle and asked the same question as the new one over every combination each rule can see —
    all 96 an element rule has, and every shape the five collection sections can take. Exhaustive rather
    than random, so no seed can miss a case.
  - **Excel is asked directly**: all thirteen statuses agree with the engine on the example deal _and_
    on the partly-qualified fixture, and setting an element's score to 0 in Excel moves its status from
    Complete to Partial — what the engine says about the same deal with that score changed, computed by
    the engine rather than written down here.

- **`meddpicc`** v6.2.0 — colour marks what needs attention, and nothing else. Not breaking: no
  address, width or height changes, so a v6.1.0 workbook still reads back.

  The sheet used to paint something on every cell it evaluated, including every cell that was fine —
  green at score 3-4, green on "Green", green on "Complete", green on any improvement. On a page read at
  a glance the eye should land on the gaps; it was landing on whatever had the most fill, which on a
  well-qualified deal is the good news.
  - **Three faint warm washes, named for the attention they ask for rather than for their hue.**
    `urgent` — nothing there: an unscored element, an untouched section, an overdue date, a "Red"
    rating. `warn` — barely begun, or a step backwards. `watch` — nearly there: partial, in progress, a
    score of 2. **Anything finished carries no fill at all.**
  - **The score column is a ladder now** — 0 red, 1 orange, 2 yellow, 3 and 4 clear — rather than three
    bands with the top one shouting. An element nobody has scored and one scored 1 are a gap and a
    start, and the old "under 2" rule painted them identically.
  - **A blank cell that something depends on is washed, at one of two levels.** `required` — a
    completion rule or the schema needs a value, so blank is a gap: an element's evidence, the three
    whys, the two strategy cells, the identifying metadata, a stakeholder's name, title and role.
    `wanted` — nothing requires it and a blank one is still worth seeing: a discovery question nobody has
    answered, which drops to the faintest tint. `qualStatus` is satisfied by any ONE answer, so calling
    the others missing would raise a false alarm on an element that is genuinely complete — and an
    unanswered question is still among the most actionable things on the sheet, so it drops a level
    rather than disappearing. Deliberately nothing at all on `notes` or the partner-side whys, which are
    legitimately empty. The level distinction came out of the second-opinion review.
  - **A row somebody has started is washed even if it was a spare one.** A list keeps blank rows below
    its entries so there is somewhere to type, and a conditional-format range does not grow when one is
    used — so a wash stopping at the last existing entry was absent from the case it is most use, a
    stakeholder halfway through being entered whose blank title is schema-required. Covering those rows
    unconditionally would ask for work nobody owes, so the rule carries the condition instead: empty
    **and** something else on this row, over the table's own columns rather than the width of the page,
    because two tables share a band of rows. Found by the second-opinion review.
  - **The Excel stage reads each rule's own resolved fill back out of the application** and checks it is
    warm and faint — red at least green at least blue, no channel far from white. That is the assertion
    that fails if green returns anywhere, and it is a property worth asserting where a hex is not.
  - The three `ragRed` / `ragAmber` / `ragGreen` **cell** styles are gone with it. Nothing had
    referenced them since the conditional formats took the colouring over.

- **`meddpicc`** v6.1.0 — the element definitions are back, as hover notes. Not breaking: no address
  moved, so a v6.0.0 workbook still reads back.

  They were a column until v6.0.0, and removing it is what let the tallest Qualification row drop from
  366pt to 111pt — the same eight paragraphs in every workbook, three grid columns wide, taken from a
  rep's own evidence and notes. But they were the only thing on the sheet telling somebody what "Paper
  Process" means. A note costs no width and no height, because it is not in the cell.
  - **Every element name carries its schema definition as a note.** Asserted the way the issue asked:
    the same spec with the note flag removed produces byte-identical row geometry, and the acceptance
    test asks _Excel_ for the text on each of the eight cells and compares it against the schema — a
    note that does not survive the file being opened is worth nothing.
  - **A classic note is four parts that have to agree.** The text, a legacy VML drawing to position
    it, the worksheet's own relationships, and two content-type declarations; `legacyDrawing` goes
    last in the `CT_Worksheet` sequence, after the print group. Excel's response to any disagreement
    is to drop the note and open the file anyway, which is why the check is made through the
    application rather than by reading the package.
  - **Three guards, each for a silence.** A note on a cell a merge hides cannot be hovered at all; two
    notes on one cell lose one of them; a note with no text is a red triangle over nothing. The spec
    names a kind of note rather than a function, since it is JSON, and `check-spec` refuses both a
    kind nobody implemented and element definitions asked for on a table whose rows are not elements.

- **`meddpicc`** v6.0.0 — the sheet reads as designed rather than as whatever fitted. Breaking again,
  for the same reason as v5: addresses moved, so a workbook generated before this is refused on
  read-back. Regenerate.

  Opened side by side with the manual sheet, the palette and the grid matched — and the coloured
  labels staircased down the page. They were starting at **nine different columns** (B, F, G, H, I, J,
  L, M, N), because each row had been cut to fit its own content. Every row was individually sensible;
  together they looked like a mistake.
  - **Four slots, at B, F, J and N.** Every label starts on one and is exactly two columns wide; a
    value fills the rest of its slot, or runs on through the slots after it when they carry no label.
    So a row of four short pairs lines up with a row of two wide ones. `check-spec` enforces it, which
    is the part that keeps it true — the alignment is now a rule, not a tidy-up.
  - **The Qualification rows were three times taller than they needed to be.** Measured rather than
    guessed: Notes held up to 543 characters in the _narrowest_ column on the sheet, 27.8 characters
    wide, wrapping to twenty lines. Widest content now gets the widest column, and the tallest row went
    from 366pt to 141pt — all eight elements fit on a screen where two and a half did.
  - **The per-element definition column is gone.** It was the same eight paragraphs in every workbook,
    taking three columns from a rep's own evidence. `engine hint <element>` still returns them, and the
    follow-up issue proposes putting them back as hover notes, which cost no height at all.
  - **The elements table shows the score and nothing a reader could work out.** Previous and Change were
    both on display — eight previous scores and eight deltas, two columns across the table so that
    somebody could see 3 beside 1 and be told the difference is 2. The score itself, colour-coded, is
    the at-a-glance signal; the arithmetic is not. Neither column is in the sample, incidentally: its
    177 cells mention no score, previous, change, rubric, evidence or notes at all. That width went to
    **Evidence and Notes**, which hold what a stakeholder actually reads out in a forecast call, and
    which were the narrowest columns on the sheet. Movement survives where it earns its place: one
    Previous Total and one Change on the scorecard, the Change coloured by its sign, and the total now
    computed by the engine since the column it used to sum is gone.
  - Two intermittent failures in the Excel acceptance test, both root-caused rather than retried away.
    A write can be silently discarded while Excel is still busy with the workbook, and a dependent
    formula is not calculated by the time the next question arrives — so writes are confirmed and
    dependent reads are polled, with a distinct message for each so the next failure names the right
    thing. The error-value detector reports the offending cell's address now, not just its sheet.

- **`meddpicc`** v5.0.0 — **the workbook is one laid-out deal-review sheet.** Breaking: the shape
  changed, so a workbook generated before this is refused on read-back. They are ephemeral —
  regenerate.

  Side by side with the manual sheet it was derived from, the old workbook did not present: a
  two-column list on eight tabs, one field per row, in a 78-character column with default row
  heights. This is a single dense page on the sample's own grid — sixteen content columns on a
  narrow gutter, banners spanning the width, labels in teal, questions beside answers, grids that
  read like grids — and it carries scores, evidence, notes and per-element definitions the sample
  does not.

  What that cost, and what it bought:
  - **No Excel Tables.** Stacked sections cannot share one set of column widths, so the sheet merges
    to get per-section widths — and Excel silently _drops_ a table whose range contains a merged
    cell. The writer's table support is gone rather than left unused: a path the design forbids is an
    invitation, and the failure mode is quiet. Sort and filter go with it; keyed references,
    conditional formats and dropdowns are unaffected, because the formulas were always plain ranges.
  - **A list holds exactly the rows it shows.** Each is laid out with blank rows to spare, and
    content typed below them is refused by its cell address with what to do about it — add the entry
    to the deal JSON and regenerate. Reading downward is what the eight-tab version did, and on one
    sheet it would eventually append a section banner's own title as a stakeholder. Two real
    corruptions were found in that code on the way here: growth columns computed from the table's
    ordinal rather than the grid (`roleInDeal` read three columns from where it is written), and a
    downward scan bounded only by the last row in the file.
  - **Prose row heights are computed.** Excel autofits a wrapped cell but not a merged one, and
    nearly every prose cell is now merged, so `text-metrics.ts` measures each paragraph against its
    merged width and rounds up. It counts an East Asian character as two columns, which is what makes
    a Korean sheet possible later.
  - **An enum reads as words.** The Close Plan showed `pending` and `in_progress`; it now shows
    "Pending" and "In progress", offers those words in its dropdown, and translates them back on
    read. `labels.ts` owns all three directions and refuses a set whose labels collide, because
    read-back could not tell two identically-labelled values apart.
  - **Each table's geometry is published** in the plan and in `generate --plan`, so the acceptance
    test and the tests name a cell by table and column id instead of counting rows. Nothing on one
    sheet has a fixed address.

  The Excel acceptance test drives all of it against the real application, and now screenshots the
  sheet so the layout is judged by looking at it.

- **`meddpicc`** v4.3.1 — the Excel UAT can see the sheet, and its error-value check can fail.

  Everything the UAT asserted proved the workbook _computes_. Nothing could see it, and the current
  work is about how it looks: a column too narrow for its header, text clipped by a row height, a
  banner stopping short of the edge — all of these passed every assertion. So it now screenshots each
  sheet through `screencapture`, verifies every image, and prints where to look. No baselines are
  committed; comparing pixels across Excel versions, fonts and display scales is a tax that buys less
  than one honest look. The first look found two defects immediately: the "Must say yes" and "Can say
  no" headers are clipped, and booleans render as `TRUE`/`FALSE` where a deal review says Yes/No.

  Three things about `screencapture` that cost time, recorded so they need not again: it **exits 0
  when it fails to write the file**, so its exit code proves nothing; it **refuses any destination
  whose name begins with a dot**, which made a machine that captures perfectly well report having no
  Screen Recording permission; and images written under the run's temp directory are deleted by the
  script's own `rm -rf`, so every path it printed was already dead.

  **The error-value check had never been able to fail.** It claimed to scan every sheet for `#REF!`
  and friends and print "no Excel error values on any sheet". Two independent breakages, either
  sufficient: `repeat with ws in every worksheet of workbook "X"` raises "Parameter error. (-50)" when
  the collection is iterated, so `osascript` exited 1 with empty stdout and its stderr went to
  `/dev/null` — an empty result read as "no errors"; and an error cell read through `value as string`
  yields "missing value", never `#DIV/0!`, so the comparison could not have matched even had the loop
  worked. Measured with a planted `=1/0`: the old form reported `[]`, the new one reports
  `Deal:#DIV/0!`.

  Rather than fix it and ask to be trusted, the detector now **proves itself on every run** — clean,
  then with a deliberate `=1/0`, then clean again. An assertion nobody has watched fail is not an
  assertion.

  Review then found three problems in the new stage, one of them dangerous:
  - The screenshot directory was a fixed path cleared with `rm -rf` before use, so
    `MEDDPICC_UAT_SHOT_DIR=$HOME` would have recursively destroyed the operator's home directory —
    and it ran before the "screenshots disabled" check, so turning the stage off did not save you
    either. It now uses a fresh directory per run and **never deletes anything**. Verified by pointing
    it at a directory holding a file and a subdirectory and confirming both survived a full run. A
    second pass narrowed it further: the variable now names a **parent**, and each run gets a fresh
    subdirectory beneath it, because the permission probe still removed a file of its own chosen name
    inside the caller's directory and two runs shared output names there.
  - Captures paginated rows only and reset the scroll column to 1, so the right-hand columns of a wide
    sheet were never captured while the stage still reported PASS. The Qualification sheet's `Notes`
    column was invisible. Both axes are paginated now, and when the per-sheet cap bites it names what
    was left out instead of implying that was the whole sheet.
  - Pagination was measured from Excel's _current_ visible range, before the window was resized to the
    capture rectangle. Measuring a window that is about to be made smaller overestimates how much
    fits, so the page count came out too low and the bottom of a sheet went uncaptured while the stage
    reported PASS. The window is placed first, then measured.
  - Verifying an image's dimensions says nothing about _what_ is in it: `screencapture` records a
    screen rectangle, not a window. It now insists Excel is the frontmost application, and rejects a
    capture under 20 KB, since a blank or unpainted frame compresses to almost nothing while a
    spreadsheet screenshot is hundreds of kilobytes. Neither rules out a notification banner sitting
    on top of the sheet — that residual limit is worth knowing rather than papering over.
  - The refactor that made the detector self-verifying moved `fail` inside a command substitution,
    where it exits only the subshell — and this script runs `set -uo pipefail` with no `-e`, so the
    parent would have carried on with an empty result, which reads as "no errors found". Exactly the
    bug being fixed, reintroduced one level down. `error_values` now only ever returns text, and every
    decision about it is taken in the parent.

- **`meddpicc`** v4.3.0 — the workbook writer can lay a sheet out: merged ranges, a hidden grid, and
  a print setup.

  The generated workbook was functionally complete but presented as a data dump — a grid of cells
  with no heading that spanned anything. There was no way to express a banner, because the writer had
  no merge support at all.

  `SheetSpec` gains `merges`, `hideGridlines`, `zoom` and `print`. A merge is declared as a range and
  anchored by its top-left cell, and the writer fills every other covered cell with that cell's
  style — which is what Excel needs, because it paints a merged range from the styles of all its
  cells. Styling the anchor alone stops a banner's fill after its first column and leaves its border
  box open.

  Five things are refused rather than emitted for Excel to repair: a range that is malformed, one
  written bottom-right first, one covering a single cell, two that overlap, and one that would hide a
  value the caller wrote. The last is the one worth having — a merge silently swallowing a field is
  how two sections that overlap by a row look fine and lose data.

  The palette moves to the stock modern Office theme the manual sheet uses — `#0E2841` navy banners,
  `#156082` teal labels, `#0F9ED5` sub-headers — and two orphaned entries are gone. A new test binds
  each style name to the font and fill a person would actually see, so the positional-index mistake
  this writer has always been exposed to now fails loudly instead of quietly painting a banner in
  italic grey.

  Titles and section headers span the form width; table sheets declare no merges, because Excel drops
  a table whose range contains one. Every sheet hides the grid and prints landscape, one page wide,
  with the deal named in the header.

  Three more refusals came out of review. A range outside Excel's grid (`A0`, `XFE`, row 1048577) is
  well-formed and is not a cell. A merge overlapping an Excel table is worse than it sounds: Excel
  drops the table and repairs the file, so the sort button, the structured references and the
  auto-extend all vanish, leaving only a table count that fell to zero. And `A1:XFD1048576` is valid,
  in bounds and seventeen billion cells — without a cap the writer did not fail, it stopped
  responding.

  Chasing that last one turned up the real defect: cells were looked up by walking every row from
  inside the expansion loop, making the whole thing quadratic. A 200,000-cell merge did not finish in
  two minutes. Measured at the new cap, rescanning against indexing: `A1:B5000` 700ms against 9ms,
  `A1:A9999` 942ms against 7ms. The cap bounds the damage; the index makes it free.

  One more from a second review pass: Excel caps a print header at 255 characters and **drops** one
  that is longer rather than complaining, so a printout would come out unidentified while generation
  reported success. Nothing bounds a deal name, and the ampersand doubling grows the string on the way
  in — 200 ampersands encode to 400 characters. Measured: two 130-character names produced a
  269-character header. It is now truncated with an ellipsis, in whole encoded units so a cut can
  never split a `&&` pair and leave a dangling `&` to swallow what follows it.

  And truncating the _joined_ string was not good enough either — a third pass caught that. The parts
  are ordered account-then-deal, so a 300-character account name consumed the whole budget and emitted
  a header with no deal name in it, which makes every deal for that account print identically.
  `PrintSetup.header` now takes parts and shares the budget across them, with a part that does not
  need its share releasing the surplus to the ones that do.

  The header also now carries `dealId`, and falls back to a constant when a deal names nothing at all.
  The schema requires `dealId`, `accountName` and `dealName` but bounds none of them, so all three can
  be empty strings and still validate — filed as #901, because that laxness reaches further than
  headers.

  Verified against real Excel: the file opens with no repair prompt, and Excel confirms the merge, the
  preserved anchor value, the absence of any merge inside a table range, the hidden grid, and the
  landscape fit-to-width setup.

  One UAT honesty fix came out of a real failure during that verification. The round-trip block wrote
  four cells, saved and closed in a single AppleScript, so when a save did not reach disk the reader
  saw the untouched file, found nothing to propose, and the script reported that
  `metadata.accountName` "came back as MISSING" — an accurate symptom pointing at the wrong component.
  The write is now checked in the open workbook, and the save is checked against the file on disk,
  each naming itself. Three consecutive runs, eight blocks each, green.

- **`meddpicc`** v4.2.0 — a row typed **under** a table is now read as a new list entry instead of
  merely being reported.

  An Excel Table extends the moment somebody types below its last row, which is simply how you add a
  stakeholder once the padded rows are used up. v2.7.0 reported those cells rather than dropping them
  — which was the honest minimum — but it still left the user to add the entry by hand.

  `planWorkbook` now returns `listGrowth` for every list-bound table: where its rows end, which list
  index comes next, and which columns are writable. The reader continues the same
  `list[index].field` shape `inputPathFor` builds, so a grown row goes through exactly the same
  coercion, schema check and append rule as a planned one — filling row 13 of a list holding four
  items is still refused for the holes it would leave.

  **A wholly blank row ends the scan.** Without that, a stray note a few rows under the table would
  be read as a stakeholder; with it, anything past the gap is still reported as content below the
  table, which is what it is.

  Only tables bound to a list can grow — `elements` and `elementResponses` have one row per element
  or question, so a row underneath them means something else entirely and is reported as before.

  `read` now also refuses a workbook spec that does not check out, as `generate` already did. Reading
  leans on the spec being well-formed: a column claiming both a formula and a `jsonPath` would have
  the reader take a computed value as somebody's answer, and `check-spec` already refuses that with
  the right words — "a derived value must not flow back". With one authority consulted on both
  paths, the reader no longer needs its own opinion about column roles.

  **Verified in real Excel**, because this is precisely the behaviour that cannot be simulated: the
  UAT now types a whole stakeholder into the row below the table, saves, and reads back three
  proposals under `stakeholders[12]`, applies them, and confirms 13 stakeholders in a deal that still
  validates. Two things that fixed themselves in the writing: filling only the name produced a deal
  that does not validate — a stakeholder needs a title and a role — and the UAT's own failure handler
  closed only the first workbook, so a mid-script failure left Excel holding a stale one and the next
  run read the Scorecard out of it and blamed the code. It now closes its own workbooks by name,
  waits until a known cell reads back before writing, and **verifies each write instead of discarding
  the AppleScript's errors** — which is what had made the round-trip block fail about one run in
  three. Three consecutive runs, seven blocks each, green.

  The review caught the dangerous version of that cleanup: my first fix closed _every_ open workbook
  with `saving no`, which on the machine that runs this would have discarded unsaved changes in the
  operator's own spreadsheets. A test has no business touching a document it did not create, so it
  closes only the four names it ever produces, each wrapped so an absent one is a no-op. Verified by
  leaving an unrelated workbook open across a full run and confirming it survived.

- **`meddpicc`** v4.1.0 — `migrate` now settles the conflicts that were never actually ambiguous.

  v4.0.0 refused whenever a field was set under both its old and its new name, on the grounds that
  only a human knows which value is right. True for a genuine disagreement, needlessly obstructive
  for everything else — and everything else is the common case. The realistic conflict is a partial
  hand-edit: someone adds the new field and leaves the old one. Measured on the example deal, that
  case has **no ambiguous field at all** — two keys exist on one side only and the third is
  identical — and the previous version refused the whole subtree and made the user merge it by hand.

  The rule that makes settling it safe: **resolve only when the value being dropped carries no
  information the kept value lacks.**

  | case                         | resolution                                        |
  | ---------------------------- | ------------------------------------------------- |
  | the values are deep-equal    | keep either — nothing is lost                     |
  | the legacy value is empty    | keep the current one                              |
  | the current value is empty   | move the legacy one across                        |
  | both are objects             | merge key by key, recursing with these same rules |
  | both non-empty and different | still a **conflict**, still refused               |

  `0` and `false` are not empty: a zero score and a "no" are answers, and treating them as absence
  would overwrite them with whatever the other side held. **Lists are never merged** — two non-empty
  team lists cannot be combined without inventing which entries are the same person and what order
  they belong in, so concatenating them would silently duplicate people.

  **Nothing is settled silently.** Every resolution is reported with its path and the reason it was
  safe, separately from plain renames, so an applied migration can be audited line by line. And
  merging stays atomic per field: if any leaf inside an object conflicts, neither side is touched
  and the conflicting leaf is named — a half-merged subtree would look migrated while burying the
  disagreement that stopped it.

  **Every value that moves is reported, and that is load-bearing.** Callers decide whether a deal
  needs migrating by asking whether anything was reported, so a settlement that changed the deal
  while saying nothing would tell them the file was already current — and its legacy values would go
  on being ignored. Reaching that failure from inside the code written to prevent it is exactly what
  happened during this change: `isEmpty` had also treated a recursively-blank object as empty, and
  mutation testing said that branch was unobservable, so I removed it. It was unobservable in the
  merged _values_ and not in the _reports_ — with `{}` now falling to the merge, a disjoint key was
  copied across with no line against it, and `validate` accepted the unmigrated file. Found by the
  review. Fixed at the root: every key taken from the legacy side is named, and a settled field
  always emits at least one line, so "a legacy key was removed" and "something was reported" cannot
  come apart.

- **`meddpicc`** v4.0.0 — **breaking: the plugin names no vendor.** MEDDPICC is an industry-standard
  framework and this repository is public, so the schema, the workbook and the skills no longer
  carry one company's names. `engine/cli.ts migrate <deal.json> --apply` moves an existing deal
  across.

  | was                              | is                                 |
  | -------------------------------- | ---------------------------------- |
  | `threeWhys.f5` / `whyF5`         | `threeWhys.us` / `whyUs`           |
  | `stakeholders[].viewOfF5`        | `stakeholders[].sentiment`         |
  | `stakeholders[].f5Owner`         | `stakeholders[].relationshipOwner` |
  | `team.f5`                        | `team.internal`                    |
  | `metadata.revenue.pAndIplusAcvx` | `metadata.revenue.subscription`    |

  `whyUs` is not only de-branded, it is more correct: "Why anything? Why us? Why now?" is the
  canonical Three Whys wording. The workbook labels follow — "Why us?", "Sentiment", "Relationship
  owner", "Internal team members", "Three Whys — Us", "Subscription" — and `skills/coach` no longer
  instructs the agent to tie its coaching to one company's product line.

  **The rename could not be made safely without a migration.** The schema sets
  `additionalProperties: false` nowhere, so a deal using the old names does not fail validation —
  it passes, while its values sit unreachable: present in the JSON, invisible to the workbook and
  to scoring. Silent data loss is a worse outcome than the branding it replaces. So `validate`,
  `generate` and `read` all **refuse** a deal that still uses the old names, listing them and
  naming the command that fixes it, and `migrate` reports what it would move before `--apply`
  writes anything — the same propose-then-apply posture as `read`.

  There is deliberately no separate detector: a deal has legacy fields exactly when `migrateDeal`
  reports changes or conflicts, so the check cannot drift from the transform that fixes it. Renames preserve
  each key's position too, so an applied migration reads as a rename rather than a rewrite.

  Two things worth knowing. `metadata.revenue.pAndIplusAcvx` turned out to be **an addend, not a
  total** — the workbook sums it with hardware and software — so the first generic name chosen for
  it, `totalContractValue`, would have been actively misleading; it is `subscription`. And a new
  guard test asserts that no schema field, label or instruction anywhere in the plugin names the
  vendor, excluding this repository's own URL. Its first version used `\bf5\b`, which matches none
  of `viewOfF5`, `whyF5` or `f5Owner` — camelCase leaves no word boundary — and would have passed a
  schema still full of them. Only the test's own self-check caught it.

  Renaming the input paths changes every workbook's stamp, so previously generated workbooks no
  longer read back. They are ephemeral by design: regenerate.

  Two findings from the review, both confirmed. **A field set under both names is now a conflict,
  not a decision the tool makes.** The first version deleted the legacy key so the migration would
  terminate — and for `threeWhys.f5`, which is an object, that discarded every answer inside it to
  make room for a possibly half-filled `threeWhys.us`. Silently dropping a value the user cannot
  see is the exact failure this migration exists to prevent, so `migrate` now reports both paths,
  writes nothing at all while a conflict stands, and leaves the choice to the person who made the
  edit. **And `next` and `score` refuse a legacy deal too**, not just `validate`: `next` drives the
  qualification workflow, and reading an unmigrated deal it found no `threeWhys.us` or
  `team.internal` and would have called two finished sections `not_started`, walking the user back
  through completed work without a word.

- **`meddpicc`** v3.0.0 — **breaking: `fill` is gone, and F5's Deal Review Sheet is no longer
  shipped.** One spreadsheet now, generated from `workbook-spec.json`, ephemeral by design:
  produced on demand and regenerated rather than kept.

  `meddpicc-template.xlsx` was F5's own internal Deal Review Sheet, carried here as a 91KB
  binary — in a **public** repository — so that `fill` could type values into its blank cells.
  We never designed that layout; we shipped a copy of someone else's document and filled it in.
  The curated template is `workbook-spec.json`, written by studying the F5 sheet to learn what
  belongs in a deal review, and it owes the original nothing at runtime.

  **It is out of the working tree, not out of the history.** `git rm` removes a file from HEAD;
  every earlier commit still carries it, and it stays fetchable from this public repository at
  91,251 bytes for as long as those commits exist. Nobody who clones today gets it, and no
  release ships it — but "deleted" and "unpublished" are different claims, and only the first is
  true here. Actually unpublishing it means rewriting history and force-pushing, which
  invalidates every clone and fork; that is a call for the repository's owner, not a side effect
  of a plugin change.

  Removed: `meddpicc-template.xlsx`, `cell-mapping.json`, `engine/fill.ts`, `engine/template.ts`,
  the `fill` command, and the `template`/`cellMapping` resource keys.

  **The Salesforce guard survives.** `check-mappings` validated two different mappings against
  the schema, and only one of them is going away — `sfdc-field-mapping.json` is still how the
  skill moves values to and from Salesforce, and a mistyped `schemaPath` there does not fail, it
  maps to nothing, so a field silently never syncs. It continues as **`check-sfdc`**, named for
  what it actually checks now.

  Stated plainly, because it is the cost of this change: there is no longer any way to produce a
  document that _looks like_ the F5 Deal Review Sheet. Anyone who needs that exact artefact for
  an exec review fills it in by hand. The generated workbook is not a lookalike — it was designed
  from the schema and covers the same material plus the 0-4 scoring the F5 sheet had nowhere to
  put.

  `zip.test.ts` proved the verbatim-copy guarantee against the shipped template; it now proves it
  against a workbook we generate, which is a real multi-part deflated `.xlsx` and needs no
  fixture in the tree. The task-pane flow in the skill changes with it: it used to type cells
  into an open copy of the template, and now opens a generated workbook, because eight sheets
  with tables and formulas have to be created as a file rather than typed into whatever happens
  to be open.

- **`meddpicc`** v2.7.0 — the workbook reads back. `engine/cli.ts read <workbook.xlsx> --deal
<deal.json>` reports what the spreadsheet proposes changing, and `--apply` writes it.

  **Read, diff, propose — never overwrite.** The JSON stays the source of truth, so a cell that
  differs is a _proposal_, printed with its old and new value. Nothing is written without
  `--apply`, and `--apply` writes only a deal that validates: a partly-applied file would be
  worse than none. The run's exit code follows the outcome, so a script can gate on it.

  **The reader walks `inputCells`**, the map `planWorkbook` already returns. It has no second
  idea of where a field lives, which is the only way the two directions cannot drift. `computed`
  and `derived` cells are outputs and are never read — including a formula found at an input
  address, which is refused rather than having the number beside it taken as somebody's answer.

  **Every rejection names its cell.** A score of 7, a status outside the enum, prose in a
  currency cell, `#REF!` in a text cell: each is reported as `Qualification!C8`, not as a JSON
  pointer, because the person who has to fix it is looking at Excel. Rejections never reach the
  deal, and the rest of the workbook still round-trips around them.

  **A workbook is read against the deal it came from, or not at all.** `generate` stamps each
  file with a fingerprint of the deal's identity and its layout, kept in a custom document
  property that Excel carries through a save; `read` refuses a workbook whose stamp does not
  match. This is not belt-and-braces. A table's row count depends on the deal, so answering one
  more question moves every Questions row below it, and reading a workbook from before that
  cell by cell produced **14 confident proposals — no rejections, `ok` true** — that wrote
  metrics' answers onto economicBuyer and economicBuyer's onto decisionCriteria. The stamp
  covers identity and layout only, never the whole deal, so a workbook already on someone's
  desk survives a JSON edit that moves no cell.

  **Nothing is dropped in silence.** The tables are padded with blank rows and an Excel Table
  extends further still when someone types under the last one — perfectly reasonable, and those
  cells belong to no field. They are now reported by address rather than passed over, because
  passing over them is the legacy sheet's own bug in a new place: it formatted eight team rows
  and dropped the rest.

  Five things that only look obvious afterwards, each of which would have made the reader
  useless in a different way:
  - **Excel rewrites the file when it saves.** The generator writes strings inline
    (`t="inlineStr"`); Excel re-saves the same text through `sharedStrings.xml` as `t="s"`.
    Measured: with shared strings unresolved, opening the workbook and saving it _without
    editing anything_ produced 86 phantom proposals and 18 rejections. Every unit test passed.
  - **A date cell can only hold a day.** `2026-06-30T09:15:00Z` in the JSON against `2026-06-30`
    in the sheet is not an edit, so dates are compared as serials. Compared as text, the reader
    would have cried wolf on every read until nobody read it.
  - **An unscored element is written as `0`, not blank** — deliberately, since `COUNT` over
    blanks made a partly-qualified deal show 100%. So a `0` read back cannot be told from "not
    assessed", and a missing score must not become a proposal to set `score: 0`.
  - **A list may only be appended to.** The tables carry blank rows to grow into, and filling
    the sixth row of a three-item list would write `stakeholders[5]` into an array of length 3.
    Refused by cell address, with the row that is still empty named.

  Verified in real Excel end-to-end: four cells of four types edited by hand, saved, and read
  back exactly — a string through shared strings, a 0-4 score, `2026-09-15` typed as text and
  stored as a serial, and a boolean. The UAT was itself mutation-checked, and the 86-proposal
  measurement above is what it reports when the reader is broken.
  - **A refused write must change nothing.** Reaching `responses[1]` in a deal with no
    `responses` at all builds the array on the way to the leaf, and refusing the index
    afterwards left an empty array behind in a deal reported as unchanged. `writePath` now
    decides whether a write is possible before making it.

  `readPath` moved into `engine/json-path.ts` alongside the new `writePath`, so one walker
  serves both directions. The redundant integer check in the reader's coercion is gone: whether
  a whole number is required is the schema's call, and a second opinion could only disagree.

  The review found all three of the above independently of the two that were found while
  mutation-checking, and every one was reproduced before being fixed. Mutation testing was the
  more useful of the two passes on the reader's own guards: 24 deliberate breakages, all caught,
  and three of them changed the code rather than the tests — an error-cell test that proved
  nothing because it used a currency cell where `NaN` already rejected the value, an integer
  check duplicating the schema's, and a formula skip that was both untested and wrong.

- **`meddpicc`** v2.6.0 — the workbook is now a working spreadsheet, not just a rendered one.

  **Excel Tables** over all eight collections, so they filter, sort, stripe, and extend when
  someone types below the last row. This is what stops a collection being capped: the legacy
  sheet formatted eight team rows and dropped the rest.

  **Conditional formatting** from a curated set of named presets — `score` (0-1 red, 2 amber,
  3-4 green), `ragText`, `statusText` and `overdueDate`. `ragText` colours the rating _word_
  rather than re-deriving the engine's brackets from a percentage, so the colours cannot drift
  from `computeScore` by a rounding step.

  **Dropdowns read from the schema, never authored.** A column says `"validate": true` and the
  values come from that path's `enum` — or, for a bounded integer like a 0-4 score, from its
  `minimum`/`maximum`. Add a `roleInDeal` member to the schema and the dropdown gains it; there
  is no second list to remember. `check-spec` rejects `validate: true` on a path the schema
  does not constrain, since a dropdown offering nothing looks deliberate and is worse than
  none.

  Verified by asking Excel what it made of the file, not just whether it opened: 1 Table on
  Stakeholders, 3 conditional-format rules on the score column, and the role dropdown compared
  against the schema enum rather than a literal. Mutation-checked both ways — dropping
  `asTable` makes Excel report 0 tables, and hardcoding a dropdown list makes it disagree with
  the schema.

  `schemaConstraint` shares one walker with `resolveSchemaPath`, so a path the guard accepts is
  a path the generator can read constraints from. Two walkers would eventually disagree about
  `$ref` or `allOf`, silently.

  Two defects the review found, both reproduced in Excel before being fixed. **A keyed
  reference broke under sorting**: `asTable` hands the user a sort button, and
  `{{row:elements.score@champion}}` had resolved to `Qualification!C8` — champion's row only
  until someone sorted by score. Measured: after moving that row, the Scorecard went on
  reporting 3.0 (economicBuyer's score) under the Champion label. Keyed references are now
  `INDEX(range,MATCH("champion",keyRange,0))`, a table must declare its `keyColumn`, and
  `check-spec` refuses a `{{row:…}}` into a table that has not. **The Completion column was
  two-thirds uncoloured**: `computeCompletion` emits `not_started`/`partial`/`complete` while
  the `statusText` preset matches the closePlan enum `pending`/`in_progress`/`complete` — one
  shared word, two vocabularies. Added a `completionText` preset for the one it actually uses.

  No Reference sheet: inline validation lists made it redundant, and the 0-4 rubric text
  already sits on the Qualification row it describes.

- **`meddpicc`** v2.5.0 — the workbook generator. `engine/generate.ts` turns the spec plus a
  deal into a real `.xlsx`: `generate <deal.json> --out <file>`, or `--plan` to print where
  every input cell landed without writing anything.

  It resolves in two passes, because a formula's text depends on where other cells ended up.
  The first decides addresses, the second substitutes `{{ref:…}}`, `{{col:…}}`, `{{row:…}}`
  and `{{this:…}}` for them — so nothing in the spec names a coordinate and inserting a field
  cannot break a formula on another sheet. Dates are written as Excel serials rather than
  text, without which `closeDate - TODAY()` is a `#VALUE!` error.

  `planWorkbook` also returns `inputCells`: every cell holding a human's value, with the
  `jsonPath` it came from. That is the contract the round-trip reader will consume, so both
  directions are defined by one map.

  **Verified against real Excel, not just against our own writer.** `scripts/uat-generate-excel.sh`
  generates a workbook, opens it, reads the Scorecard back and compares it with what
  `engine score` computes by a completely different route: 21/32, 65.6%, Yellow from both, no
  error values on any sheet, no repair prompt. Mutation-checked — pointing one formula at the
  neighbouring column keeps `check-spec` green and the file valid, and the UAT catches it
  (Excel says 14, the engine says 21). It runs on request via `MEDDPICC_EXCEL_UAT=1`, since
  opening Excel takes over the foreground.

  Three defects the review found, all reproduced before being fixed. **A partly-qualified deal
  displayed as 100%**: `COUNT` ignores blank cells, so an unscored element shrank the
  denominator instead of counting as zero — one element at 4 and seven unscored showed 4/4
  beside a Red rating, where the engine said 12.5%. Score cells now write 0 when the deal has
  no score, matching `computeScore`, and the maximum counts the always-populated element
  column. `generate` now **validates the spec and the deal before writing**, so a mistyped
  `jsonPath` fails loudly instead of becoming an empty cell that reads as "not filled in yet".
  And `dateToSerial` **rejects impossible dates** rather than rolling them forward: it was
  turning `2026-02-31` into `2026-03-03`, a close date three days late that nothing downstream
  would question.

- **Plugin tests no longer depend on a real cloud CLI** (`aws` v1.2.2, `azure` v1.2.2,
  `gcloud` v1.2.2, `github` v1.2.2, `gitlab` v1.2.3, `salesforce` v1.3.3) — 32 tests across
  six plugins spawned `aws`, `az`, `gcloud`, `gh` or `sf`, because every tool factory built
  its executor from `ctx.cwd`. Whether they passed depended on which binaries the machine
  had and how fast they answered, which is how the CI job broke twice. All 27 factories now
  accept an injected executor, the validation suites use a stub, and the cases that
  genuinely drive a CLI are gated on its presence with an explicit timeout.

- `scripts/check-tests-are-hermetic.sh` proves it and keeps it that way: it replaces every
  cloud CLI with a sleeping stub, so a test that still spawns one trips bun's timeout and
  names itself. Wired into the Validate Plugins workflow.

Every plugin test suite now runs in CI, and the failures that surfaced are fixed.

- **Portable setup-wizard tests** (`aws` v1.2.1, `azure` v1.2.1, `gcloud` v1.2.1,
  `github` v1.2.1, `gitlab` v1.2.2, `salesforce` v1.3.2) — `runSetupWizard` resolved the
  install command from `process.platform` and shelled out to `which`, so the tests asserted
  `brew` and passed only on macOS. Each wizard now accepts an injected `detectPlatform`, and
  each suite covers macOS, Linux and a host with no package manager — the last of which was
  a live branch nobody asserted.

- **Tests no longer drive real cloud CLIs** (`salesforce` v1.3.2, `azure` v1.2.1) — a
  `sf_setup` validation test ran four genuine `sf config set target-org … --global`
  commands, writing to the developer's own `~/.sf/config.json`, and `az_exec` spawned `az`
  to check argument validation. Both tools take an injected executor now. The
  Salesforce extension-load suite genuinely needs the CLI and is skipped, visibly, when it
  is absent.

- **Stale plugin names** (`aws` v1.2.1, `azure` v1.2.1, `gcloud` v1.2.1,
  `salesforce-legacy` v1.0.1) — the suites asserted the pre-rename names
  (`aws-status`, `salesforce`) that nothing else in the repo still used, and azure's
  tool-factory list predated the rename that gave each file its verb.

- **Credential scanners no longer search `node_modules`** (12 plugins) — with dependencies
  installed, the scan reported five lines of `bun-types`' own npmrc documentation as
  hardcoded credentials. Six plugins already excluded it; the rest do now.

- **`salesforce-legacy` hook test** v1.0.1 — it symlinked `/usr/bin/bash`, which does not
  exist on macOS, so the scrubbed `PATH` held no usable shell and the hook never ran.

- **`meddpicc`** v2.4.1 — credential-scanner exclusion only.

- No plugin is exempt from the gate any more: `run-plugin-tests.sh` drops its `KNOWN_RED`
  list, since every named plugin is green.

- **`meddpicc`** bumped to v2.4.0 — foundations for a formula-driven workbook generated
  from the schema. Adds `engine/xlsx.ts`, an OOXML writer that emits a complete `.xlsx`
  from scratch with a fixed, named style palette, and `engine/workbook-spec.json`, a
  declarative description of the workbook that names a `jsonPath` for every input cell and
  writes formulas as symbolic references (`{{ref:acv}}`, `{{col:elements.score}}`) rather
  than addresses. `check-spec` validates the two against the deal schema: every input path
  resolves, all eight scored elements are captured exactly once, no two cells claim one
  value, every formula reference names something that exists, and side-by-side tables do
  not overlap. No output changes yet — `fill` is still what produces the report.

- **`meddpicc`** bumped to v2.3.0 — the deal review now fills the shipped F5 Deal
  Review Sheet template instead of a layout of its own: corrected `cell-mapping.json`
  (every scalar coordinate previously named the label cell, not the value cell),
  `fill` replaces `render`, and `check-mappings` now rejects a target that holds the
  template's own text. Adds `metadata.accountTeam`.

- **`meddpicc`** bumped to v2.2.1

- **`azure`** bumped to v1.2.5 — `az_exec` now accepts valid JMESPath `--query`
  (dropped the char filter that rejected `||`, backticks, and pipes); read-only guard,
  `az_help`, error taxonomy with `errorType`, and signal-aware exec. CLI-Plugin
  Capability Contract conformant. The runtime manifest and lockfile now require the
  current xcsh and provider SDK dependency graph. Prompt headings, report fences, and
  authentication tables now use explicit, lintable Markdown structure.

- **`aws`** bumped to v1.2.5 — native tool layer: `aws_exec` read-only guard, `aws_help`,
  typed reads (`sts`/`s3`/`ec2`) with formatters, 6-class error taxonomy, JMESPath query
  docs, and a benchmark + autoresearch harness. The runtime manifest and lockfile now
  require the current xcsh and provider SDK dependency graph. Prompt headings, command
  examples, and response templates now use explicit Markdown structure and fence languages.

- **`gcloud`** bumped to v1.2.6 — native tool layer built from status-only: `gcloud_exec`
  read-only guard, `gcloud_help`, typed reads (config/projects/compute/storage) with
  formatters, error taxonomy, `--filter`/`--format` query docs, and a benchmark +
  autoresearch harness. The runtime manifest and new lockfile now require the current
  xcsh and provider SDK dependency graph. CLI prompts, command examples, and report
  templates now use meaningful headings and explicit fence languages.

- **`gitlab`** bumped to v1.2.5 — `glab_exec` read-only guard + `glab_help`, error taxonomy
  with a central `errorType` wrapper, `--output json` query docs, signal-aware exec +
  control-char hygiene, adversarial guard hardening (pflag cluster and value-flag
  method-forgery fixes), and per-tool tests. The runtime manifest and lockfile now require
  the current xcsh and provider SDK dependency graph. CLI prompts and response templates
  now include meaningful headings and explicit Markdown fences.

- **`github`** bumped to v1.2.0 — `gh_exec` read-only guard plus confirmed-mutation safety
  (`gh_pr_checkout`/`gh_pr_push` behind `ctx.ui.confirm` with a headless fail-safe),
  guard hardening (boolean-cluster verb-shift and value-flag method-forgery), and
  control-char hygiene enforced across every gh/git spawn.

- **`salesforce`** bumped to v1.3.0 — `sf_exec` read-only guard (colon-grammar normalize,
  `apex run` and api-body blocks) + `sf_help`, 6-class error taxonomy, adversarial guard
  hardening (pflag cluster and value-flag method-forgery fixes), and a `sf_pipeline_report`
  test.

- **f5xc-github-ops** bumped to v2.3.1 — rename `local status` to
  `local http_status` in the sourced `gh-poll.sh` and `retry.sh`
  libs so the agent's polling and backoff helpers no longer fail
  with "read-only variable: status" when the calling shell is Zsh

- **f5xc-firecrawl** added v1.1.0 — self-hosted Firecrawl web scraping plugin with
  7 commands (scrape, batch-scrape, crawl, map, search, extract, llmstxt), a
  `web-scraper` skill, and a `firecrawl-operator` agent; no API keys required,
  runs against the local Firecrawl instance on port 3002

- **f5xc-devcontainer** bumped to v1.1.4

- **f5xc-github-ops** bumped to v2.1.3

- **f5xc-github-ops** bumped to v2.1.2

- **f5xc-github-ops** bumped to v2.1.1

- **f5xc-sales-engineer** bumped to v1.0.4

- **f5xc-devcontainer** bumped to v1.1.3

- **f5xc-console** renamed to **f5xc-platform** v2.0.0 — now covers both web console UI automation and REST API management with separate agents for each domain

- **f5xc-console** bumped to v1.0.5

- **f5xc-console** bumped to v1.0.4

- **f5xc-console** bumped to v1.0.3

- **f5xc-console** bumped to v1.0.2

- **f5xc-console** bumped to v1.0.1

- **f5xc-meddpicc** bumped to v1.0.2

- **f5xc-meddpicc** bumped to v1.0.1

- **f5xc-sales-engineer** bumped to v1.0.3

- **f5xc-sales-engineer** bumped to v1.0.2

- **f5xc-sales-engineer** bumped to v1.0.1

- **f5xc-repo-governance** renamed to **f5xc-github-ops** v2.0.0 —
  functional name reflecting GitHub operations automation purpose

- **f5xc-repo-governance** bumped to v1.3.3

- **f5xc-repo-governance** bumped to v1.3.2

- **f5xc-repo-governance** bumped to v1.3.1

## [1.0.0] - 2025-06-01

### Added

- **f5xc-docs-tools** plugin (v1.0.0) — MDX content
  validation skill with seven checks and `/review-mdx`
  command
- **f5xc-sales-engineer** plugin (v1.0.0) — Sales Engineer
  persona framework with four skills (sales-engineer,
  demo-executor, presenter, subject-matter-expert) and two
  agents (demo-housekeeping, demo-researcher)
- Marketplace manifest at `.xcsh-plugin/marketplace.json`
- Documentation site with plugin catalog, getting started
  guide, reference, and contributing guide
- Plugin validation CI workflow
