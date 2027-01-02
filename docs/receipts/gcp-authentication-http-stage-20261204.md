# GCP authentication HTTP failure stages

Authentication failures now retain a safe code identifying refresh, inspection or
project access. This distinguishes rate-limited endpoints without recording a
token-bearing inspection URL. The original HTTP status and static public message
remain intact. Credential, principal, audience, scope and project checks, three
fixed endpoints, disabled retries, refused redirects, response limits and original
deadlines remain unchanged.

A failing-first regression verified all three failure stages and absence of tokens
and URLs. Validation passed 37 authentication/session/service cases with 209
assertions, 959 GCloud cases with 4893 assertions and one existing skip, three type
checks, runtime/catalog, exact manifest validation and tracker checks. Source
verification does not establish a successful current live authentication or HA
qualification. GCloud 1.7.169, Platform 6.3.98 and Terraform 2.4.267 contain the
additional diagnostic.
