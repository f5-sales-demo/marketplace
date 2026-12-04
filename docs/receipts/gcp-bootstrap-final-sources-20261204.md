# GCP final bootstrap source collection

Final bootstrap capture collected the original nodes sequentially. In the latest
installed campaign, the original creation reader completed, but only one node
finished its final refresh before the shared five-minute reserve expired.

Independent final node reads now run concurrently within that same reserve.
Each read retains its original callback, scope, input, token and Site identity
checks. Capture still waits for every result, retains every refusal and requires
complete coverage. The original operation and command bounds remain unchanged.

A failing-first delayed-I/O regression reproduced one fulfilled source and two
expired sources; concurrent collection completed all three without renewing the
reserve. Identity-refusal coverage also passed. Validation passed 57 original
bootstrap and creation safety tests with 489 assertions, 959 GCloud tests with
4881 assertions and one existing skip, three type checks, runtime/catalog builds,
the exact manifest validator and tracker generation. GCloud 1.7.168, Platform
6.3.97 and Terraform 2.4.266 contain the repair. Installed/live capture and the full
issue acceptance and publication gates remain open.
