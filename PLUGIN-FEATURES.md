# Marketplace plugin feature parity

## GitHub features and their Azure equivalents

This inventory follows Marketplace first-parent history through `f4544b5f` and the
xcsh integration and Person changes through `ca61b545a`. The Azure starting point
is plugin 4.6.7. The Ubuntu baseline at that Marketplace revision passed all
287 Azure tests with Bun 1.5.0.

| Shipped GitHub feature | Source | Azure equivalent and acceptance |
| --- | --- | --- |
| Typed repository, issue, PR, Actions and search tools. Direct CLI execution, writable operations with reviewed boundaries, raw execution and help. | [#499](https://github.com/f5-sales-demo/marketplace/pull/499), [#800](https://github.com/f5-sales-demo/marketplace/pull/800), [#802](https://github.com/f5-sales-demo/marketplace/pull/802), [#811](https://github.com/f5-sales-demo/marketplace/pull/811), [#819](https://github.com/f5-sales-demo/marketplace/pull/819), [#1022](https://github.com/f5-sales-demo/marketplace/pull/1022) | AZ-04. Exercise typed subscription, resource group, resource, VM, Resource Graph and Activity Log tools, plus help and read-only `az_exec`. Verify literal argument delivery, KQL and JMESPath, error routing and retained evidence. |
| GitHub Ops rate-limit polling, retry, time budgets, installer and status, bundled workflow agents and skills. The renamed separate plugin was folded into the native GitHub plugin. | [#555](https://github.com/f5-sales-demo/marketplace/pull/555), [#559](https://github.com/f5-sales-demo/marketplace/pull/559), [#1068](https://github.com/f5-sales-demo/marketplace/pull/1068) | AZ-04 and AZ-05. Verify Azure throttling guidance and resource coverage. Keep Customer Edge discovery, inventory, cloud-init analysis, plan, apply, status and diagnose in the Azure plugin. |
| Typed Git/PR workflow stages, CI polling and report, merge-queue handling, protected-base checks, post-merge branch/worktree cleanup, and advisory lifecycle guidance. | [#1068](https://github.com/f5-sales-demo/marketplace/pull/1068), [#1296](https://github.com/f5-sales-demo/marketplace/pull/1296), [#1379](https://github.com/f5-sales-demo/marketplace/pull/1379), [#1386](https://github.com/f5-sales-demo/marketplace/pull/1386) | AZ-05. Verify CE create, partial failure, cancellation, resume, status, diagnosis, teardown and brownfield restoration, with plan binding, fresh observations and explicit approvals. Repository operations, issue and PR search, workflow control, merge queues and Git cleanup are GitHub-specific. Azure keeps its own provisioning and ownership gates. |
| Setup wizards, CLI status and agents evolved into an integration lifecycle with reviewed setup, status, credential reuse and installed receipts. Host-owned TypeBox supports cached installed extensions. | [#501](https://github.com/f5-sales-demo/marketplace/pull/501), [#521](https://github.com/f5-sales-demo/marketplace/pull/521), [#550](https://github.com/f5-sales-demo/marketplace/pull/550), [#1344](https://github.com/f5-sales-demo/marketplace/pull/1344), [#1350](https://github.com/f5-sales-demo/marketplace/pull/1350), [#1382](https://github.com/f5-sales-demo/marketplace/pull/1382), [xcsh #3996](https://github.com/f5-sales-demo/xcsh/pull/3996) | AZ-02. Keep `xcsh plugin setup azure` and host TypeBox. Verify lifecycle registration and the 23.8.0 floor. Exercise install, setup, uninstall and reinstall from the installed cache. |
| Deterministic manifests and versions, credential-free fixture tests, catalog readiness and lifecycle documentation. | [#879](https://github.com/f5-sales-demo/marketplace/pull/879), [#1027](https://github.com/f5-sales-demo/marketplace/pull/1027), [#1111](https://github.com/f5-sales-demo/marketplace/pull/1111), [#1117](https://github.com/f5-sales-demo/marketplace/pull/1117), [#1496](https://github.com/f5-sales-demo/marketplace/pull/1496), [#1500](https://github.com/f5-sales-demo/marketplace/pull/1500), [#2008](https://github.com/f5-sales-demo/marketplace/pull/2008) | AZ-02 and AZ-04. Validate generated catalog and tracker, run hermetic tests, and bind installed verification to the merged revision, plugin version and verified runtime. |
| Shared presentation with scoped summaries, exact command evidence, full expanded results, literal values and stable viewport qualification. Intent libraries route natural-language requests to plugin capabilities. | [#1528](https://github.com/f5-sales-demo/marketplace/pull/1528), [#1538](https://github.com/f5-sales-demo/marketplace/pull/1538), [#1693](https://github.com/f5-sales-demo/marketplace/pull/1693), [#1696](https://github.com/f5-sales-demo/marketplace/pull/1696), [#2064](https://github.com/f5-sales-demo/marketplace/pull/2064), [xcsh #4907](https://github.com/f5-sales-demo/xcsh/pull/4907), [xcsh #5014](https://github.com/f5-sales-demo/xcsh/pull/5014) | AZ-04. Verify scoped Azure findings, pagination, empty and partial results, exact argv and complete sanitized evidence in expansion. Replay the installed viewport with the current xcsh release. |
| Separate GitHub account and email integrations. Email scope recovery evolved into one reviewed device sign-in with an SSH-visible URL, credential reuse, and scope verification. | [#2048](https://github.com/f5-sales-demo/marketplace/pull/2048), [#2062](https://github.com/f5-sales-demo/marketplace/pull/2062), [#2074](https://github.com/f5-sales-demo/marketplace/pull/2074) | AZ-02. Make `azure_resource_graph` the setup and readiness target. Verify distinct CLI, authenticated account and Resource Graph checks, skip satisfied prerequisites, exercise one foreground device login and verify the selected tenant and subscription. GitHub's OAuth scope contract is provider-specific. |
| GitHub contributes account identity, verified emails, profile link and allow-listed profile fields to Person. xcsh normalizes mail and deduplicates account rows and answers local identity questions. The separate GitHub repository hint carries working-directory context. | [#2076](https://github.com/f5-sales-demo/marketplace/pull/2076), [xcsh #3954](https://github.com/f5-sales-demo/xcsh/pull/3954), [xcsh #6855](https://github.com/f5-sales-demo/xcsh/pull/6855), [xcsh #7199](https://github.com/f5-sales-demo/xcsh/pull/7199), [xcsh #7246](https://github.com/f5-sales-demo/xcsh/pull/7246) | AZ-03. Retain the `azure` contributor and existing account keys. Verify human, service and unknown principals, optional scoped Entra claims, denied directory access, case-insensitive duplicates, scope changes, provenance, local `whois` and forget. Remove the previous automatic Azure identity hint. |

The [GitHub source receipt](docs/receipts/github-1691-source-20261020.md) and
[installed receipt](docs/receipts/github-1695-installed-20261020.md) track source,
artifact and installed acceptance separately. Azure additionally tracks its
authorized subscription reads and Customer Edge fixture results.

## Recommended plugin parity

The recommended set comes from the [catalog at 04465568](https://github.com/f5-sales-demo/marketplace/blob/04465568cdbb0e8d0df1f41fd5979cbd898a9ae1/.xcsh-plugin/marketplace.json).
The immutable [Azure 4.7.6](https://github.com/f5-sales-demo/marketplace/releases/tag/azure/v4.7.6)
and [GitHub 3.4.2](https://github.com/f5-sales-demo/marketplace/releases/tag/github/v3.4.2)
releases define the reference for setup, Person, scoped tools and presentation, and recovery.
Keep repository CI, pull request, and merge-queue workflows specific to source-control plugins.
Only add repository operations supported by the plugin and requested below.

### Acceptance shared by the five plugins

- [x] Setup and readiness. Separate missing prerequisites, authentication, scope failures, and optional capabilities. A ready install and reinstall execute zero setup effects.
  A missing prerequisite runs each required install step once. An expired or missing session uses at most one provider-native sign-in when the needed interaction is available. With stdin closed, complete or return actionable guidance without waiting for input.
- [x] Person. Keep stable provider account keys. Classify each principal from provider evidence and label the origin of optional human claims.
  Exercise denied access, changed scope, deduplication, provenance, and selective forget. Check that model context receives no automatic identity hints. Apply the runtime's Person lifecycle tests where collection exists.
- [x] Tools and presentation. Exercise literal argv, explicit scope, cancellation, throttling, and empty, partial, and failed results. Show scope and findings by default and complete sanitized evidence on expansion.
  Test secret flags in separate and inline forms, nested fields, stdout, and stderr before results reach model context or the UI.
- [x] Recovery. Where the plugin owns a multi-step write, exercise durable checkpoints, fresh observation before retries, cancellation, ownership checks, and cleanup. Keep the platform's existing guarded or unqualified capability outcomes.

### AWS 2.3.8

| Capability and entry point | Baseline gap | Acceptance | Source evidence |
| --- | --- | --- | --- |
| Setup and readiness through integration `aws` | STS and SSO setup invoke the CLI without explicit profile or region. Verification has no identity drift test. | Reuse a ready profile, allow one needed SSO login, and reject changed profile, account, or region before the next operation. | [x] [Implementation issue](https://github.com/f5-sales-demo/marketplace/issues/2086) |
| Person through the `aws` integration profile mapping | The ARN supplies a principal classification and the account ID is available. An automatic identity hint exposes account details to model context. | Preserve IAM user and assumed-role account keys and associations. Verify provenance, deny or omit unavailable human claims, and remove the auto hint. | [x] [Entry point](plugins/aws/src/index.ts) |
| `aws_sts_whoami`, `aws_ec2_describe_instances`, `aws_s3_ls`, `aws_compute_discover`, `aws_exec`, and `aws_help` | Profile and region depend on ambient CLI state. Raw evidence needs secret and failure-path coverage. | Test shared scoped presentation. Check account and region in applicable results and compare sanitized expansion with the executed command and response. | [x] [AWS presentation cases](docs/marketplace-presentation-todo.md#plugin-aws) |
| `aws_ce_plan`, `aws_ce_apply`, `aws_ce_status`, and `aws_ce_diagnose` | Apply receives an execution signal and drops it before the provider lifecycle. | Cancel after a provider effect. Verify fresh observation and passive diagnosis, resume without duplicate effects, and restore pre-existing state and remove only owned resources in fixtures. | [x] [CE tests](plugins/aws/test/ce) |

### Google Cloud 1.6.8

| Capability and entry point | Baseline gap | Acceptance | Source evidence |
| --- | --- | --- | --- |
| Setup and readiness through integration `gcloud` | Active local CLI configuration can report ready without proving access to the target project. | Probe the explicit project. Exercise denied access, project drift, expired credentials, one needed login, and unattended behavior. | [x] [Implementation issue](https://github.com/f5-sales-demo/marketplace/issues/2087) |
| Person through the `gcloud` integration profile mapping | Classification treats all identities outside a service account suffix as humans. The automatic context hint carries account data. | Preserve existing account keys. Identify service and impersonated principals and require authoritative evidence for human claims. Verify provenance and remove the auto identity hint. | [x] [Entry point](plugins/gcloud/src/index.ts) |
| `gcloud_projects_list`, `gcloud_compute_instances_list`, `gcloud_storage_buckets_list`, `gcloud_config_list`, `gcloud_exec`, and `gcloud_help` | Test gaps include explicit effective project versus CLI defaults and sanitized raw results. | Exercise explicit project and region or zone where relevant. Verify literal argv, cancellation, scoped previews, and safe expansion for typed and raw paths. | [x] [Google Cloud presentation cases](docs/marketplace-presentation-todo.md#plugin-gcloud) |
| `gcp_compute_discover`, `gcp_ce_inventory`, `gcp_ce_plan`, `gcp_ce_status`, and `gcp_ce_diagnose` | Read and plan paths exist, with separate qualification gates for CE writes. | Replay discovery, plan, status, and passive diagnosis with explicit project and region. Verify the existing gated outcomes for apply, upgrade, failover, and teardown. Write recovery is inapplicable when a capability admits zero effects. | [x] [CE tests](plugins/gcloud/test/ce) |

### GitLab 1.5.7

| Capability and entry point | Baseline gap | Acceptance | Source evidence |
| --- | --- | --- | --- |
| Setup and readiness through integration `gitlab` | Login specifies GitLab.com, while the account verification call can follow ambient host selection. | Verify auth and project scope at GitLab.com. A host mismatch triggers zero logins or writes. Project selection stays project-scoped. | [x] [Implementation issue](https://github.com/f5-sales-demo/marketplace/issues/2088) |
| Person through the `gitlab` integration profile mapping | A missing bot field defaults to human. | Preserve the numeric ID and classify human, bot, and unknown from the authenticated account. Verify allowed claims, provenance, denial, and selective forget. | [x] [Entry point](plugins/gitlab/src/index.ts) |
| `glab_issue_list`, `glab_issue_view`, `glab_search`, `glab_exec`, and `glab_help` | Merge request and pipeline list and detail lack typed read tools. | Add those four reads through the existing CLI layer. Verify explicit project precedence, page traversal, partial results, cancellation, permission failures, and rate limits. | [x] [GitLab presentation cases](docs/marketplace-presentation-todo.md#plugin-gitlab) |
| Recovery | The new surfaces are read-only. Raw execution does not own a multi-step project mutation. | Mark durable write recovery inapplicable. Verify cancelled reads do not retry after cancellation. | [x] [Tool tests](plugins/gitlab/test/tools) |

### KVM 3.2.6

| Capability and entry point | Baseline gap | Acceptance | Source evidence |
| --- | --- | --- | --- |
| Setup and readiness through integration `kvm` and controller setup status | Runtime readiness and catalog metadata need to match the full controller host and dependency contract. | Verify Ubuntu 24.04 x86-64, KVM, libvirt, and Platform requirements. Exercise missing context and passwordless sudo before writes. Run with stdin closed. | [x] [Implementation issue](https://github.com/f5-sales-demo/marketplace/issues/2089) |
| Person | KVM collects no provider account. | Inapplicable. Verify the integration declares no profile fields and cached load registers no collector. | [x] [Entry point](plugins/kvm/src/index.ts) |
| `kvm_smsv2_readiness`, `kvm_smsv2_status`, and the controller tool surface | Controller calls need cancellation propagation and installed host qualification. | Verify cached registration with Platform. Check useful and sanitized evidence for ready, unavailable, and unsupported hosts. Pass TypeScript tests at the declared runtime floor. | [x] [KVM presentation cases](docs/marketplace-presentation-todo.md#plugin-kvm) |
| `kvm_smsv2_deploy`, `kvm_smsv2_reconcile`, `kvm_smsv2_status`, and `kvm_smsv2_destroy` | The TypeScript entry point invokes the controller synchronously. | Test signal propagation, interruption, durable state, rollback, and owned-resource cleanup in Linux controller fixtures. | [x] [Controller tests](plugins/kvm/scripts/tests) |

#### KVM host acceptance

Unsupported hosts are an expected setup outcome. The signed xcsh 36.0.4 Mac checks used the KVM 3.2.7 candidate with Platform installed in isolated profiles. The managed MacBook also replayed the published plugin. The release preserved the candidate's host readiness code and manifest used on the iMac. On the NUC, controller fixtures cover admitted setup and recovery after environment checks.

| Host | Expected setup outcome | Observed evidence |
| --- | --- | --- |
| Managed MacBook | `unavailable/unsupported_host` and zero setup steps. | CLI setup returned the expected outcome. Both temporary plugin caches were removed. |
| ARM64 iMac | `unavailable/unsupported_host` and zero setup steps. | Verified the official DMG and signatures, replayed CLI setup, ejected the image, and removed the fixture. |
| Ubuntu 24.04 x86-64 NUC | Pass the KVM, libvirt, and passwordless sudo checks. Evaluate Platform authentication before any setup effect. | Native prerequisites passed. The controller reported `setup_required/not_authenticated` in the credential-free fixture and created no state. Marketplace setup returned the missing dependency with zero steps. |

### Salesforce 3.2.4

| Capability and entry point | Baseline gap | Acceptance | Source evidence |
| --- | --- | --- | --- |
| Setup and readiness through integration `salesforce` | Salesforce CLI browser login and org display exist. Setup copy and some failure classification need verification. | Reuse the authenticated org, run one browser login when necessary, and check stale org, permission, network, and throttling outcomes independently. | [x] [Implementation issue](https://github.com/f5-sales-demo/marketplace/issues/2090) |
| Person and reviewed private configuration through the `salesforce` integration | Profile mapping and reviewed apply exist. Acceptance must cover account changes between review and apply. | Verify human and automated principals, provenance, cancellation, changed org before save, and one validated apply per submission. | [x] [Private configuration tests](plugins/salesforce/test/private-configuration.test.ts) |
| `sf_org_display`, `sf_describe`, `sf_query`, `sf_pipeline_report`, `sf_exec`, and `sf_help` | Existing shared presentation needs regression coverage at the declared floor and installed release. | Exercise literal argv, scoped reads, partial results, sanitized evidence, and cancelled calls. Run authorized live reads on the managed MacBook. | [x] [Salesforce presentation cases](docs/marketplace-presentation-todo.md#plugin-salesforce) |
| Guarded `sf_create_record`, `sf_update_record`, and private configuration | Reviewed writes exist. The plugin does not own a resumable infrastructure workflow. | Use fixtures for guarded writes, review-time scope binding, cancellation, and single apply. Mark multi-step infrastructure recovery inapplicable. | [x] [Guarded write tests](plugins/salesforce/test/tools/sf-write.test.ts) |

### Delivery and installed evidence

Record the exact source head, test runner versions, and passing or blocked test cases.
Verify the release tag is immutable and resolves to the merge commit. Marketplace plugin
releases have no uploaded binaries. Use the SHA-256 of
`git archive --format=tar TAG plugins/PLUGIN` as the released plugin content digest.
Use a verified current xcsh executable and compare the cached plugin bytes with that release
before exercising install, setup, uninstall, and reinstall. Verify that task-owned state is
removed after the last test.

<!-- markdownlint-disable MD013 -->

| Plugin | Source, hermetic suites, and runtime floor | Merge | Immutable release and SHA-256 | Installed lifecycle | Authorized service or controller checks | Cleanup |
| --- | --- | --- | --- | --- | --- | --- |
| AWS | 196 plugin tests at 23.9.3 and 197 after the Person repair at 23.8.0. Shared lifecycle 83/83 at integration. Shell 17 passed, one existing skip. | [cadb7de3d23aaecb3fb19598ca3afbbb581276f5](https://github.com/f5-sales-demo/marketplace/pull/2094) | [2.4.0](https://github.com/f5-sales-demo/marketplace/releases/tag/aws/v2.4.0) · `039e6e8503fd55f11e2b85cce5f86acb69f3e4cc55e5e241433b98263b0b500b` | Two install, ready status, setup, and uninstall cycles from the published cache on NUC xcsh 36.0.4 with fixtures. Zero setup effects. | Candidate source used the saved demo identity for STS, EC2, S3, and raw EC2. CE recovery used fixtures. The published Person API forgets the entire accounts field while retaining other selected properties. | NUC fixture and Ubuntu delivery worktree removed. |
| Google Cloud | 198 plugin tests at 23.8.0 and the development runtime. Shared lifecycle 82/82. Shell 17 passed, one existing skip. | [1c176ca97c0d2e63897fc0b97d7ee367e7246a98](https://github.com/f5-sales-demo/marketplace/pull/2093) | [1.7.0](https://github.com/f5-sales-demo/marketplace/releases/tag/gcloud/v1.7.0) · `9d9cc5c12d637ed71e0e3bbf98ee8f87f7a835bc8a3e72680d4af0bc0b6e807d` | Two install, ready status, setup, and uninstall cycles from the published cache on NUC xcsh 36.0.4 with fixtures. Both Ubuntu candidate cycles reached ready with the authorized saved profile. | Candidate source passed authorized project, compute, storage, raw CLI, Customer Edge discovery, status, passive diagnosis, and UserInfo reads. | NUC fixture and Ubuntu delivery worktree removed. |
| GitLab | 81 plugin tests at 23.5.1 and the development runtime. 18 shell checks and six shared GitLab lifecycle checks passed. | [be24320baaa97d0243541828c5db9a27442657b5](https://github.com/f5-sales-demo/marketplace/pull/2092) | [1.6.0](https://github.com/f5-sales-demo/marketplace/releases/tag/gitlab/v1.6.0) · `69d8ae03108a400f3a15aa7eda8f340001dca3413f0fd0741623c92a6394686f` | Two install, ready status, setup, and uninstall cycles from the published cache on NUC xcsh 36.0.4 with fixtures. Zero setup effects. | Blocked. The saved GitLab.com OAuth grant returned `invalid_grant` during a fresh identity read. | NUC fixture and Ubuntu delivery worktree removed. |
| KVM | 26 plugin tests at 23.5.1 and the development runtime. 111 Linux controller tests, seven shell and cache checks, and two shared lifecycle checks passed. | [dbf15de8d95c4853f35d1ea0cb16f0ce9f30b5d2](https://github.com/f5-sales-demo/marketplace/pull/2096) | [3.2.7](https://github.com/f5-sales-demo/marketplace/releases/tag/kvm/v3.2.7) · `d59e3efb7f046799fdcc75116232f411b6001289454c91ef801418ac98b6df8a` | Two installs from the published cache on the NUC included Platform. Setup reported the missing dependency with zero steps. The managed MacBook replayed the released cache and reported `unsupported_host` with zero steps. | NUC verified Ubuntu 24.04 x86-64, KVM, system libvirt, passwordless sudo, and artifact hashes. With no Platform credentials, the exact controller archive reported `setup_required/not_authenticated` and created no state. | MacBook, iMac, and NUC fixtures and the Ubuntu delivery worktree removed. |
| Salesforce | 429 plugin tests at 25.2.0 and the development runtime. Shared lifecycle 82/82, 30 shell checks, and 95 tests associated with the shared qualifier passed. | [228ef62209252240de1a33bed578b47eba1b077a](https://github.com/f5-sales-demo/marketplace/pull/2095) | [3.2.5](https://github.com/f5-sales-demo/marketplace/releases/tag/salesforce/v3.2.5) · `28f87b97d6c5462ce79a3d568a8a87eb83e5d4e46690929c62df60c33f793e6d` | Two install, ready status, setup, and uninstall cycles from the published cache on the managed MacBook. Setup reported zero effects on xcsh 36.0.4. | The existing org reached ready on the released plugin. Independent Salesforce CLI org display, User describe, and own-user SOQL passed in the same org. | MacBook fixture and Ubuntu delivery worktree removed. |

<!-- markdownlint-enable MD013 -->
