# ARTEX

Deterministic F5 Distributed Cloud security verification and remediation for xcsh.

`artex_verify` sends a fixed, versioned catalog of attack payloads through a
running [ARTEX](../artex) instance, compares every response with one baseline
request, attributes each block to the XC layer that acted, and reports a verdict
per payload and per suite under a run id. `artex_remediate` then applies the one
XC template that matches a failing suite, probes until the change is enforced,
re-verifies, and records a receipt of what it changed. No model chooses the
requests, so two runs of the same
suite are comparable, and ARTEX's recording proxy keeps every exchange.

## Requirements

- A source directory or archive of [ARTEX](../artex). Enter its path in the
  setup terminal. Absolute, `~/`, and working-directory-relative paths work,
  including paths with spaces.
- A container engine with a Compose provider: rootless Podman (preferred) or
  Docker. Compose is `podman compose`, `podman-compose`, `docker compose` or
  `docker-compose`; the plan offers `brew install docker-compose`, the
  Debian/Ubuntu `docker-compose-v2` package or the Fedora `docker-compose`
  package only when none is present.
- `bash`, `python3` (3.8 or later), `curl` and `tar` on `PATH`. No GNU-only tool
  is required: archive hashing and extraction use Python's standard library.
- An Abliteration project API key. Fresh interactive setup asks for it in the
  terminal and displays a fixed `XXXXXXXX` mask. Press Enter to reuse an
  existing xcsh credential instead.

Interactive `/plugin install artex@f5-sales-demo-marketplace` reviews and
continues into setup. It builds and starts ARTEX, offers a one-time generated
admin password or accepts a confirmed masked custom password, stores it at
`~/.xcsh/artex/credentials.json` (0600), and configures
the OpenAI-compatible transport against the Abliteration endpoint. A fresh xcsh
session then reports readiness with no exported `ARTEX_*` variable.

### Setup

Setup stages the source, writes `.env`, builds, starts, initialises and proves
five readiness stages. The reviewed plan shows the engine, Compose provider and
provider configuration. The setup terminal asks for one source path. Press Enter
on a valid path to begin staging; an invalid path displays a specific error and
keeps the prompt open. After the service starts, the admin password prompt
offers one generated value; pressing Enter accepts it, while a custom value
is masked and confirmed. The model key prompt then masks
input and stores a successfully tested key in xcsh's credential store.
Esc or Ctrl+C cancels a prompt. Compose and provider
failures show a concise category while private details stay in the plugin's
state directory.

- **Scripted setup.** `ARTEX_SOURCE` (process environment or the active
  context's `bash.environment`) stages that path without prompting. The model
  key then comes from xcsh's credential store or an existing environment value.
  A noninteractive first run generates a private admin password automatically;
  `ARTEX_ADMIN_PASSWORD` supplies an explicit one when needed.
- **Safe staging.** Archives are hashed before extraction; `ARTEX_SOURCE_SHA256`
  is enforced when supplied. Members are inspected before extraction; absolute
  paths, `..` components, links, special files, more than 20 000 members or
  more than 2 GiB of expansion are refused. A complete stage is published
  atomically at `ARTEX_HOME/service` (default `~/.xcsh/artex`).
- **Idempotent.** Re-running setup skips the path prompt and keeps the staged
  service, its `.env`, data, and stored credentials. Uninstall removes the
  plugin registration and retains the service and its data.
- **Installs only what is missing.** A missing Compose provider adds the
  platform's install step to the reviewed plan (`brew install docker-compose` on
  macOS, `docker-compose-v2` on Debian/Ubuntu, `docker-compose` on Fedora); an
  existing provider is left alone.

The reviewed configuration requires xcsh 26.0.0 or later. On an older runtime
the plugin keeps a static plan with the same source prompt, and `artex_status`
still reports every stage.

### Readiness stages

`artex_status` reports each stage separately. `ready` needs all five.

| Stage             | Evidence                                                             |
| ----------------- | -------------------------------------------------------------------- |
| `dependency`      | engine, rootless mode, Compose provider, required host tools         |
| `service`         | `GET /api/health` answers `ok`                                       |
| `authentication`  | admin password initialised and the stored credential logs in         |
| `provider`        | provider, model and base URL set, and a harmless model request works |
| `recording-proxy` | a `CONNECT` through the recording proxy is forwarded                 |

