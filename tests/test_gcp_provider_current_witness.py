"""Current joint witnesses preserve original identity and denial boundaries."""

import hashlib
import json
from dataclasses import dataclass, replace
from pathlib import Path

import pytest

from plugins.terraform.scripts import (
    gcp_provider_process as module,
    gcp_provider_reader as reader,
    guest_pty as pty,
)
from tests.test_gcp_provider_stderr_pipe import original

__all__ = ["original"]


def test_provider_checks_the_bound_request_after_local_metadata_only_once(
    original, monkeypatch
):
    """Check the live request after all local metadata inspection."""
    monitor, _, _, _ = original
    events = []
    directory_identity = monitor.directory_identity

    def read_directory(*args, **kwargs):
        events.append("directory")
        return directory_identity(*args, **kwargs)

    def verify():
        events.append("request")

    monkeypatch.setattr(monitor, "directory_identity", read_directory)
    monkeypatch.setattr(monitor, "assert_inputs", verify)
    monitor.check_inputs()
    assert events[0] == "directory"
    assert events[-1] == "request"
    assert events.count("request") == 1


def test_window_timestamps_live_acquisition_before_a_provider_is_reaped(
    original, monkeypatch
):
    """Input checks can finish after the observed provider has exited."""
    monitor, command, row, _ = original
    tick = [1000]
    acquire = monitor.acquire_stderr
    descriptor = monitor.descriptor
    inspect = monitor.candidate_inspector
    writer_reads = 0
    parent_reads = 0
    identity_reads = 0

    def timed_descriptor(pid, fd, *args):
        nonlocal writer_reads, parent_reads
        if pid == row["child"] and fd == 2:
            writer_reads += 1
            tick[0] += 2
        if pid == row["parent"]:
            parent_reads += 1
            if parent_reads == 2:
                tick[0] += 7
        return descriptor(pid, fd, *args)

    def delayed_identity(pid, check_parent):
        nonlocal identity_reads
        identity_reads += 1
        if writer_reads:
            tick[0] += 12
        return inspect(pid, check_parent)

    def reap_after_acquisition(*args, **kwargs):
        result = acquire(*args, **kwargs)
        command("zombie")
        command("reap")
        tick[0] += 4
        return result

    monkeypatch.setattr(monitor, "acquire_stderr", reap_after_acquisition)
    monkeypatch.setattr(monitor, "descriptor", timed_descriptor)
    monkeypatch.setattr(monitor, "_inspect_candidate", delayed_identity)
    result = reader.capture_stderr_window(
        monitor,
        deadline=100000,
        verify=lambda: None,
        emit=lambda _value: None,
        clock=lambda: tick[0],
        pause=lambda: tick.__setitem__(0, 46000),
    )
    assert len(result["observations"]) == 1
    observation = result["observations"][0]
    assert observation["candidate"]["pid"] == row["child"]
    assert observation["firstObservedMs"] == observation["lastObservedMs"] == 1023
    assert identity_reads == 2


def test_current_joint_witness_avoids_redundant_descriptor_inspection(
    original, monkeypatch
):
    """An already verified current acquisition retains all original pipe fields."""
    monitor, _, row, _ = original
    state = reader.WindowSamplingState()
    first = monitor.acquire_stderr()
    first_by_pid = {w.provider.pid: (w, 10) for w in first.witnesses}
    proposed = state.propose(
        monitor, tuple(w.provider for w in first.witnesses), first_by_pid
    )
    state.commit(proposed)

    def redundant_projection(_witness):
        message = "An unchanged live sample must not serialize its witnesses"
        raise AssertionError(message)

    monkeypatch.setattr(module, "asdict", redundant_projection)
    current = monitor.acquire_stderr(established=state.witnesses)
    current_by_pid = {w.provider.pid: (w, 20) for w in current.witnesses}

    def redundant(_witness):
        message = (
            "Redundant descriptor read must not replace the current joint acquisition"
        )
        raise PermissionError(message)

    monkeypatch.setattr(monitor, "require_stderr", redundant)
    proposed = state.propose(
        monitor, tuple(w.provider for w in current.witnesses), current_by_pid
    )
    state.commit(proposed)
    assert state.observations[row["child"]]["presentAtLastSample"] is True
    assert state.observations[row["child"]]["firstObservedMs"] == 10
    assert state.observations[row["child"]]["lastObservedMs"] == 20
    assert state.observations[row["child"]]["stderr"]["inode"] == str(
        first_by_pid[row["child"]][0].inode
    )


