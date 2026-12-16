# Operator conversations

Read the [fixture recipe](fixture.md) and load your private run manifest in a
fresh xcsh TUI with the ARTEX operations skill. Paste one block at a time,
waiting for its answer. Keep the same session within each group. Replace
`<task-id>` and `<control>` from the manifest. Repeat the remaining protections
group for each supported control. Review each exact diff before authorizing its
write. See the separate [evaluator checklists](evaluation.md).

## Scope and DNS

```text
Show me which XC tenant, namespace, and identity I’m connected as.
```

```text
Find an available hostname in our lab zone. Check DNS and XC domain claims, including wildcard behavior.
```

```text
Create the disposable HTTPS fixture and show me which resources belong to this run.
```

## Baseline and findings

```text
Record health, normal response codes, latency, and current protection settings for this fixture.
```

```text
Open ARTEX task <task-id> and summarize what it observed, what it inferred, and what evidence supports each finding.
```

```text
Which XC control best addresses the first finding, and what result would show that it worked?
```

## WAF and signatures

```text
Show the WAF and effective signature policy on this LB. Preview the smallest change supported by the saved finding.
```

```text
Create and attach the fixture WAF in monitoring mode. Read back the policy and signature selection.
```

```text
Switch the reviewed setting to blocking and compare the fixture evidence with the monitor window.
```

## Malicious user and rate limiting

```text
Read the current malicious user settings and propose a fixture mitigation policy. Explain which evidence is needed to attribute a mitigation.
```

```text
Create and attach the fixture policy, then read back its action and scope.
```

```text
Add a rate limit scoped to the harmless fixture route. Use the approved request budget and show the limited response, its XC reason, and recovery after the window.
```

## Service policy and API

```text
Create a fixture service policy with a harmless marker condition. Show a normal request and a matching request, with the XC policy decision for each.
```

```text
Attach the reviewed lab OpenAPI contract and confirm the served validation settings.
```

```text
Compare a valid request with a harmless schema mismatch and show the matching XC record for the decision.
```

## Remaining protections

```text
Show which bot, L7 DDoS, client-side defense, and malware controls this fixture supports.
```

```text
For <control>, preview the scoped setting, put it in effect, and show the served configuration.
```

```text
What does live telemetry support for this control, and what coverage comes from replayed evidence?
```

## Telemetry and follow-up

```text
Compare my before and after windows by request count, status, response reason, and security event type.
```

```text
Open the XC record for this captured exchange. Did the intended layer act, did another layer answer first, or is attribution unresolved?
```

```text
The logs are late. Refresh the saved time window without sending another request.
```

## Rollback and cleanup

```text
Restore the previous setting if the receipt still matches the live object. Show me any drift before writing.
```

```text
Verify the normal endpoints again and summarize which controls were observed live, replayed, or configuration verified.
```

```text
Remove this run’s resources in dependency order and verify that the hostname and fixture objects are gone.
```
