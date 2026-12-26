---

name: chrome-console
description: Open or inspect Console Home and Audit Logs in read-only Chrome using the active xcsh context.
---

Use `chrome_console` when the user asks what Chrome renders in the F5 Distributed
Cloud Console. Open `home` or `audit-logs`. Audit Logs accepts `24h` and `7d`.
Report the range from the tool result when the browser displays one. Treat
page labels and headings as evidence from the active tenant.

To navigate, select a link ID returned by the latest inspection. If xcsh
reports a missing or changed context, ask the user to select the intended
profile or managed tenant with `/context`. Close the Chrome session when the
user asks to close it.