def test_current_joint_witness_rejects_previous_acquisition(original):
    """Previously valid bytes never replace the current joint acquisition."""
    monitor, _, _, root = original
    prior = monitor.acquire_stderr().witnesses[0]
    monitor.acquire_stderr()
    with pytest.raises(ValueError, match="Current original joint"):
        monitor.require_current_stderr(prior, prior)
    assert list(root.glob("failure-*.private.json"))
    assert monitor.retired


def test_current_joint_witness_rejects_copies(original):
    """Matching copied fields do not manufacture a producer capability."""
    monitor, _, _, _ = original
    prior = monitor.acquire_stderr().witnesses[0]
    current = monitor.acquire_stderr().witnesses[0]
    copied = module.ProviderStderrPipe(
        current.provider,
        current.parent_fd,
        current.device,
        current.inode,
        current.provider_flags,
        current.parent_flags,
    )
    with pytest.raises(ValueError, match="Current original joint"):
        monitor.require_current_stderr(prior, copied)


def test_current_joint_witness_retains_changed_input_refusal(original, monkeypatch):
    """Fresh kernel evidence cannot excuse changed original executable inputs."""
    monitor, _, _, _ = original
    prior = monitor.acquire_stderr().witnesses[0]
    current = monitor.acquire_stderr().witnesses[0]

    def changed():
        message = "Original input changed"
        raise ValueError(message)

    monkeypatch.setattr(monitor, "assert_inputs", changed)
    with pytest.raises(ValueError, match="Original input changed"):
        monitor.require_current_stderr(prior, current)
    assert monitor.retired


@pytest.mark.parametrize("repeat", [False, True])
def test_provisional_fifo_witness_cannot_admit_changed_inputs(
    original, monkeypatch, repeat
):
    """Source verification still follows the last FIFO read before issuance."""
    monitor, _, row, _ = original
    eligible = frozenset({row["child"]})
    previous = monitor.acquire_stderr(eligible).witnesses if repeat else ()
    established = {witness.provider.pid: witness for witness in previous}
    inspect = monitor.inspect_prospective_stderr
    changed = False

    def after_fifo(candidate, observe):
        nonlocal changed
        witness = inspect(candidate, observe)
        changed = True
        return witness

    def verify():
        if changed:
            message = "Original provider input changed after FIFO read"
            raise ValueError(message)

    monkeypatch.setattr(monitor, "inspect_prospective_stderr", after_fifo)
    monkeypatch.setattr(monitor, "assert_inputs", verify)
    with pytest.raises(ValueError, match="Original provider input changed after FIFO"):
        monitor.acquire_stderr(eligible, established=established)
    assert changed
    assert monitor.retired
    exposed = monitor.witness_state.current_acquisition
    assert len(exposed) == len(previous)
    assert all(
        current is prior for current, prior in zip(exposed, previous, strict=True)
    )


