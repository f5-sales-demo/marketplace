# Plugin presentation acceptance

The 25-plugin catalog uses the shared presentation API. Hosted tests use the current
xcsh development host. A coordinated change can select its xcsh feature branch,
and the job resolves that branch to one commit before installing or loading its
packages. The job follows xcsh main after the feature branch is removed.
[Historical foundation receipt](receipts/marketplace-1731-foundation-20261020.md)

Executable plugins provide
presentation data; xcsh owns terminal layout, preview policy, theme and fallback
rendering. Content and integration plugins use the shared message and lifecycle
surfaces.

## Reproducible synthetic checks

Use the Bun version selected by the repository CI installer.

```sh
bash scripts/check-ci-bun-lockfile-compatibility.sh
bash scripts/run-plugin-tests.sh
bash scripts/validate-plugins.sh
```

Local tests resolve the latest published xcsh once for the run. To test unpublished
host changes, set `XCSH_TEST_RUNTIME_ROOT` to the bootstrapped xcsh worktree’s
`packages/coding-agent` directory. The runner restores the plugin dependency
links after testing. Registration discovery and the isolated cloud CLI checks
exercise the same host.

The historical shared renderer regression suite and synthetic ANSI captures are in
[xcsh PR #4874](https://github.com/f5-sales-demo/xcsh/pull/4874). They cover
40, 76, 120 and 153 columns, both themes, symbol presets, expanded output,
renderer failures, Unicode, tables and lifecycle/setup controls.

## Installed catalog qualification

Use the catalog-driven observer and explicit per-plugin scenarios described in
[the shared contract](shared-presentation-contract.md#catalog-driven-qualification).
Fixture mode renders synthetic results through the published binary's real
`ToolExecutionComponent` and blocks tool execution. Service mode observes normal
dispatch under exact tool, argument and target restrictions. Review entrypoint
initialization and scenario semantics before either mode.

Inspect every exposed surface at 40/76/120/153 columns, collapsed/expanded,
dark/light and Unicode/ASCII/Nerd. Record each frame's findings. Native buffer
checks do not establish viewport scrolling, shell copying, progress advancement
or cleanup. Retain separate evidence for live appearance changes, cancellation,
shutdown, context replacement and late updates where progress exists.

Run safe shipped commands, skills and agent guidance separately, recording actual
tool choices, results and conclusions. Instructions rendered or read successfully
do not prove their workflow executed. Fixtures may cover mutating paths;
presentation acceptance does not authorize infrastructure changes, authentication,
meeting joins, destructive operations or external communications.

Verify release/tag identity, independently downloaded bytes and digests before
checking installed versions, files and resolved executables on Mac and Ubuntu.
Account-dependent service gates are deferred by user instruction.
Unsupported service hosts and missing credentials remain separate blockers with
an exact next action. Publish sanitized receipts and retain raw captures privately.
Update only canonical tracker IDs supported by current evidence; preserve prior
receipts and record explicit retirements. Keep #1579 open until every current gate
is VERIFIED or legitimately NOT APPLICABLE.

## Salesforce qualification and historical scenarios

Salesforce 2.3.15's completed qualification and historical receipts remain in the
[canonical tracker](marketplace-presentation-todo.md#plugin-salesforce).
Do not reopen or repeat them merely to qualify another plugin. Live Salesforce
service probes run only on the corporate MDM MacBook; Ubuntu installation and
fixture checks cannot establish Salesforce service access.

The 14 synthetic scenarios in `plugins/salesforce/benchmarks/prompts.json` cover
project evidence, account ambiguity, opportunity details, all six tools, partial
results, unavailable orgs and the read-only guard. Use the fixture Salesforce CLI
for those scenarios; it does not provision or modify infrastructure.

Use identical model, theme, Salesforce context and viewport for installed,
Bun development and packaged comparisons. Live reads:

```sql
SELECT COUNT(Id) total FROM Opportunity WHERE Id = null
```

The collapsed result must show `total = 0`. Query
`DefinitelyMissingDemoField__c` to check readable error guidance. Exercise org
display, describe, pipeline report, help and exec; expand, scroll and resize the
transcript. Review setup commands and cancel the review without executing setup.

Live output is kept outside the repository. Public renderer fixtures use
synthetic identities and records.
