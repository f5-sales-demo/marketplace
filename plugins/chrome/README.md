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
