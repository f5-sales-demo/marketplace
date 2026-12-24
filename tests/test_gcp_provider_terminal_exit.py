"""Terminal provider races retain original identity and capability boundaries."""

import errno
import json
import os
from pathlib import Path
from types import MappingProxyType

import pytest

from plugins.terraform.scripts import (
    gcp_provider_process as module,
    gcp_provider_reader as reader,
    guest_pty as pty,
)
from tests.test_gcp_provider_stderr_pipe import original

__all__ = ["original"]


def test_matching_prospect_terminal_exit_before_issuance_retains_no_live_capability(
    original,
):
    """A real unreaped exit before inspection retains terminal evidence."""
    monitor, command, row, root = original
    inspect = monitor.candidate_inspector
    transitioned = False

    def exit_before_identity(pid, check_parent):
        nonlocal transitioned
        if pid == row["child"] and not transitioned:
            transitioned = True
            command("zombie")
        return inspect(pid, check_parent)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exit_before_identity)
        acquisition = monitor.acquire_stderr()
    assert transitioned
    assert not acquisition.witnesses
    assert not acquisition.incomplete_pids
    assert acquisition.terminal_pids == (row["child"],)
    assert not monitor.admitted
    assert not monitor.retired
    receipts = [
        json.loads(path.read_text()) for path in root.glob("acquisition-*.private.json")
    ]
    assert receipts[-1]["outcome"] == "terminal-before-issuance"
    assert receipts[-1]["identityFailure"]["state"] == "Z"
    assert not receipts[-1]["samplingComplete"]
    assert not receipts[-1]["applyPhaseQualified"]
    assert not receipts[-1]["signalsSent"]


@pytest.mark.parametrize("changed", ["pid", "uid", "parent", "group", "start", "state"])
def test_terminal_prospect_requires_exact_original_failed_identity(original, changed):
    """Terminal state cannot excuse a foreign or changed original identity."""
    monitor, command, row, root = original
    inspect = monitor.candidate_inspector

    def terminal_with_changed_identity(pid, check_parent):
        if pid != row["child"]:
            return inspect(pid, check_parent)
        command("zombie")
        raw = (Path("/proc") / str(pid) / "stat").read_text()
        split = raw.rfind(")") + 2
        fields = raw[split:].split()
        indexes = {"parent": 1, "group": 2, "start": 19}
        if changed in indexes:
            index = indexes[changed]
            fields[index] = str(int(fields[index]) + 1)
        elif changed == "state":
            fields[0] = "T"
        raw = raw[:split] + " ".join(fields)
        raise pty.ActorIdentityUnavailableError(
            pid + (changed == "pid"), raw, os.getuid() + (changed == "uid")
        )

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", terminal_with_changed_identity)
        with pytest.raises(pty.ActorIdentityUnavailableError):
            monitor.acquire_stderr()
    assert monitor.retired
    assert not monitor.admitted
    receipts = [
        json.loads(p.read_text()) for p in root.glob("acquisition-*.private.json")
    ]
    assert receipts[-1]["outcome"] == "identity-unavailable-before-issuance"
    assert not receipts[-1]["samplingComplete"]


def test_terminal_prospect_preserves_changed_input_failure(original):
    """A closed prospect does not release changed input guards."""
    monitor, command, row, _ = original
    inspect = monitor.candidate_inspector

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
            monitor.assert_inputs = lambda: (_ for _ in ()).throw(
                ValueError("original input changed")
            )
        return inspect(pid, check_parent)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        with pytest.raises(ValueError, match="original input changed"):
            monitor.acquire_stderr()
    assert monitor.retired
    assert not monitor.admitted


def test_terminal_prospect_and_persistence_errors_both_survive(original):
    """A terminal observation must be durably retained before continuing."""
    monitor, command, row, _ = original
    inspect = monitor.candidate_inspector
    persist = module.record
    failures = []
    persistence = OSError("terminal diagnostic persistence failed")

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        try:
            return inspect(pid, check_parent)
        except pty.ActorIdentityUnavailableError as error:
            failures.append(error)
            raise

    def reject_terminal(path, value):
        if value.get("outcome") == "terminal-before-issuance":
            raise persistence
        return persist(path, value)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        patches.setattr(module, "record", reject_terminal)
        with pytest.raises(ExceptionGroup) as captured:
            monitor.acquire_stderr()
    assert failures[0] in captured.value.exceptions
    assert persistence in captured.value.exceptions
    assert monitor.retired
    assert not monitor.admitted


