# AWS HA operation qualification

The existing `providers.aws.node_configuration` contract covers observed-device PUT/discovery rebuild for one non-HA node and two interfaces. Its invariants remain unchanged.

HA uses separate `providers.aws.ha_operations.creation`, `.replacement`, and `.lifecycle` entries. Each entry must declare:

- `availability: evidence_backed` and its matching `operation`.
- A scope of one site, three nodes, six interfaces, ordered roles `slo`/`sli`, and `interface_role_cardinality: exactly_one_each_per_node`.
- Qualification status `qualified`, the matching profile `aws-ha-creation`, `aws-ha-replacement`, or `aws-ha-lifecycle`, an actual 40-character source commit, and a 64-character evidence-receipt SHA-256.

These declarations are accepted only from the checksum-bound published SMSv2 contract. The owning producer must verify the original installed/live receipts before publishing an evidence-backed qualification. Request schemas and source tests alone do not qualify a live operation.

The current pinned publication has no qualified HA-operation entries, so HA mutations remain unavailable. Expanding the old single-node invariant cannot enable them. A creation entry cannot authorize replacement or lifecycle; creation also requires lifecycle qualification before resources are created so cleanup is available.

Verified contracts snapshot constructor inputs and return detached provider objects. Later caller mutation cannot change authorization.

This consumer protocol prepares separate HA qualification. Producer evidence/publication, exact-asset qualification before repinning, fresh installed/live consumption, physical SLI control, original freshness semantics, and complete UAT acceptance remain required. No source flag or normal-release publication substitutes for those receipts.

Public site plans use creation qualification for create and lifecycle qualification for update. A planning check cannot use creation qualification to authorize an update, or require creation qualification for an independently qualified lifecycle operation. Execution retains its separate runtime and cleanup gates.
