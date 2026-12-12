# XC protection map

The catalog runs one suite per F5 Distributed Cloud protection layer. Each row
names the suite, the payloads that expect a verdict, the signal that confirms
the layer acted, and the template `artex_remediate` applies when the suite fails.
Verdicts come from the response; the signal column is what the report's XC
telemetry section can add.

| Layer                    | Suite            | Expected verdicts                                                                                             | XC signal                                                                                    | Remediation template                                                                             |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| App firewall (WAF)       | `waf`            | `blocked` for SQL injection, XSS, traversal, LFI, command injection, XXE, and SSTI                            | Access log `rsp_code` of 403 for the payload's request, alongside a 200 baseline             | App firewall in blocking mode, attached through `spec.app_firewall`                              |
| API protection           | `api`            | `altered` for schema violation and oversized body; `blocked` for SQLi in JSON; `passed` where no rule applies | Access log `rsp_code`; a `blocked` verdict shows the app firewall inspected the JSON body    | Stored `swagger` object, `api_definitions` reference, `validation_mode_active.enforcement_block` |
| Bot defense              | `bot`            | `blocked` for a known scanner and a headless browser; `passed` for a header anomaly                           | Access log `rsp_code`; blocking only appears when bot defense enforces rather than monitors  | `spec.bot_defense` with JS insertion and a protected endpoint per payload                        |
| Rate limiting            | `rate_limit`     | `blocked` once a 429, 403, or 406 appears in the burst                                                        | Access log `rsp_code` histogram showing 429 among the 200s                                   | One `spec.api_rate_limit.server_url_rules[]` entry at 5 per second for the base path             |
| L7 DDoS mitigation       | `ddos_l7`        | `passed` at demo scale; `blocked` when mitigation rejects half the burst                                      | Access log `rsp_code` histogram over the burst window                                        | `spec.l7_ddos_protection` with the default threshold and block mitigation                        |
| Client-side defense      | `csd`            | `present` when `__imp_apg__` or a `zeronaught` reference is in the served HTML                                | A browser run is required to observe the `dip` beacon; HTML inspection proves insertion only | `spec.client_side_defense.policy.js_insert_all_pages` and root-domain registration               |
| Malicious-user detection | `malicious_user` | `blocked` once the policy rejects the sequence; `passed` while attempts are still served                      | `app_security/suspicious_user_logs` records for the virtual host                             | `malicious_user_mitigations` policy plus `spec.malicious_user_mitigation`                        |
| Malware protection       | `malware`        | `blocked` when the EICAR upload is rejected; `blocked-prerequisite` otherwise                                 | Access log `rsp_code`; the origin must serve the fixture for a conclusive result             | `spec.malware_protection_settings`, the oneOf member read from the served spec                   |

## Reading a mismatch

- `masked` means another layer answered first: bot defense ahead of
  malicious-user detection on the login path, the app firewall ahead of malware
  scanning on the upload path. Name the acting layer the report gives; the
  suite's own mechanism was never asked.
- `inconclusive` means the traffic was blocked and nothing attributed the block,
  on a suite another layer can mask. It is not a pass, and it is not proof the
  layer is off.
- `partial` means some payloads met their expectation and some did not. Report
  which, and do not generalise from the ones that passed.
- `blocked` for an `api` payload that expected `passed` means the app firewall,
  not the API definition, acted. Both are protection; name the layer that did it.
- `passed` for `bot` means detection is monitoring, or the user agent is not in
  the enabled bot list.
- `passed` for `rate_limit` means the burst stayed under the configured
  threshold. Report the burst size and rate; do not call the limiter broken.
- `absent` for `csd` means no instrumentation script was in the document. The
  load balancer needs client-side defense enabled with insertion on all pages.
- `blocked-prerequisite` means the request was served and the origin has no
  malware fixture, or the served spec does not carry the malware group at all.
  It is not evidence that malware protection is off.

## Telemetry window

The report queries access logs for the run window and keeps the records whose
`domain` matches the verified host. `vh_name` in this API is the load balancer
object name (`ves-io-http-loadbalancer-<name>`), so it is used only when it is
passed explicitly. Security events are read over the same window, and their
`sec_event_type` names the layer when the access log carries no response detail.

Logs arrive about a minute after the request. A verification read immediately
after a run can show no records yet even though every request was served;
`artex_verify_results` re-reads the printed window on demand, and
`artex_remediate` polls the window itself before judging an after-run, so a
masked or blocked suite is reported with its layer in one call. Read on the demo tenant after delivery, a WAF run showed one
200 for the baseline and eight 403 records with `blocked_by_waf`, matching the
eight blocked payloads.
