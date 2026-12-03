# Original Google ADC authentication transport

Issue: <https://github.com/f5-sales-demo/marketplace/issues/1559>.

Two actual Terraform preparation attempts refused with Google ADC HTTP 429
before a creation plan or apply. The exact frozen original ADC snapshot then
passed refresh, principal/audience/scope inspection and project access through
the installed Google SDK without changing that snapshot. The independently
verified CLI credentials use a different client, so their success alone did not
establish the original ADC path.

The original ADC reader now uses the installed Google auth SDK HTTP transport.
It keeps the same fixed endpoints, credential bytes, principal/client/scope
checks, original input guards, lifetime bounds, five-minute freshness and
60-second request limits. HTTP responses stream under the original 64-KiB bound;
redirects and retries remain disabled. Original HTTP and closure failures are
retained together, and unresolved closure cannot extend the owning deadline.
No credential cache, corporate network, TLS trust or permission setting changes.

Transport, source and installed checks do not establish live runtime admission,
guest/HA health, typed cleanup, traffic or publication. Fresh installed
qualification remains required; original failures remain private and unchanged.

The pinned SDK is packaged as one generated dependency bundle with its license
and transitive notices. Each standalone plugin includes that required bundle;
application source and generated application code retain their linter checks.
The existing dependency boundary excludes upstream dependency code from those
application linter rules. No repository linter configuration is changed.

Validation: original missing-SDK metadata and response-closure regressions were
reproduced before the change. Current checks passed 88 authentication/session/
reader cases, 957 GCloud cases (one skipped), three typechecks, SDK-separated
runtime build, catalog/dependency checks and three packaged admission cases.
The long original Terraform suite was retained and its six environment failures
were separately resolved; it was not repeated. Live admission remains open.
