# Retain original terminal provider status evidence

An originally admitted provider can be reaped after its exact kernel identity and independent SDK
exit status have been corroborated. The reader previously queried the SDK status again when writing
the terminal receipt; that later query could raise NoSuchProcess and stop the collector. It now
retains the independently observed terminal status for the receipt. The closing kernel read,
original input and parent checks, exact issued identity and refusal of live or changed actors remain
mandatory. The terminal receipt does not grant live process or pipe authority.

The regression cooperatively reaps a real fixture child after the closing kernel check. It verifies
that the original terminal receipt survives and that the old pipe witness cannot be reused. The
original failing regression and source failure remain preserved privately. The original operation,
final reserve, startup, command, freshness and observation bounds are unchanged.

Validation:

- Eighty native provider, pipe, terminal-exit and current-witness cases passed; Ruff, formatting and repository Pylint passed.

- Full Terraform source suite: 1475 pass; 0 fail; 11815 expect() calls.

- Full GCloud source suite: 962 pass; 1 skip; 0 fail; 4865 expect() calls.

- Three type checks, runtime and catalog generation, and manifest validation passed.

The prior campaign ended with 18 owned objects after its collector failed. The original Terraform
and reader groups closed independently. A typed cleanup review was unavailable and submitted no
mutation. Under the existing owning CLI exception, one freshly reviewed 18-delete apply completed;
two independent rounds confirmed all 21 expected objects absent, both final destroy plans were empty
and state stayed stable. Original failed flags remain unchanged. This disposition and these source
tests do not establish live lifecycle or typed cleanup acceptance. Installed and changed live
qualification remain required; TODO3 stays open and PR #1698 stays draft.
