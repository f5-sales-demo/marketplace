# GCP current joint witnesses and native cleanup read concurrency

Provider sampling now consumes the current monitor-issued joint process/FIFO acquisition and
compares every provider identity and pipe field with the original witness. It no longer repeats the
same live descriptor inspection immediately after acquisition. Both witnesses must belong to the
same original monitor, the replacement must belong to its current acquisition, and original inputs
are checked before and after comparison. Stale and copied witnesses refuse. Descriptor denial
handling and original failure records remain unchanged.

The ordinary asynchronous native GCloud CLI producer advertises three bounded cleanup observations.
Existing cleanup batches preserve order, drain all started work before refusing, and remain bound to
the original caller signal. Copied API objects and caller-provided concurrency fields do not acquire
the producer capability. Original ownership, saved-plan, state and five-minute freshness checks
remain enforced.

Meaningful regressions failed before the repair: duplicate post-acquisition descriptor inspection
and serial native cleanup observations. Corrected native, source, packaging and type-check evidence
remains private. The original live descriptor denial and stale-review refusal remain preserved;
source checks do not establish complete live or published acceptance.