@pytest.mark.parametrize("deny_eligible", [False, True])
def test_apply_window_reads_only_issued_provider_descriptors(
    original, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, deny_eligible: bool
):
    """Readiness precedes admission, and an eligible descriptor denial stays fatal."""
    monitor, command, schema, _ = original
    root = tmp_path / "apply-providers"
    root.mkdir(mode=0o700)
    plan = "a" * 64
    read_pids = reader.apply_provider_sources(
        root, dict(monitor.parent), plan, str(monitor.provider)
    )
    events: list[dict[str, object]] = []
    inspected: list[int] = []
    tick = [1000]
    eligible: int | None = None
    inspect = monitor.inspect_prospective_stderr

    def inspect_eligible(candidate: module.ProviderCandidate, observe):
        inspected.append(candidate.pid)
        assert candidate.pid != schema["child"]
        if deny_eligible:
            message = "fixture descriptor access denied"
            raise PermissionError(message)
        return inspect(candidate, observe)

    monkeypatch.setattr(monitor, "inspect_prospective_stderr", inspect_eligible)

    def advance():
        nonlocal eligible
        if tick[0] != 1000:
            tick[0] = 46000
            return
        assert not inspected
        assert events[0]["kind"] == "ready"
        eligible = command("replace")["child"]
        pty.record(
            root / f"{eligible}.private.json",
            {
                "schemaVersion": 1,
                "executor": dict(monitor.parent),
                "providerPid": eligible,
                "providerPathSha256": hashlib.sha256(
                    str(monitor.provider).encode()
                ).hexdigest(),
                "planSha256": plan,
                "applyGraphRecordSha256": "b" * 64,
                "applyWalkRecordSha256": "c" * 64,
                "startingRecordSha256": "d" * 64,
                "startedRecordSha256": "e" * 64,
            },
        )
        tick[0] = 1100

    def capture():
        return reader.capture_stderr_window(
            monitor,
            deadline=100000,
            verify=lambda: None,
            emit=events.append,
            read_eligible_pids=read_pids,
            clock=lambda: tick[0],
            pause=advance,
        )

    if deny_eligible:
        with pytest.raises(PermissionError, match="fixture descriptor access denied"):
            capture()
        assert events[-1]["kind"] == "failed"
    else:
        assert [item["candidate"]["pid"] for item in capture()["observations"]] == [
            eligible
        ]
    assert inspected == [eligible]


@pytest.mark.parametrize(
    ("eligible_only", "last_observed"), [(False, 45964), (True, 45996)]
)
def test_original_window_retains_a_sample_after_a_short_rpc_tail(
    original, monkeypatch, eligible_only, last_observed
):
    """Repeated durable writes must not crowd out an otherwise observable tail."""
    monitor, _, row, root = original
    tick = 1000
    command_deadline = 61000
    retained = module.record
    live = monitor.inspect_prospective_stderr
    joint_reads: list[int] = []

    def slow_persistence(path, value):
        nonlocal tick
        if path.name.startswith(("prospective-", "acquisition-")):
            tick += 12
        return retained(path, value)

    def current_witness(candidate, observe):
        nonlocal tick
        joint_reads.append(candidate.pid)
        result = live(candidate, observe)
        if eligible_only:
            # Charge live acquisition time even when the installed sampler
            # starts its next sample without yielding to the scheduler.
            tick += 2
        return result

    def scheduled_pause(delay):
        nonlocal tick
        assert not eligible_only
        assert delay == 0.002
        tick += 2

    def emit(event):
        nonlocal tick
        if event["kind"] == "ready":
            tick = 45952

    monkeypatch.setattr(module, "record", slow_persistence)
    monkeypatch.setattr(monitor, "inspect_prospective_stderr", current_witness)
    monkeypatch.setattr(reader.time, "sleep", scheduled_pause)
    result = reader.capture_stderr_window(
        monitor,
        deadline=command_deadline,
        verify=lambda: None,
        emit=emit,
        read_eligible_pids=(lambda: frozenset({row["child"]}))
        if eligible_only
        else None,
        clock=lambda: tick,
    )
    observed = result["observations"][0]
    assert observed["firstObservedMs"] == 45964
    assert observed["lastObservedMs"] == last_observed
    assert (observed["lastObservedMs"] >= 45994) is eligible_only
    assert len(joint_reads) >= 2
    if eligible_only:
        assert len(list(root.glob("acquisition-*.private.json"))) == 1
        assert len(list(root.glob("prospective-*.private.json"))) == 1