def test_issued_original_cannot_be_reclassified_as_terminal_prospect(original):
    """A previously issued capability retains its strict lifetime guards."""
    monitor, command, row, _ = original
    witness = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.candidate_inspector

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        return inspect(pid, check_parent)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        acquisition = monitor.acquire_stderr()
    assert not acquisition.witnesses
    assert not acquisition.incomplete_pids
    assert not acquisition.terminal_pids
    assert acquisition.ended_pids == (row["child"],)
    assert not monitor.retired
    assert monitor.admitted[id(witness)] is witness
    receipts = [
        json.loads(path.read_text())
        for path in monitor.root.glob("acquisition-*.private.json")
    ]
    ending = [r for r in receipts if r["outcome"] == "terminal-after-issuance"]
    assert len(ending) == 1
    assert not ending[0]["samplingComplete"]
    assert not ending[0]["applyPhaseQualified"]
    with pytest.raises(pty.ActorIdentityUnavailableError):
        monitor.require_stderr(witness)
    assert monitor.retired


@pytest.mark.parametrize("changed", ["pid", "uid", "parent", "group", "start", "state"])
def test_issued_terminal_requires_exact_original_identity(original, changed):
    """Prior admission cannot excuse altered identity in the original failed read."""
    monitor, command, row, root = original
    witness = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.candidate_inspector

    def terminal_with_changed_identity(pid, check_parent):
        if pid != row["child"]:
            return inspect(pid, check_parent)
        command("zombie")
        raw = (Path("/proc") / str(pid) / "stat").read_text()
        split = raw.rfind(")") + 2
        fields = raw[split:].split()
        indexes = {"parent": 1, "group": 2, "start": 19}
        if changed in indexes:
            index = indexes[changed]
            fields[index] = str(int(fields[index]) + 1)
        elif changed == "state":
            fields[0] = "T"
        raw = raw[:split] + " ".join(fields)
        raise pty.ActorIdentityUnavailableError(
            pid + (changed == "pid"), raw, os.getuid() + (changed == "uid")
        )

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", terminal_with_changed_identity)
        with pytest.raises(pty.ActorIdentityUnavailableError):
            monitor.acquire_stderr()
    assert monitor.retired
    assert monitor.admitted[id(witness)] is witness
    receipts = [
        json.loads(p.read_text()) for p in root.glob("acquisition-*.private.json")
    ]
    endings = [
        r for r in receipts if r["outcome"] == "identity-unavailable-after-issuance"
    ]
    assert len(endings) == 1
    assert not endings[0]["samplingComplete"]


def test_issued_terminal_requires_independent_sdk_exit_status(original):
    """A kernel terminal snapshot does not substitute for the independent SDK."""
    monitor, command, row, _ = original
    witness = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.candidate_inspector
    process = pty.psutil.Process

    class ChangedSdk:
        def __init__(self, pid):
            self.original = process(pid)
            self.pid = pid

        def __getattr__(self, name):
            return getattr(self.original, name)

        def status(self):
            if self.pid == row["child"]:
                return pty.psutil.STATUS_RUNNING
            return self.original.status()

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        return inspect(pid, check_parent)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        patches.setattr(pty.psutil, "Process", ChangedSdk)
        with pytest.raises(pty.ActorIdentityUnavailableError):
            monitor.acquire_stderr()
    assert monitor.retired
    assert monitor.admitted[id(witness)] is witness


