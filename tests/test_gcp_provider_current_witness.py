"""Current joint witnesses preserve original identity and denial boundaries."""

import pytest

from plugins.terraform.scripts import (
    gcp_provider_process as module,
    gcp_provider_reader as reader,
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