def test_original_window_observes_tail_before_cooperative_exit(original, monkeypatch):
    """Keep the last verified FIFO read when the original provider closes."""
    monitor, command, row, _ = original
    tick = 1000
    ready = False
    live = True
    inspect = monitor.inspect_prospective_stderr

    def timed_inspect(candidate, observe):
        nonlocal tick
        tick += 1
        return inspect(candidate, observe)

    def verify():
        nonlocal tick, live
        if not ready:
            return
        tick += 3
        if live and tick >= 1013:
            command("zombie")
            command("reap")
            live = False

    def emit(event):
        nonlocal ready, tick
        if event["kind"] == "ready":
            ready = True
        elif event["kind"] == "sample" and not live:
            tick = 46000

    monkeypatch.setattr(monitor, "inspect_prospective_stderr", timed_inspect)
    result = reader.capture_stderr_window(
        monitor,
        deadline=61000,
        verify=verify,
        emit=emit,
        read_eligible_pids=lambda: frozenset({row["child"]}),
        clock=lambda: tick,
    )
    observations = result["observations"]
    assert len(observations) == 1
    observation = observations[0]
    assert not live
    assert observation["firstObservedMs"] == 1001
    assert observation["lastObservedMs"] == 1013


@dataclass(frozen=True)
class TailTiming:
    """Verify a modeled RPC response and cooperative provider exit."""

    input_check_ms: int
    wrapper_check_ms: int
    served_offset: int
    exit_offset: int


@pytest.mark.parametrize(
    "timing",
    [TailTiming(2, 0, 11, 13), TailTiming(1, 0, 3, 5), TailTiming(1, 1, 2, 6)],
)
def test_original_window_covers_short_rpc_before_cooperative_exit(
    original, monkeypatch, timing
):
    """Cover the response with a live FIFO witness before the provider exits."""
    monitor, command, row, _ = original
    tick = 1000
    tail_start = None
    live = True
    stamps = []
    inspect = monitor.candidate_inspector

    def timed_check():
        nonlocal tick
        module.OriginalProviderCandidates.check_inputs(monitor)
        tick += timing.input_check_ms

    def timed_inspect(candidate, observe):
        nonlocal tick
        if tail_start is not None:
            tick += timing.wrapper_check_ms

        def stamp():
            observe()
            stamps.append(tick)

        return module.OriginalProviderCandidates.inspect_prospective_stderr(
            monitor, candidate, stamp
        )

    def close_provider_if_due():
        nonlocal live
        if tail_start is not None and live and tick >= tail_start + timing.exit_offset:
            command("zombie")
            live = False

    def timed_identity(pid, check_parent):
        close_provider_if_due()
        return inspect(pid, check_parent)

    def timed_wrapper_check():
        nonlocal tick
        tick += timing.wrapper_check_ms

    def emit(event):
        nonlocal tail_start, tick
        if event["kind"] != "sample":
            return
        # Model the tail of a running window, after its first durable discovery.
        if tail_start is None and len(stamps) == 2:
            tail_start = stamps[-1]
        close_provider_if_due()
        if not live:
            command("reap")
            tick = 46000

    monkeypatch.setattr(monitor, "check_inputs", timed_check)
    monkeypatch.setattr(monitor, "inspect_prospective_stderr", timed_inspect)
    monkeypatch.setattr(monitor, "_inspect_candidate", timed_identity)
    observations = reader.capture_stderr_window(
        monitor,
        deadline=61000,
        verify=timed_wrapper_check,
        emit=emit,
        read_eligible_pids=lambda: frozenset({row["child"]}),
        clock=lambda: tick,
    )["observations"]
    assert len(observations) == 1
    observation = observations[0]
    assert tail_start is not None
    assert not live
    assert observation["candidate"]["pid"] == row["child"]
    assert observation["firstObservedMs"] == stamps[0]
    # Neither the logged response time nor terminal evidence is a live sample.
    assert (
        tail_start + timing.served_offset
        <= observation["lastObservedMs"]
        < tail_start + timing.exit_offset
    )
    assert observation["lastObservedMs"] in stamps


