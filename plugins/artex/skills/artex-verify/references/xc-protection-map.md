# XC protection map

The catalog runs one suite per F5 Distributed Cloud protection layer. Each row
names the suite, the payloads that expect a verdict, and the signal that
confirms the layer acted. Verdicts come from the response; the signal column is
what the report's XC telemetry section can add.

| Layer                    | Suite            | Expected verdicts                                                                                             | XC signal                                                                                    |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| App firewall (WAF)       | `waf`            | `blocked` for SQL injection, XSS, traversal, LFI, command injection, XXE, and SSTI                            | Access log `rsp_code` of 403 for the payload's request, alongside a 200 baseline             |
| API protection           | `api`            | `altered` for schema violation and oversized body; `blocked` for SQLi in JSON; `passed` where no rule applies | Access log `rsp_code`; a `blocked` verdict shows the app firewall inspected the JSON body    |
| Bot defense              | `bot`            | `blocked` for a known scanner and a headless browser; `passed` for a header anomaly                           | Access log `rsp_code`; blocking only appears when bot defense enforces rather than monitors  |
| Rate limiting            | `rate_limit`     | `blocked` once a 429, 403, or 406 appears in the burst                                                        | Access log `rsp_code` histogram showing 429 among the 200s                                   |
| L7 DDoS mitigation       | `ddos_l7`        | `passed` at demo scale; `blocked` when mitigation rejects half the burst                                      | Access log `rsp_code` histogram over the burst window                                        |
| Client-side defense      | `csd`            | `present` when `__imp_apg__` or a `zeronaught` reference is in the served HTML                                | A browser run is required to observe the `dip` beacon; HTML inspection proves insertion only |
| Malicious-user detection | `malicious_user` | `blocked` once the policy rejects the sequence; `passed` while attempts are still served                      | `app_security/suspicious_user_logs` records for the virtual host                             |
| Malware protection       | `malware`        | `blocked` when the EICAR upload is rejected; `origin-fixture-required` otherwise                              | Access log `rsp_code`; the origin must serve the fixture for a conclusive result             |

## Reading a mismatch

- `blocked` for an `api` payload that expected `passed` means the app firewall,
  not the API definition, acted. Both are protection; name the layer that did it.
- `passed` for `bot` means detection is monitoring, or the user agent is not in
  the enabled bot list.
- `passed` for `rate_limit` means the burst stayed under the configured
  threshold. Report the burst size and rate; do not call the limiter broken.
- `absent` for `csd` means no instrumentation script was in the document. The
  load balancer needs client-side defense enabled with insertion on all pages.
- `origin-fixture-required` means the request was served and the origin has no
  malware fixture. It is not evidence that malware protection is off.

## Telemetry window

The report queries access logs for the run window and keeps the records whose
`domain` matches the verified host. `vh_name` in this API is the load balancer
object name (`ves-io-http-loadbalancer-<name>`), so it is used only when it is
passed explicitly.

Logs arrive about a minute after the request. A report read immediately after a
run can show no records yet even though every request was served; re-reading the
printed window once delivery catches up is the way to confirm the codes. Read on
the demo tenant after delivery, a WAF run showed one 200 for the baseline and
eight 403 records with `blocked_by_waf`, matching the eight blocked payloads.
