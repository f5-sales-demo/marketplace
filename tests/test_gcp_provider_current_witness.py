"""Current joint witnesses preserve original identity and denial boundaries."""

import hashlib
from pathlib import Path

import pytest

from plugins.terraform.scripts import (
    gcp_provider_process as module,
    gcp_provider_reader as reader,
    guest_pty as pty,
)
from tests.test_gcp_provider_stderr_pipe import original

__all__ = ["original"]


def test_current_joint_witness_avoids_redundant_descriptor_inspection(
    original, monkeypatch
):
    """An already verified current acquisition retains all original pipe fields."""
    monitor, _, row, _ = original
    state = reader.WindowSamplingState()
    first = monitor.acquire_stderr()
    first_by_pid = {w.provider.pid: w for w in first.witnesses}
    proposed = state.propose(
        monitor, tuple(w.provider for w in first.witnesses), first_by_pid, 10
    )
    state.commit(proposed, 10)
    current = monitor.acquire_stderr()
    current_by_pid = {w.provider.pid: w for w in current.witnesses}

    def redundant(_witness):
        message = (
            "Redundant descriptor read must not replace the current joint acquisition"
        )
        raise PermissionError(message)

    monkeypatch.setattr(monitor, "require_stderr", redundant)
    proposed = state.propose(
        monitor, tuple(w.provider for w in current.witnesses), current_by_pid, 20
    )
    state.commit(proposed, 20)
    assert state.observations[row["child"]]["presentAtLastSample"] is True
    assert state.observations[row["child"]]["firstObservedMs"] == 10
    assert state.observations[row["child"]]["lastObservedMs"] == 20
    assert state.observations[row["child"]]["stderr"]["inode"] == str(
        first_by_pid[row["child"]].inode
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

    def inspect_eligible(candidate: module.ProviderCandidate):
        inspected.append(candidate.pid)
        assert candidate.pid != schema["child"]
        if deny_eligible:
            message = "fixture descriptor access denied"
            raise PermissionError(message)
        return inspect(candidate)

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