def test_original_window_covers_two_ms_tail_after_pending_kernel_read(
    original, monkeypatch
):
    """Acquire the still-live original writer after a delayed prospective read."""
    monitor, command, row, _ = original
    tick = 1000
    tail_start = None
    inside_joint = False
    live = True
    pending: list[int] = []
    inspect = monitor.joint_inspector

    def timed_parent():
        nonlocal tick
        module.OriginalProviderCandidates.require_parent(monitor)
        if inside_joint:
            tick += 2

    def inspect_at_tail(pid):
        nonlocal live
        if (
            inside_joint
            and pid == row["child"]
            and tail_start is not None
            and live
            and tick >= tail_start + 7
        ):
            command("zombie")
            live = False
        return pty.process_identity(pid)

    def timed_joint(pid, start, clock):
        nonlocal inside_joint
        if tail_start is not None:
            pending.append(tick)
        inside_joint = True
        try:
            return inspect(pid, start, clock)
        finally:
            inside_joint = False

    def emit(event):
        nonlocal tail_start, tick, live
        if event["kind"] != "sample":
            return
        if tail_start is None:
            tail_start = event["capturedMonotonicMs"]
            tick = tail_start + 5
        else:
            if live:
                command("zombie")
                live = False
            command("reap")
            tick = 46000

    monkeypatch.setattr(monitor, "require_parent", timed_parent)
    monkeypatch.setattr(monitor, "_inspect_joint", timed_joint)
    monkeypatch.setattr(module, "process_identity", inspect_at_tail)
    observations = reader.capture_stderr_window(
        monitor,
        deadline=61000,
        verify=lambda: None,
        emit=emit,
        read_eligible_pids=lambda: frozenset({row["child"]}),
        clock=lambda: tick,
    )["observations"]
    assert tail_start is not None
    assert not live
    assert pending == [tail_start + 5]
    assert len(observations) == 1
    observed = observations[0]
    assert observed["firstObservedMs"] == tail_start
    assert tail_start + 2 <= observed["lastObservedMs"] < tail_start + 7


def test_changed_repeat_retains_original_and_current_joint_evidence(
    original, monkeypatch
):
    """An issued witness cannot excuse a changed current descriptor."""
    monitor, _, row, root = original
    prior = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.inspect_prospective_stderr

    def changed(candidate, observe):
        return replace(inspect(candidate, observe), inode=prior.inode + 1)

    monkeypatch.setattr(monitor, "inspect_prospective_stderr", changed)
    with pytest.raises(ValueError, match="joint provider witness changed"):
        monitor.acquire_stderr(
            frozenset({row["child"]}), established={row["child"]: prior}
        )
    acquisitions = [
        json.loads(path.read_bytes())
        for path in root.glob("acquisition-*.private.json")
    ]
    changed_outcome = next(
        entry for entry in acquisitions if entry["outcome"] == "changed-after-issuance"
    )
    assert changed_outcome["samplingComplete"] is False
    assert changed_outcome["originalWitness"]["inode"] == prior.inode
    assert changed_outcome["currentWitness"]["inode"] == prior.inode + 1
    assert monitor.retired


@pytest.mark.parametrize("terminal", [True, False])
def test_empty_verified_window_requires_original_group_closure(original, terminal):
    """A ready window at parent exit retains closure without inventing a sample."""
    monitor, command, _, _ = original
    tick = 1000

    def emit(event):
        nonlocal tick
        if event["kind"] == "ready" and terminal:
            command("finish")
        elif event["kind"] == "ready":
            tick = 46000

    def capture():
        return reader.capture_stderr_window(
            monitor,
            deadline=61000,
            verify=lambda: None,
            emit=emit,
            read_eligible_pids=frozenset,
            clock=lambda: tick,
        )

    if not terminal:
        with pytest.raises(ValueError, match="Original verified provider observation"):
            capture()
        return
    result = capture()
    assert result["observations"] == []
    assert result["executorGroupClosed"]
    assert result["samplingWindowComplete"]
    assert not result["executorAvailable"]