@pytest.mark.parametrize("reaped", [True, False])
def test_issued_terminal_reap_race_requires_both_observers(original, reaped):
    """An issued terminal PID can disappear between the kernel and SDK reads."""
    monitor, command, row, root = original
    witness = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.candidate_inspector
    initialize = pty.psutil.Process.__init__
    departed = False

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        return inspect(pid, check_parent)

    def inspect_sdk(self, pid):
        nonlocal departed
        if pid != row["child"]:
            initialize(self, pid)
            return
        if not departed and reaped:
            command("reap")
            departed = True
        raise pty.psutil.NoSuchProcess(pid)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        patches.setattr(pty.psutil.Process, "__init__", inspect_sdk)
        if not reaped:
            with pytest.raises(pty.ActorIdentityUnavailableError):
                monitor.acquire_stderr()
            assert monitor.retired
            return
        result = monitor.acquire_stderr()
    assert result.ended_pids == (row["child"],)
    assert not result.witnesses
    assert monitor.admitted[id(witness)] is witness
    assert not monitor.retired
    receipts = [
        json.loads(path.read_text()) for path in root.glob("acquisition-*.private.json")
    ]
    (ending,) = [r for r in receipts if r["outcome"] == "terminal-after-issuance"]
    assert ending["terminalEvidence"]["independentSdkStatus"] == "reaped"
    assert not ending["samplingComplete"]
    assert not ending["applyPhaseQualified"]
    assert not ending["signalsSent"]


def test_issued_terminal_and_persistence_errors_both_survive(original):
    """Keep the original terminal failure if its durable ending cannot be published."""
    monitor, command, row, _ = original
    monitor.acquire_stderr()
    inspect = monitor.candidate_inspector
    persist = module.record
    failures = []
    persistence = OSError("issued terminal persistence failed")

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        try:
            return inspect(pid, check_parent)
        except pty.ActorIdentityUnavailableError as error:
            failures.append(error)
            raise

    def reject_terminal(path, value):
        if value.get("outcome") == "terminal-after-issuance":
            raise persistence
        return persist(path, value)

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        patches.setattr(module, "record", reject_terminal)
        with pytest.raises(ExceptionGroup) as captured:
            monitor.acquire_stderr()
    assert failures[0] in captured.value.exceptions
    assert persistence in captured.value.exceptions
    assert monitor.retired


def test_terminal_sdk_evidence_survives_reaping_after_corroboration(original):
    monitor, command, row, root = original
    witness = monitor.acquire_stderr().witnesses[0]
    inspect = monitor.candidate_inspector
    process = pty.psutil.Process
    corroborated = False
    replacement: dict[str, int] = {}

    def exited(pid, check_parent):
        if pid == row["child"]:
            command("zombie")
        return inspect(pid, check_parent)

    class ObservedSdk:
        def __init__(self, pid):
            self.original = process(pid)
            self.pid = pid

        def __getattr__(self, name):
            return getattr(self.original, name)

        def status(self):
            nonlocal corroborated
            status = self.original.status()
            if self.pid == row["child"] and status == pty.psutil.STATUS_ZOMBIE:
                corroborated = True
            return status

    def reaped_after_final_kernel_check():
        if corroborated and not replacement:
            # This callback runs after SDK and the closing kernel read.
            # The parent cooperatively reaps its own child through EOF/wait.
            replacement.update(command("replace"))

    with pytest.MonkeyPatch.context() as patches:
        patches.setattr(monitor, "_inspect_candidate", exited)
        patches.setattr(pty.psutil, "Process", ObservedSdk)
        patches.setattr(monitor, "assert_inputs", reaped_after_final_kernel_check)
        acquisition = monitor.acquire_stderr()
    assert corroborated
    assert replacement
    assert replacement["child"] != row["child"]
    assert row["child"] in acquisition.ended_pids
    assert row["child"] not in acquisition.terminal_pids
    assert not any(w.provider.pid == row["child"] for w in acquisition.witnesses)
    assert not monitor.retired
    assert monitor.admitted[id(witness)] is witness
    endings = [
        json.loads(p.read_text()) for p in root.glob("acquisition-*.private.json")
    ]
    ending = next(r for r in endings if r.get("outcome") == "terminal-after-issuance")
    assert ending["terminalEvidence"]["originalCandidate"]["pid"] == row["child"]
    assert (
        ending["terminalEvidence"]["independentSdkStatus"] == pty.psutil.STATUS_ZOMBIE
    )
    assert not ending["terminalEvidence"]["identityQualified"]
    assert not ending["samplingComplete"]
    assert not ending["applyPhaseQualified"]
    assert not ending["signalsSent"]
    with pytest.raises(
        (
            pty.ActorIdentityUnavailableError,
            FileNotFoundError,
            ProcessLookupError,
            ValueError,
        )
    ):
        monitor.require_stderr(witness)
    assert monitor.retired


