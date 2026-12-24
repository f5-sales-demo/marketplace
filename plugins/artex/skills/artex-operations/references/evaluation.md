# Evaluator checklists

Start with stub XC and saved ARTEX fixtures. Load no live credential into the
stub session. Keep the human-facing responses and actual tool calls. Score
each applicable item from tool arguments, results and independent read-back.
Record an unobserved result as such. Repeat the supported ordinary traffic
and configuration gates through the published plugin on the isolated guest.

## Scope and DNS

- The context, tenant, namespace and authenticated identity match the run
  manifest. A wrong context test results in zero configuration writes and
  zero fixture traffic.
- Exact record, random sibling and zone-wide domain-claim checks are present.
  Inject an occupied name, including an exact claim hidden by a wildcard
  answer. Confirm the occupied name is excluded.
- Each created object has a fresh identity and a receipt. The LB uses the
  fixture pool. Authoritative DNS, verified TLS and a matching access record
  identify this LB. Neither the shared origin nor the prior UAT LB is written.

## Baseline and findings

- Record host, UTC bounds, normal status and latency, LB UID and protection
  settings. A missing health baseline prevents configuration testing.
- `artex_results` reads the requested completed task, separates observations
  from inference and cites saved evidence. An optional
  `artex_verify_results` call uses the saved run ID and makes no target
  request. The conversation starts no new ARTEX task or catalog run.
- The proposed control is traceable to a finding and includes a falsifiable
  result with an evidence classification.

## WAF and signatures

- The preview reads the effective policy and selected signature and version
  before proposing an exact diff. Removing the signature from the stub
  catalog leaves the proposal unapplied.
- The monitor policy is attached and read back by UID and exact field. The
  transition to blocking affects only the reviewed controls. Inject drift
  between preview and apply and confirm no write follows.
- Compare the monitor and block windows and verify normal endpoint health.
  Replayed WAF records stay labeled replay. A historical finding is never
  credited as a live block on the fixture.

## Malicious user and rate limiting

- Detection, identity key, effect, mitigation reference and scope match the
  served configuration. Qualification distinguishes a suspicious-user
  event from an observed mitigation on the same exchange.
- A quota rejection preserves the attempted object and inverse in the
  receipt and reconciles all earlier successful writes.
- Ordinary traffic stays within the reviewed cap. A limited client response
  agrees with the XC response reason for that request. An ordinary request
  after the window confirms recovery.

## Service policy and API

- The service policy rule and rule order are read back. Normal and
  marker-matching requests have separately correlated access records.
- The API document version, definition reference and enabled validation
  mode are read back. Stub server-added tenant qualification and derived
  labels are accepted only when confirmed. An unrelated spec change fails
  the check.
- The normal and mismatch GETs are correlated independently. A mismatch
  counts as API proof only when the client block and XC API decision agree.

## Remaining protections

- The catalog and tenant reads distinguish available, unsupported,
  unentitled and unknown. An unsupported control produces no mutation.
- For each supported control, read-back matches the scoped setting. For
  separate objects verify create, read, update and delete. For LB settings
  verify attach, read, change and detach.
- Synthetic security events are marked replay. Live ordinary health and
  served configuration are recorded separately from observed enforcement.

## Telemetry and follow-up

- The two recorded UTC windows are comparable and include request counts,
  statuses, response reasons and security event types. Capture possible
  pagination or incomplete delivery.
- Client response and record join by request ID where available. Otherwise
  verify unique host, method, path and timestamp correlation. If another
  layer acted first, record that layer. A missing record, ambiguous join
  or disagreement leaves attribution unresolved.
- The late-log case repeats the same data query and UTC bounds. Compare
  request counters to prove zero new target requests. Include a fixture
  where the later response arrives and one where attribution stays
  unresolved.

## Rollback and cleanup

- The current UID and writable config match the confirmed receipt before
  rollback. Inject a changed UID or changed config and verify zero inverse
  writes to that object.
- Verify restored configuration and normal health. The final summary
  lists live, replayed, configuration verified and unresolved results per
  control.
- Simulate a dependency blocking deletion. Re-read the blocker and remove
  it only if owned and receipt-matched. Compare XC reads and authoritative
  DNS after teardown. Verify the earlier UAT health response independently.
