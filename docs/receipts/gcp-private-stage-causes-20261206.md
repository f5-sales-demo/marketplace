# GCP private stage failure causes

Outer failure summaries could omit the underlying provider or VM cause after several
aggregate layers. The collector now retains bounded causal detail directly with each
failed stage event in its owner-only receipt. Success events, execution authority,
identity checks, original failure handling and timing limits remain unchanged.

The regression first reproduced the missing cause, then passed with the source change.
All 53 capture, controller, trace-closure and bounded-diagnostic cases passed, along
with three type checks, runtime generation, catalog and manifests, tracker regeneration
and checks. The preceding witness-state candidate independently passed the complete
1,459-case Terraform and 962-case GCloud suites, with one existing GCloud skip.

This source change improves the evidence available to diagnose the retained failed HA
campaign. It does not qualify live capture, health or typed teardown. Fresh installed
qualification, full lifecycle coverage, required CI and review, publication and verified
published installation remain required.

Original failures and the minimum regression and stage receipts remain private until
changed live qualification and first publication.