@pytest.mark.parametrize("terminal", [True, False])
@pytest.mark.parametrize("missing_read", [2, 3])
def test_stderr_executable_disappears_during_original_revalidation(
    original, monkeypatch, terminal, missing_read
):
    """The original provider can become a zombie while resolving its executable."""
    monitor, command, row, root = original
    pid = row["child"]
    eligible = frozenset({pid})
    witness = monitor.acquire_stderr(eligible).witnesses[0]
    executable = Path("/proc") / str(pid) / "exe"
    original_resolve = Path.resolve
    reads = 0

    def resolve(path, strict=False):
        nonlocal reads
        if path == executable and strict:
            reads += 1
            if reads == missing_read:
                if terminal:
                    command("zombie")
                raise FileNotFoundError(
                    errno.ENOENT, os.strerror(errno.ENOENT), str(path)
                )
        return original_resolve(path, strict=strict)

    monkeypatch.setattr(Path, "resolve", resolve)
    if not terminal:
        with pytest.raises(FileNotFoundError):
            monitor.acquire_stderr(eligible, established={pid: witness})
        assert monitor.retired
        return
    result = monitor.acquire_stderr(eligible, established={pid: witness})
    assert reads == missing_read
    assert result.ended_pids == (pid,)
    assert not result.witnesses
    assert not monitor.retired
    assert monitor.admitted[id(witness)] is witness
    events = [
        json.loads(path.read_text()) for path in root.glob("acquisition-*.private.json")
    ]
    (ending,) = [r for r in events if r["outcome"] == "terminal-after-issuance"]
    assert (
        ending["terminalEvidence"]["independentSdkStatus"] == pty.psutil.STATUS_ZOMBIE
    )
    assert not ending["samplingComplete"]


@pytest.mark.parametrize(
    "denial",
    [
        "terminal-provider",
        "reaped-provider",
        "exiting-provider",
        "exiting-unconfirmed",
        "live-provider",
        "parent",
    ],
)
def test_established_stderr_denial_requires_original_provider_exit(
    original, monkeypatch, denial
):
    """Terminal descriptor loss cannot extend the last verified sample."""
    monitor, command, row, root = original
    pid = row["child"]
    eligible = frozenset({pid})
    witness = monitor.acquire_stderr(eligible).witnesses[0]
    inspect = monitor.descriptor
    writer_reads = 0
    denied = False

    def deny_descriptor(actor, descriptor, *args):
        nonlocal writer_reads, denied
        if (actor, descriptor) == (pid, 2):
            writer_reads += 1
        if denial == "parent":
            matches = (actor, descriptor) == (row["parent"], witness.parent_fd)
        else:
            matches = (actor, descriptor) == (pid, 2) and writer_reads == 2
        if matches:
            if denial in (
                "terminal-provider",
                "exiting-provider",
                "reaped-provider",
                "parent",
            ):
                command("zombie")
            denied = True
            message = os.strerror(errno.EACCES)
            error = PermissionError(
                errno.EACCES, message, f"/proc/{actor}/fd/{descriptor}"
            )
            failure = module.ProviderDescriptorAccessDeniedError(
                actor, descriptor, error, pty.now_ms()
            )
            if denial.startswith("exiting-"):
                snapshot = dict(failure.snapshot)
                head, fields = snapshot["actorStatAfterFailure"].rsplit(") ", 1)
                fields = fields.split()
                fields[0], fields[6] = "R", str(int(fields[6]) | 4)
                snapshot["actorStatAfterFailure"] = head + ") " + " ".join(fields)
                failure.snapshot = MappingProxyType(snapshot)
            if denial == "reaped-provider":
                assert command("replace")["child"] != pid
            raise failure from error
        return inspect(actor, descriptor, *args)

    monkeypatch.setattr(monitor, "descriptor", deny_descriptor)
    if denial in ("exiting-unconfirmed", "live-provider", "parent"):
        with pytest.raises(module.ProviderDescriptorAccessDeniedError):
            monitor.acquire_stderr(eligible, established={pid: witness})
        assert denied
        assert monitor.retired
        return

    result = monitor.acquire_stderr(eligible, established={pid: witness})
    assert denied
    assert not monitor.retired
    assert result.ended_pids == (pid,)
    assert not result.witnesses
    assert not result.incomplete_pids
    assert monitor.admitted[id(witness)] is witness
    endings = [
        json.loads(path.read_text()) for path in root.glob("acquisition-*.private.json")
    ]
    (ending,) = [r for r in endings if r["outcome"] == "terminal-after-issuance"]
    assert ending["descriptorAccessFailure"]["errno"] == errno.EACCES
    assert ending["descriptorAccessFailure"]["stateAtDenial"] == "unknown"
    expected_status = (
        "reaped" if denial == "reaped-provider" else pty.psutil.STATUS_ZOMBIE
    )
    assert ending["terminalEvidence"]["independentSdkStatus"] == expected_status
    assert not ending["samplingComplete"]
    assert not ending["applyPhaseQualified"]


