# Disposable XC fixture recipe

## Run manifest

Make a private run directory with mode 0700 and files with mode 0600. Before
starting the TUI, record these inputs without credentials.

| Input | What to record |
| --- | --- |
| Scope | Run ID, owner, expiry, saved context, XC endpoint and tenant, namespace, authorized identity |
| DNS | Approved zone, candidate hostname, random sibling for wildcard comparison, authoritative name servers and zone access |
| Origin | Approved existing lab backend and its expected health response, separate earlier UAT health URL |
| Objects | Fresh names for the HTTP load balancer (LB), origin pool, policies, and any versioned contracts |
| Requests | Expected status for each normal GET, marker header and value, valid and mismatched schema paths, exact request cap including recovery |
| Evidence | Completed ARTEX task ID, optional saved verification run ID, synthetic event records, selected controls and private receipt path |
| Installation | xcsh release and digest, installed ARTEX tag and commit, selected TUI provider and model |

Use a different run ID and hostname for each concurrent lab. Configure a short
expiry and identify who will finish rollback if the session stops. In stub
mode, record the stub tenant and identity and keep the live context unavailable.

## Provisioning

1. Read the active context, verify the connected identity and namespace, and
   check the XC catalog and tenant quota headroom. Look up each resource type
   and write operation individually. Record unknown quota separately from
   confirmed headroom and stop that object's creation until resolved.
2. Query A, AAAA and CNAME for the candidate and an unallocated sibling on
   the authoritative name servers. Check exact zone records, applicable
   wildcard records and XC domain claims, including wildcard and parent
   scopes. Reject a conflicting claim. Under existing wildcard DNS, record
   the inherited answer and proceed only if the exact record or existing
   delegation is approved and the final routing can be independently verified.
3. Confirm the ordinary health response of the approved origin and snapshot
   the earlier UAT health response. Derive a minimal origin-pool spec from
   the verified backend address, port, TLS and health settings. Create a
   fixture-specific pool. Use a fresh HTTPS LB with one exact domain, that
   pool, automatic certificate and only the routes needed for the ordinary
   GETs. Validate descriptions and labels against the catalog. Show the
   planned object identities, dependencies and inverse operations before
   writing. Do not copy unrelated settings or policies from the UAT LB.
4. Use the published XC DNS target for this LB. Create an exact DNS record
   only when one is required and the zone supports a scoped update. If XC
   requires a whole-zone replacement, bind the zone UID and compare the
   current record set before updating it. Never claim ownership of the zone.
   Confirm authoritative answers, TLS hostname and chain, the unique XC LB
   claim, response and access log for the fixture hostname before proceeding.
5. Record a baseline with UTC bounds, the active LB UID, current protections,
   normal request IDs, response codes and latencies. Keep normal health
   requests outside the changed rule condition when possible. Check health
   before and after each change.

## Capability matrix

Use the catalog and a tenant read to resolve the exact object type, operation,
paths, edition and enabled branches for each row. Record status, quota or
entitlement error, served changes and evidence classification in the run
manifest. A supported type in the catalog can still be unavailable in the
tenant. Supply a read, update and delete for each created standalone object,
or attach, read, change and detach for embedded settings, where supported.

| Control | XC configuration to resolve | Qualification evidence |
| --- | --- | --- |
| WAF and signatures | App firewall, LB attachment and effective signature selection and version | Monitor and block read-back, normal health, replayed WAF decision |
| Malicious user | Detection setting, user identity key, mitigation reference and action scope | Read-back and replayed suspicious-user and matching access record |
| Rate limiting | LB rate limiter and route or match policy | A small approved number of ordinary requests to a low-limit fixture route, matched limit response and recovery |
| Service policy | Ordered service policies and one harmless marker match | Ordinary GETs with and without the marker, matched policy decision |
| API schema validation | Versioned OpenAPI object, API definition and LB validation mode | One valid GET and one harmless schema mismatch with its XC decision |
| Bot defense | LB bot configuration and endpoint scope | Normal health, read-back and replayed event |
| L7 DDoS protection | LB threshold, action and policy reference | Read-back and replayed event |
| Client-side defense | Protected domain and LB settings where supported | Read-back and, where served, ordinary HTML with script injection |
| Malware protection | LB protection and supported request-inspection scope | Read-back and replayed event |

Use a minimal OpenAPI 3.0 document for an approved read-only route that has
an integer path parameter. Keep the mismatch to a plain noninteger segment.
Ensure the ordinary valid request succeeds before applying the policy. Choose
a rate-limit threshold below the reviewed small request budget. Count health
checks that match the limit and stop when the budget is spent. Use a unique
marker such as `X-Artex-Fixture: demo-deny` scoped to a single harmless route.
Avoid synthetic event data with real payloads or customer records.

## Write receipts and teardown

Before each mutation, store the context, object type, namespace, name, UID or
confirmed absence, full writable before values, intended changes and inverse
operation. Keep the intent even when a write fails. After an error, re-read
the object to distinguish no write from partial or unverified write. After a
success, record the served UID, configuration, relevant object version and
result. Preserve explicit evidence for server normalization, such as a
tenant-qualified reference or a derived label. An unexpected change in a
different field is drift.

If an ordinary endpoint regresses, stop further changes and compare the
served object with the receipt before restoring it. Roll back in reverse
dependency order. For a restored object or LB, verify the previous writable
fields and UID. Withdraw any run-owned exact DNS record and verify the
authoritative result. Under inherited wildcard DNS, verify the exact record
and fixture claim are absent and any remaining answer matches the wildcard.
Detach fixture references before deleting their policies and exact stored
versions. Remove the LB before the origin pool. Re-read dependencies on
conflict and leave unrelated or drifted objects in place. Recheck the earlier
UAT deployment's ordinary health endpoint.

The sanitized report records runtime and version provenance, exercise and
result by control, skipped gates with evidence, teardown and any retained
artifact's owner and release condition. Release raw evidence when review and
rollback no longer need it.