A configured key alone is not readiness: the provider stage runs ARTEX's own
`POST /api/llm/test` and reports its latency.

- For telemetry and remediation: an applied F5 login profile (or `XCSH_API_URL`,
  `XCSH_API_TOKEN`, and the target's namespace). The context is read first and
  the process environment second, so an exported variable cannot silently
  redirect remediation to another tenant.
- For remediation: the target host must be served by exactly one HTTP load
  balancer in the namespace. Zero or more than one match is a refusal that names
  the candidates.

## Environment

| Variable              | Required   | Purpose                                                           |
| --------------------- | ---------- | ----------------------------------------------------------------- |
| `ARTEX_URL`           | optional   | ARTEX base URL; defaults to `http://127.0.0.1:8787`               |
| `ARTEX_PASSWORD`      | optional\* | ARTEX admin password; overrides the stored credential             |
| `ARTEX_TOKEN`         | optional\* | A JWT to use instead of logging in                                |
| `ARTEX_HOME`          | optional   | Owned directory for the service, state and stored credential      |
| `ARTEX_SOURCE`        | optional   | Directory or archive for scripted setup (skips prompt)            |
| `ARTEX_SOURCE_SHA256` | optional   | Expected archive digest; a mismatch stops staging                 |
| `ARTEX_PROXY`         | optional   | Recording proxy URL; defaults to `http://127.0.0.1:8788`          |
| `ARTEX_LLM_PROVIDER`  | optional   | Transport for the provider step; defaults to `openai`             |
| `ARTEX_LLM_MODEL`     | optional   | Model; defaults to `abliterated-model-large-v2`                   |
| `ARTEX_LLM_BASE_URL`  | optional   | OpenAI-compatible base URL; defaults to the Abliteration endpoint |
| `XCSH_API_URL`        | optional   | Tenant API base URL for telemetry and remediation                 |
| `XCSH_API_TOKEN`      | optional   | Tenant API token for telemetry and remediation                    |
| `XCSH_NAMESPACE`      | optional   | Default telemetry and load-balancer namespace                     |

\* A credential is needed only for anything beyond the health probe. When
`ARTEX_PASSWORD` and `ARTEX_TOKEN` are absent, the credential that setup stored
at `ARTEX_HOME/credentials.json` is used. Values set in an applied context's
`bash.environment` are used when the process environment does not define them;
for XC credentials the context wins over the environment.

## Tools

| Tool                   | Use                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `artex_status`         | Five readiness stages (dependency, service, authentication, provider, proxy) and traffic      |
| `artex_verify`         | Fixed-catalog verification of one suite or all eight, under a run id                          |
| `artex_verify_results` | Re-read a stored run by run id and re-query telemetry over its window; never re-sends traffic |
| `artex_remediate`      | Verify, apply the matching XC template to each failing suite, re-verify, and keep a receipt   |
| `artex_attack`         | Autonomous ARTEX assessment task; only on an explicit human request                           |
| `artex_results`        | Task status, outcome, and findings, labelled `evidence: autonomous`                           |

Verification runs and remediation receipts can contain raw response and XC
configuration evidence. They are written atomically under
`~/.xcsh/state/artex/runs` and `~/.xcsh/state/artex/receipts` with private
directory (0700) and file (0600) permissions. Retain them only while review or
rollback needs them.

Campaign tools:

- `artex_campaign_start` binds an authorized host and XC load balancer.
- `artex_campaign_observe` polls traffic, findings, approvals, coverage and XC logs.
- `artex_campaign_propose` previews a WAF/API diff backed by real contracts.
- `artex_campaign_apply` checks drift, ordinary endpoints and repeatable traffic.
- `artex_campaign_next_round` starts a bounded task on the same host.
- `artex_campaign_stop` pauses the task and closes the campaign.
- `artex_campaign_rollback` restores a write only while XC matches its receipt.

## Security operations prompt pack

Use the [operator conversations](skills/artex-operations/references/conversations.md)
to inspect completed ARTEX findings and qualify XC controls with ordinary lab
traffic. The [fixture recipe](skills/artex-operations/references/fixture.md)
covers scope, supported controls, receipts and teardown. The
[evaluator checklists](skills/artex-operations/references/evaluation.md)
define what each turn needs to prove.

## Bounded campaigns

Use `/campaign` for a multi-round **test → observe → propose → apply → retest**
walkthrough. Guided mode is the default; an operator must command each XC write
and new round. Explicit autonomous mode requires verified pricing for the exact
model. Each ARTEX task is bound to the host with `target_gate: true` and a task
level exact-domain allow rule. The task limit is 30 minutes. The controller
uses ARTEX's quiet noise profile and counts captured traffic from each round's
start, including verification and retries. It polls every five seconds and
pauses at 700 observed requests to leave room below 1,000. This is an observed
stop threshold; in-flight requests can overshoot it. Missing capture or
unpriced model usage pauses the task and marks coverage partial. The model
spend threshold is an estimated $25 across the campaign's tasks.

Campaign XC writes are limited to WAF and API. A blocking WAF is not rewritten
from an autonomous finding alone. API enforcement needs a real OpenAPI
contract. The current UAT target exposes httpbin Swagger 2.0 at
`/httpbin/spec.json` and VAmPI OpenAPI 3.0 at `/vampi/openapi.json`; their
paths are mapped under `/httpbin` and `/vampi`. Other discovered APIs without
contracts remain coverage gaps. Contract GETs use ARTEX's recording proxy; the
controller reopens the full captured response because the tool display clips
large bodies. A proposal records the prior XC object and
the exact candidate diff in private state before a write. Apply checks the
load balancer identity and configuration drift, confirms stored objects,
checks ordinary endpoints and runs repeatable verification. A regression
triggers restoration only while the current objects still match the campaign
writes. Concurrent drift is surfaced for review.

State is under `~/.xcsh/state/artex/campaigns` with private permissions. Keep it
through change review and rollback, then remove it after acceptance. XC logs
are correlated by target, load balancer and round window; ARTEX findings remain
labelled autonomous evidence. A budget stop does not imply full endpoint
coverage or an exhaustive security assessment.

## Suites

`waf`, `api`, `bot`, `rate_limit`, `ddos_l7`, `csd`, `malicious_user`,
`malware`, or `all`. The catalog lives in `src/catalog/v3.ts` with a version
constant; bump that version when a payload, path, or expectation changes, so an
older report stays readable against the catalog that produced it.

Repeats are part of the catalog: the rate burst sends 50 requests, the L7 burst
200 as fast as the recording proxy allows, and the failed-login sequence 10 attempts. Every payload
is read-only or demo-scale.

The API suite includes a safe GET with a noninteger value on a documented
integer path. A campaign includes that probe only when its reviewed contract
declares the operation. ARTEX reports API enforcement proof only when the
probe has a recorded exchange and its own XC access record shows HTTP 403,
`oas_error`, and `OpenAPIViolation`. The overall suite verdict stays separate;
other payloads can still be masked by WAF.

## Verdicts

| Verdict                | Meaning                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `blocked`              | 403, 406, or 429, or the XC block page in the body                                          |
| `altered`              | Served, but materially different from the baseline (20% and 64 bytes)                       |
| `passed`               | Served and equivalent to the baseline                                                       |
| `present` / `absent`   | Client-side defense insertion found, or not found                                           |
| `masked`               | Blocked, but the telemetry names a different layer than the suite's own mechanism           |
| `inconclusive`         | Blocked, nothing attributed the block, and the suite is one another layer can mask          |
| `partial`              | Some payloads met their expectation and some did not                                        |
| `blocked-prerequisite` | The origin fixture or the configuration under test is absent, so the question was not asked |
| `error`                | The request itself failed                                                                   |

A block page is decisive over the status code: the default XC blocking page
returns HTTP 200, so a status-only check would score a blocked request as served.

`blocked` satisfies an `altered` or `blocked-prerequisite` expectation, because
the protection acted earlier. Every other comparison is exact.

The per-suite verdict adds the layer question. A block the access log attributes
to another mechanism (bot defense before malicious-user detection, the app
firewall before malware scanning) is `masked`, not `blocked`; a block nothing
attributes, on a suite another layer can mask, is `inconclusive`. Both are
reported with the layer and the basis.

## Remediation

`artex_remediate { target, suites: [...], apply: true }` resolves the load
balancer behind the host, verifies the named suites, and applies one template
for each failing suite. `apply: false` plans the change without writing it. The
`api` suite uses a generated OpenAPI document unless `spec_url` names one.
`task_id` adds the suites an autonomous task's findings name, labelled
`evidence: autonomous`.

| Suite            | Template applied                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `waf`            | App firewall in blocking mode, attached through `spec.app_firewall`; a referenced firewall is switched instead of replaced                                           |
| `rate_limit`     | One `spec.api_rate_limit.server_url_rules[]` entry for the payload's base path: `any_client`/`any_ip`, inline 5 per second                                           |
| `bot`            | `spec.bot_defense` with JS insertion, a protected endpoint per payload path and method, and a block mitigation                                                       |
| `csd`            | `spec.client_side_defense.policy.js_insert_all_pages`, plus registration of the root domain as a protected domain                                                    |
| `malicious_user` | A `malicious_user_mitigations` policy (low threat → block temporarily) and `spec.malicious_user_mitigation`                                                          |
| `ddos_l7`        | `spec.l7_ddos_protection` with the default RPS threshold and block mitigation                                                                                        |
| `api`            | A stored `swagger` object, an `api_definitions` object referencing its versioned path, then `spec.api_specification` with `validation_mode_active.enforcement_block` |
| `malware`        | `spec.malware_protection_settings` — the oneOf member that replaces `disable_malware_protection`, read from the served spec                                          |

Read first, write second. XC replacement is whole-object, so every template
carries the fields it did not change, and every write is re-read to confirm the
spec XC stored. Objects a template creates are prefixed
`artex-<suite>-<host-slug>`; existing non-prefixed objects are referenced or
switched, never deleted.

### Convergence

XC accepts a change before the data plane enforces it, and the access log that
names the acting layer arrives after the request. Both are waits, so the loop
polls instead of sleeping a fixed time:

- **Enforcement.** After a template is written, the suite's own probe payload
  is sent until it reaches the verdict the template aims for — `blocked`, or
  `present` for client-side defense. The first probe is immediate; the delay
  grows from 10 s to a 45 s cap inside a 240 s budget. `ddos_l7` has no probe
  (its signal needs the full burst), so its convergence is read from the final
  verification.
- **Attribution.** When the after-run is blocked but no layer is named, the
  telemetry window is re-read until it names one, inside a 150 s budget. That is
  what turns an `inconclusive` suite into `blocked` or `masked` with a layer, in
  one call.

Both budgets are arguments (`convergenceBudgetMs`, `attributionBudgetMs`), and
the report states whether each suite converged, how many probes it took, how long
it waited, and the last verdict the probe saw. A change that never converges is
reported as `converged: no` rather than assumed.

A receipt is written before the first mutation and records the prior spec and
UID of every object touched. It is evidence of the change — what was written and
what it replaced — not a restore contract: the plugin is prototype-stage and
moves forward, so undo is an operator action against the recorded spec.

## Telemetry

`artex_verify` posts to
`/api/data/namespaces/{namespace}/access_logs` over the run window and reports
the response-code and response-detail histograms; the malicious-user suite also
reads `app_security/suspicious_user_logs`, and every run reads
`app_security/events` so a block can be attributed to a layer. Records are
matched to the verified host by `domain`, `authority`, or
`original_authority`, because `vh_name` in this API is the load balancer object
name. Pass `vh_name` to push that filter into the query when it is known.

Access logs arrive about a minute after the request, so the window is widened to
the API's ten-second minimum and padded by two minutes. `artex_verify_results`
re-reads the printed window without sending traffic. When tenant credentials or
the endpoint are unavailable, the report states the reason and the result is
ARTEX-only evidence.

## Scope

The tools do not enforce a target allowlist. Confirm with the human that the
target is an authorized demo or lab host before sending attack traffic. The
verification suite is read-only; the failed-login sequence posts wrong
credentials and the L7 burst is capped at 200 requests. Remediation writes XC
configuration: name the load balancer through its host, and keep the receipt path
so the previous spec is on record.

## Development

```bash
bun install
bun test
bun run scripts/live-smoke.ts https://ai-waf-after.f5-sales-demo.com waf
```

The smoke script prints the same report the tool returns, with the run id. It
needs a running ARTEX instance (`/plugin setup artex`) and the credential that
setup stored, or `ARTEX_PASSWORD`/`ARTEX_TOKEN` in the environment.
