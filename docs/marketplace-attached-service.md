# Attached Marketplace service observation

Use `MARKETPLACE_CAMPAIGN_MODE=attached-service` for an installed service replay with exact tool calls and full
shipped guidance reads. The runtime loads the installed plugin and owns its registrations. The observer limits
one turn and journals its actual execution. The existing fixture, command and guidance observer paths still use
their existing modes.

## Prepare the replay

Verify the published runtime, the immutable plugin release and the installed tree against that release. Use a
task-owned project install, a private capture directory, and the authorized service account. Verify the
effective service scope independently. The observer checks that the selected registry has one matching
installation and binds its version and canonical paths to the externally verified release source SHA in the
journal.

Write a private scenario. The example below uses a Salesforce default-org read. Substitute the SHA-256 of the
exact installed guidance file. The installed tool accepts an omitted `target_org` and an exact empty string as
the same default scope. Review both wire forms against the released source and the bound default org before
using this scenario.

```json
{
  "id": "salesforce-cli-operator-defaults",
  "guidance": ["agents/cli-operator.md"],
  "guidanceOptions": [{}, {"sel": ""}, {"timeout": 20}, {"sel": "", "timeout": 20}],
  "calls": [
    {"tool": "sf_org_display", "args": {}},
    {"tool": "sf_org_display", "args": {"target_org": ""}}
  ],
  "sequence": [
    {"kind": "guidance", "path": "agents/cli-operator.md", "sha256": "<installed-guidance-sha256>"},
    {"kind": "tool", "tool": "sf_org_display"}
  ]
}
```

Each tool name and guidance path appears once in the sequence. Exact argument variants for a tool share that
tool's one-use step. A guidance step advances only when the matching execution returns the full reviewed bytes.
An admitted execution that fails or cannot be matched or recorded ends admission for the turn.

## Launch and inspect

Run the verified executable from the isolated project. Supply each declared entry point from the installed
plugin as its own `--extension` argument. In the Salesforce example the installed `package.json` declares
`src/index.ts`.

```sh
MARKETPLACE_CAMPAIGN_MODE=attached-service \
MARKETPLACE_CAMPAIGN_ROOT="$capture" \
MARKETPLACE_CAMPAIGN_PLUGIN="$installed" \
MARKETPLACE_CAMPAIGN_NAME=salesforce \
MARKETPLACE_CAMPAIGN_SCENARIO="$scenario" \
MARKETPLACE_CAMPAIGN_REGISTRY="$registry" \
MARKETPLACE_CAMPAIGN_SOURCE="$verified_release_commit" \
  "$xcsh_bin" --no-session --no-extensions --no-skills --no-rules --no-memories \
    --tools read,sf_org_display \
    --extension "$installed/src/index.ts" \
    --extension "$marketplace_checkout/scripts/observe-marketplace-campaign.ts"
```

Keep the driver bound to the original process, terminal and session context for the entire replay. A session
switch, branch or repeated start closes admission and discards pending execution evidence. Treat
`session_switch`, `session_branch`, `session_start_repeated` and `session_shutdown` as stop signals. xcsh
36.0.4 can drop the explicitly loaded observer when it reconstructs a session with extension discovery
disabled, so a replaced session may emit no observer event. Stop the driver before sending any further
prompt when the session or context changes. Start a fresh process with the explicit extensions and a new
private capture directory, then repeat the observer, native readiness and arm checks below before sending
a prompt.

1. Confirm `observer_loaded` in the private journal. In that same terminal run `/plugins status salesforce` and
   inspect the actual ready result. Status in another process does not warm the session's readiness cache.
2. When the selected plugin is ready, run `/marketplace-campaign-arm salesforce`. The operator or terminal
   driver verifies the native readiness result before arming. The observer checks the exact active tools and
   records its `ready` event.
3. Send one reviewed prompt that reads the exact installed guidance file then requests the current default org's
   read-only status. Compare admitted calls and matching results with the requested scope and check
   `agent_end.completedSteps` equals `agent_end.expectedSteps`. Verify the recorded command evidence against the
   actual conclusion.
4. Inspect the original collapsed tool card and final answer in the owned terminal. For the Salesforce defaults
   gate, verify connected status, current default scope, and any consequential warning or unknown. The observer
   uses the original transcript because xcsh 36.0.4 only exposes registered tool names to extensions. Preserve
   raw results privately and publish sanitized findings only.
5. End the session with `/marketplace-campaign-exit`, verify shutdown, and remove the task-owned install and
   private scratch evidence when its retention condition is met.
