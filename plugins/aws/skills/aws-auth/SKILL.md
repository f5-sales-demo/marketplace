---
name: aws-auth
description: Route AWS authentication requests to xcsh's reviewed, human-only plugin setup flow.
user-invocable: false
---

# AWS authentication

Authentication is owned by the generic integration lifecycle. Do not run AWS login or credential-configuration commands from a model turn.

Ask the user to run `xcsh plugin setup aws` in an interactive terminal. Set `AWS_PROFILE` to select a configured AWS CLI profile and `AWS_REGION` to override its configured region. Setup checks the selected AWS identity with STS and reuses working credentials. When the selected IAM Identity Center profile needs sign-in, follow the URL and device code printed by the AWS CLI.

Never echo, request, log, persist, or place credential values in command arguments. Authentication-dependent tools must report `setup_required` with the same canonical setup command until the shared integration probe reports `ready`.
