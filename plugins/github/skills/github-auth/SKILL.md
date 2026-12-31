---
name: github-auth
description: Route GitHub authentication requests to xcsh's reviewed, human-only plugin setup flow.
user-invocable: false
---

# GitHub authentication

Authentication is owned by the generic integration lifecycle. Do not run GitHub login or credential-configuration commands from a model turn.

Ask the user to run `xcsh plugin setup github` in an interactive terminal. That command displays the immutable installer and login argv, required plugin dependencies, inherited environment-variable names, collected profile categories, and verification command before requesting confirmation.
Fresh GitHub.com sign-in uses device authorization and requests the scopes shown in the plan.
On SSH or a Linux host without a desktop, open the activation URL from the terminal in a browser on your computer.

Review the reported grant with `xcsh plugin status github`. Ordinary setup reuses existing credentials. Use `xcsh plugin setup github --force` to review an upgrade to a saved authorization. Update environment credentials at their source.

Never echo, request, log, persist, or place credential values in command arguments. Authentication-dependent tools must report `setup_required` with the same canonical setup command until the shared integration probe reports `ready`.
