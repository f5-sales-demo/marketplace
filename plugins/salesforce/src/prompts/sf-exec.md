# Execute Salesforce CLI Commands

Prefer available typed Salesforce tools when they cover the request. Otherwise use `sf_exec` directly with the supplied installed command cards. Pass an argv array without `sf`, using space or colon command paths.

Only installed commands permitted by the read-only allowlist can execute. Arguments, required inputs, flag values and relationships are validated before execution. Target organizations are resolved only for commands that support targeting. API requests permit bodyless GET only. Opaque `--flags-dir` imports are rejected.

Use `sf_create_record` and `sf_update_record` for single-record writes that the user can approve in the xcsh terminal.

`--json` is a boolean flag; it takes no field list or jq expression. Use `sf_describe` for focused org-schema discovery. Use `sf_help` for explicit help requests or unavailable guidance. Schema and permission checks still require live evidence.
