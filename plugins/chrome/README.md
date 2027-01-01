# Chrome Console

The Chrome plugin opens F5 Distributed Cloud Console Home and Audit Logs in a
separate Chrome window. Select an operating profile or verified managed tenant
with `/context`. Chrome uses that context's API token, so F5 Distributed Cloud
applies the same RBAC permissions as xcsh. Changing the context closes the
window.

```sh
xcsh plugin install chrome@f5-sales-demo-marketplace
xcsh plugin status chrome
```

An interactive install continues into setup through the Marketplace lifecycle.
Setup verifies a sandboxed Chrome launch and removes the test profile.
Run `xcsh plugin setup chrome --force` to check readiness again.

On macOS, run xcsh from your signed-in desktop session. Setup uses the
existing Google Chrome app in `/Applications` or `~/Applications`. If Chrome
is missing, install it through your approved software channel and rerun setup.

Ubuntu 24.04 defaults to a private Xvfb display. Installing missing packages
requires passwordless sudo. Package installers run unattended after the
Marketplace presents the commands. On an existing Linux desktop, add
`--display xorg` or `--display wayland` to a Home or Audit Logs command.

| Command                            | Result                                                       |
| ---------------------------------- | ------------------------------------------------------------ |
| `/chrome-console home`             | Opens Console Home                                           |
| `/chrome-console audit-logs 24h`   | Opens Audit Logs with the 24-hour range                      |
| `/chrome-console audit-logs 7d`    | Opens Audit Logs with the seven-day range                    |
| `/chrome-console inspect`          | Reads the current view and the supported links visible on it |
| `/chrome-console follow <link-id>` | Opens a link from the latest inspection                      |
| `/chrome-console close`            | Closes Chrome and releases the display and browser profile   |

The `chrome_console` tool gives the model the rendered title, headings, selected
time range and link labels. Credentials and the browser connection stay in xcsh.

## Browser diagnostics

Open a temporary Chrome window for the application's origin. Start capture to
load the origin or a same-origin path. The window starts blank so Chrome can
observe the first request. Reload in the same window to keep both navigations
in the current capture.

```text
/chrome diagnostics open https://app.example.test
/chrome diagnostics capture start <session-id> /checkout
/chrome diagnostics inspect network <capture-id> type=Script
/chrome diagnostics inspect network <capture-id> failed=true
/chrome diagnostics capture stop <capture-id>
/chrome diagnostics capture export <capture-id>
/chrome diagnostics close <session-id>
```

Use a session ID for status, DOM structure, accessibility roles, script elements,
storage usage, and performance. Use a capture ID for requests, console events,
browser issues, TLS evidence, and Client-Side Defense. Network filters accept
`origin=`, `type=`, `method=`, `status=`, and `failed=`. The matching count tells
you how many rows satisfy the filters. Inspection shows up to 30 rows.
Chrome reports independent frame and worker targets separately. Traffic from
those targets can be missing from the page's network capture.

The `xcsh_chrome` tool uses the same action and ID contract. To inspect
diagnostics setup, run `/chrome diagnostics status` without a session ID.
If Chrome is missing or cannot start, run `xcsh plugin status chrome` and
follow the reported setup steps.

Captures hold up to 1,000 requests and 100 console and browser events. The
workspace retains up to eight captures for an hour and clears them on
context switch, plugin reload, or xcsh exit. Closing the Chrome window frees
its temporary profile and private display. A stopped or interrupted capture
stays available for comparison within the current workspace. A top-level
navigation outside the selected origin closes the window. Third-party
subresources of the selected application can appear in the capture.

### Export and offline comparison

HAR export saves version 1.2 in a private directory and returns its path.
Export omits URL credentials, query strings, fragments, opaque path segments,
cookies, authorization headers, request and response bodies, and free-form
console values. The header allowlist preserves values such as content type
and cache directives. Policy headers show presence. The HAR records
interruption, truncation, and unavailable data.

To compare saved HAR files, import each file in the slash command. Import
scrubs the file again and ignores its claims about browser ownership. It can
show differences in the supplied data. Live CSD correlation requires a
capture from the current workspace.

```text
/chrome diagnostics capture import https://app.example.test /path/to/baseline.har
/chrome diagnostics capture import https://app.example.test /path/to/candidate.har
/chrome diagnostics compare <baseline-id> <candidate-id> --export
```

The comparison export includes script URLs, baseline script domains, header
differences, event counts, and request outcomes. For a screenshot, run
`/chrome diagnostics screenshot <session-id>` from a terminal with image
support. Review the visible viewport before pressing Enter to save or Escape
to discard. Screenshot pixels can include sensitive page content. Keep
exported files private and remove them after the review or evidence retention
period ends.

### Client-Side Defense

Select the authorized XC context and namespace before opening the application.
Capture over the period you want to correlate, stop it, and run
`/chrome diagnostics inspect csd <capture-id>`. The result distinguishes the
browser's HTTPS, instrumentation, and beacon observations from XC protected
domain registration, policy, observed script inventory and risk, telemetry
freshness, and visible alert-policy counts. A successful beacon response
describes what Chrome observed. Alert delivery requires independent evidence.
An interrupted capture, incomplete domain binding, or telemetry still waiting
for attribution yields an inconclusive result.

For baseline, mitigation, and restoration, stop and close each capture and open
the same origin in a fresh profile. Run the CSD inspection after every phase
while its XC configuration is current. Then run
`/chrome diagnostics compare <baseline-id> <candidate-id> <restoration-id> --export`.
The comparison reports whether the script domains seen in the baseline are
observed in the other phases. Use the exported comparison for script inventory
and header drift review.

### Deployment verification

Use `xcsh chrome verify scenario.json --json` to check an approved staging
origin from CI. One scenario defines same-origin paths and the required and
advisory checks. Each path starts in a fresh sandboxed Chrome profile.

Record a baseline report before deployment. Run the candidate or restoration
against that report to check for changes in the selected browser observations.
A required check that fails or is inconclusive returns a nonzero exit code.
Enable HAR export when you need sanitized offline network evidence.

See the [scenario format and supported metrics](https://github.com/f5-sales-demo/xcsh/blob/main/docs/en/integrations-deployment/chrome.mdx#how-do-i-verify-a-deployment).

### Fixture and release replay

`/chrome diagnostics fixture widget --preview` shows the expected difference.
Run without `--preview` to replay it. The shipped scenarios are `request-header`,
`response-cache`, `widget`, `cold-cache`, `slow-network`, and `offline`. Each run
compares a baseline and a variant in fresh profiles and serves a dummy checkout
only on loopback.

Use a pinned catalog and the paired xcsh source runtime for development.
On Ubuntu, run `bun test tests/chrome-integration.test.ts` in Marketplace and
the Chrome diagnostics, Console, and classification lifecycle tests in xcsh.
Set `XCSH_CHROME_CONSOLE_TEST=1` for the sandboxed Chrome cases. Exercise the
same workflows through a clean install in Herdr. Verify setup reaches Ready
and reruns successfully. Check both slash and model-selected actions, native
window focus, reload, Audit Logs, delegated and operating context RBAC, and
context-change teardown. Remove the test panes, profiles, displays, and
private capture files when the replay is complete.

For publication, verify the first official xcsh release that contains the
host capability before publishing the plugin with that minimum. Replay that
release and the exact plugin version on the managed MacBook with LiteLLM,
then on Ubuntu with Abliteration.