def test_default_polling_observes_short_rpc_tail_before_original_exit(
    original, monkeypatch
):
    """A provider's real terminal transition must not hide a short RPC tail."""
    monitor, command, row, _ = original
    tick = [1000]
    exited = [False]

    def advance(seconds):
        if exited[0]:
            tick[0] = 46000
            return
        tick[0] += round(seconds * 1000)
        if tick[0] >= 1220:
            command("zombie")
            exited[0] = True

    monkeypatch.setattr(reader.time, "sleep", advance)
    result = reader.capture_stderr_window(
        monitor,
        deadline=100000,
        verify=lambda: None,
        emit=lambda _value: None,
        clock=lambda: tick[0],
    )
    observation = next(
        item
        for item in result["observations"]
        if item["candidate"]["pid"] == row["child"]
    )
    assert observation["firstObservedMs"] <= 1180
    assert observation["lastObservedMs"] >= 1200
    assert observation["lastObservedMs"] < 1220
    assert result["windowDeadlineMs"] == 46000
    assert result["samplingWindowComplete"]


@pytest.mark.parametrize("terminal", [True, False])
def test_issued_provider_executable_loss_during_exit_transition(
    original, monkeypatch, terminal
):
    """Require exact issued ownership and independent termination after exe loss."""
    monitor, command, row, root = original
    pid = row["child"]
    eligible = frozenset({pid})
    witness = monitor.acquire_stderr(eligible).witnesses[0]
    executable = Path("/proc") / str(pid) / "exe"
    resolve_original = Path.resolve
    read_original = Path.read_text
    reads = 0
    transient = 0

    def resolve(path, strict=False):
        nonlocal reads, transient
        if path == executable and strict:
            reads += 1
            if reads == 3:
                if terminal:
                    command("zombie")
                transient = 2
                raise FileNotFoundError(
                    errno.ENOENT, os.strerror(errno.ENOENT), str(path)
                )
        return resolve_original(path, strict=strict)

    def read_text(path, *args, **kwargs):
        nonlocal transient
        raw = read_original(path, *args, **kwargs)
        if path == executable.with_name("stat") and transient:
            transient -= 1
            head, fields = raw.rsplit(") ", 1)
            fields = fields.split()
            fields[0], fields[6] = "R", str(int(fields[6]) | 4)
            return head + ") " + " ".join(fields)
        return raw

    monkeypatch.setattr(Path, "resolve", resolve)
    monkeypatch.setattr(Path, "read_text", read_text)
    if not terminal:
        with pytest.raises(FileNotFoundError):
            monitor.acquire_stderr(eligible, established={pid: witness})
        assert monitor.retired
        return
    result = monitor.acquire_stderr(eligible, established={pid: witness})
    assert result.ended_pids == (pid,)
    assert not result.witnesses
    assert not result.incomplete_pids
    assert not monitor.retired
    assert monitor.admitted[id(witness)] is witness
    events = [
        json.loads(path.read_text()) for path in root.glob("acquisition-*.private.json")
    ]
    (ending,) = [
        event for event in events if event["outcome"] == "terminal-after-issuance"
    ]
    assert ending["identityFailure"]["exiting"]
    assert not ending["samplingComplete"]
    assert (
        ending["terminalEvidence"]["independentSdkStatus"] == pty.psutil.STATUS_ZOMBIE
    )
