# Chrome Console

The Chrome plugin opens F5 Distributed Cloud Console Home and Audit Logs in a
separate, read-only Chrome window. Select an operating profile or verified
managed tenant with `/context`. Changing the context closes the window.

```sh
xcsh plugin install chrome@f5-sales-demo-marketplace
xcsh plugin setup chrome
xcsh plugin status chrome
```

Ubuntu uses a private Xvfb display by default.
An interactive install continues into setup through the Marketplace lifecycle.
On Ubuntu 24.04, installing missing dependencies requires passwordless sudo.
Package installers run unattended after the Marketplace presents the commands.
Setup verifies a sandboxed Chrome launch and removes the test profile. Repeated
setup verifies readiness and skips package installation.

On an existing Linux desktop, pass `--display xorg` or `--display wayland`
to a Home or Audit Logs command to use that display.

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
