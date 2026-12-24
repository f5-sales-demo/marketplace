"""Inspect original Terraform-owned provider candidates through kernel and SDK reads.

This records candidates; it never chooses the first process or qualifies an
apply RPC. The compiled controller must join its original execution events.
"""

# The native reader binds this module as one admitted source.
# pylint: disable=too-many-lines
from __future__ import annotations

import errno
import os
import re
import stat
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from types import MappingProxyType
from typing import TYPE_CHECKING, NoReturn, cast
from uuid import uuid4

from .guest_pty import (
    PROC_STAT_MIN_FIELDS,
    ActorIdentity,
    ActorIdentityUnavailableError,
    check_terminal_executable_loss,
    corroborate_terminal_actor,
    pinned,
    process_identity,
    record,
    terminal_actor_snapshot,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator, Mapping


PROVIDER_STDERR_FD = 2


class ProviderCandidateUnavailableError(ValueError):
    """An admitted candidate exited before any creation witness was issued."""


def _reject(message: str) -> NoReturn:
    """Refuse changed original inputs without exposing private data."""
    raise ValueError(message)


@dataclass(frozen=True, eq=False)
class ProviderCandidate:
    """An immutable candidate issued only by its original monitor invocation."""

    pid: int
    group: int
    start: str
    boot: str
    parent: int
    executable_sha256: str


@dataclass(frozen=True, eq=False)
class ProviderStderrPipe:
    """An original monitor-issued FIFO witness, never RPC authorization."""

    provider: ProviderCandidate
    parent_fd: int
    device: int
    inode: int
    provider_flags: int
    parent_flags: int

    def comparison_fields(self) -> dict[str, object]:
        """Compare the witness fields without serializing the capability."""
        return {**vars(self), "provider": dict(vars(self.provider))}


@dataclass
class ProviderWitnessState:
    """Keep original capabilities and the current acquisition in one state."""

    admitted: dict[int, ProviderCandidate | ProviderStderrPipe] = field(
        default_factory=dict
    )
    current_acquisition: tuple[ProviderStderrPipe, ...] = ()


@dataclass(frozen=True)
class ProviderAcquisition:
    """Jointly issued witnesses and explicitly incomplete prospective samples."""

    witnesses: tuple[ProviderStderrPipe, ...]
    incomplete_pids: tuple[int, ...]
    terminal_pids: tuple[int, ...] = ()
    ended_pids: tuple[int, ...] = ()
    observed_monotonic_ms: Mapping[int, int] = field(default_factory=dict)


@dataclass(frozen=True)
class PinnedExecutable:
    """One original canonical executable and its reviewed digest."""

    path: Path
    sha256: str


@dataclass(frozen=True)
class ProviderExecutables:
    """The original Terraform, Google provider and optional bootstrap images."""

    terraform: PinnedExecutable
    provider: PinnedExecutable
    bootstrap: PinnedExecutable | None = None


class ProviderDescriptorAccessDeniedError(PermissionError):
    """Retain a denied read and later diagnostics without qualifying identity."""

    def __init__(
        self, pid: int, descriptor: int, error: PermissionError, started_ms: int
    ) -> None:
        """Keep original OS error fields and explicitly distinguish later reads."""
        observed_ms = time.monotonic_ns() // 1000000
        super().__init__(error.errno, error.strerror, error.filename)
        raw = None
        diagnostic_error = None
        try:
            raw = (Path("/proc") / str(pid) / "stat").read_text()
        except OSError as unavailable:
            diagnostic_error = type(unavailable).__name__
        self.snapshot = MappingProxyType(
            {
                "pid": pid,
                "descriptor": descriptor,
                "errno": error.errno,
                "filename": error.filename,
                "readStartedMs": started_ms,
                "deniedObservedMs": observed_ms,
                "diagnosticsCompletedMs": time.monotonic_ns() // 1000000,
                "actorStatAfterFailure": raw,
                "actorStatAfterFailureErrorType": diagnostic_error,
                "stateAtDenial": "unknown",
                "identityQualified": False,
                "samplingComplete": False,
                "signalsSent": False,
            }
        )


class OriginalProviderCandidates:
    """Retain all original candidates without latest-PID or replacement adoption."""

    def __init__(
        self,
        root: Path,
        parent: ActorIdentity,
        *,
        executables: ProviderExecutables,
        assert_inputs: Callable[[], None],
    ) -> None:
        """Admit the original executor and immutable executable inputs."""
        if (
            process_identity(parent["pid"]) != parent
            or parent["group"] != parent["pid"]
        ):
            _reject("Original executor group required")
        self.parent = cast("ActorIdentity", MappingProxyType(dict(parent)))
        self.assert_inputs = assert_inputs
        self.root = root
        root.mkdir(mode=448)
        self.root_identity = self.directory_identity(root)
        self.witness_state = ProviderWitnessState()
        self.executables = executables
        self.files = {
            binding.path: pinned(binding.path, binding.sha256)
            for binding in (executables.terraform, executables.provider)
        }
        if executables.bootstrap is not None:
            binding = executables.bootstrap
            self.files[binding.path] = pinned(binding.path, binding.sha256)
        self.parents = {
            path.parent: self.directory_identity(path.parent, private=False)
            for path in self.files
        }
        self.executed = False
        self.retired = False
        self.check_inputs()

    @property
    def admitted(self) -> dict[int, ProviderCandidate | ProviderStderrPipe]:
        """Preserve the original monitor's capability registry interface."""
        return self.witness_state.admitted

    @property
    def terraform(self) -> Path:
        """Return an original admitted executable binding."""
        return self.executables.terraform.path

    @property
    def provider(self) -> Path:
        """Return an original admitted executable binding."""
        return self.executables.provider.path

    @property
    def provider_sha256(self) -> str:
        """Return an original admitted executable binding."""
        return self.executables.provider.sha256

    @property
    def bootstrap(self) -> Path | None:
        """Return an original admitted executable binding."""
        return self.executables.bootstrap.path if self.executables.bootstrap else None

    @staticmethod
    def directory_identity(
        path: Path, *, private: bool = True
    ) -> tuple[int, int, int, int]:
        """Verify and retain an owned canonical directory identity."""
        value = path.lstat()
        if (
            path.resolve(strict=True) != path
            or not stat.S_ISDIR(value.st_mode)
            or value.st_uid != os.getuid()
            or value.st_mode & (63 if private else 18)
        ):
            _reject("Original owned provider evidence directory required")
        return (value.st_dev, value.st_ino, value.st_uid, value.st_mode)

    def check_inputs(self) -> None:
        """Check local metadata, then verify the bound request and its sources."""
        if self.directory_identity(self.root) != self.root_identity:
            _reject("Original provider evidence directory changed")
        for path, expected in self.files.items():
            value = path.lstat()
            current = (
                value.st_dev,
                value.st_ino,
                value.st_mtime_ns,
                value.st_ctime_ns,
                value.st_mode,
            )
            if (
                current != expected
                or value.st_uid != os.getuid()
                or value.st_nlink != 1
                or (
                    self.directory_identity(path.parent, private=False)
                    != self.parents[path.parent]
                )
            ):
                _reject("Original provider executable input changed")
        self.assert_inputs()

    def require_parent(self) -> None:
        """Verify the original executor identity and bootstrap transition."""
        if process_identity(self.parent["pid"]) != self.parent:
            _reject("Original executor identity changed")
        self._require_parent_image()

    def _require_parent_image(self) -> None:
        """Recheck the original executor's admitted executable transition."""
        image = (Path("/proc") / str(self.parent["pid"]) / "exe").resolve(strict=True)
        if image == self.terraform:
            self.executed = True
        elif image != self.bootstrap or self.executed:
            _reject("Original executor image changed")

    def failure(self, error: Exception) -> None:
        """Retire the monitor and preserve an attributed failure receipt."""
        self.retired = True
        try:
            record(
                self.root / ("failure-" + uuid4().hex + ".private.json"),
                {
                    "schemaVersion": 1,
                    "kind": "provider-candidate-failure",
                    "executor": dict(self.parent),
                    "errorType": type(error).__name__,
                    **(
                        {"identityFailure": dict(error.snapshot)}
                        if isinstance(error, ActorIdentityUnavailableError)
                        else {}
                    ),
                    **(
                        {"descriptorAccessFailure": dict(error.snapshot)}
                        if isinstance(error, ProviderDescriptorAccessDeniedError)
                        else {}
                    ),
                    "applyPhaseQualified": False,
                    "signalsSent": False,
                },
            )
        except Exception as persistence_error:  # noqa: BLE001, RUF100 - preserve the capture failure and the retention failure
            message = "Original provider capture and persistence failed"
            raise ExceptionGroup(message, [error, persistence_error]) from None

    def inspect_candidate(
        self, pid: int
    ) -> tuple[ProviderCandidate, dict[str, object]]:
        """Inspect a candidate with an independently verified executor identity."""
        return self._inspect_candidate(pid, self.require_parent)

    def _inspect_candidate(
        self, pid: int, check_parent: Callable[[], None]
    ) -> tuple[ProviderCandidate, dict[str, object]]:
        """Read and bracket the original provider's process and executable."""
        raw = (Path("/proc") / str(pid) / "stat").read_text()
        fields = raw[raw.rfind(")") + 2 :].split()
        if (
            int(fields[1]) != self.parent["pid"]
            or int(fields[2]) != self.parent["group"]
        ):
            _reject("Original provider executor ownership differs")
        first = process_identity(pid)
        if first["group"] != int(fields[2]) or first["start"] != fields[19]:
            _reject("Original provider identity changed since kernel stat")
        image = (Path("/proc") / str(pid) / "exe").resolve(strict=True)
        if image != self.provider:
            _reject("Original provider executable identity differs")
        sdk_kernel = process_identity(pid)
        if sdk_kernel != first:
            _reject("Original provider identity changed during capture")
        check_parent()
        candidate = ProviderCandidate(
            pid,
            first["group"],
            first["start"],
            first["boot"],
            self.parent["pid"],
            self.provider_sha256,
        )
        evidence = {
            "schemaVersion": 1,
            "kind": "original-provider-candidate",
            "executor": dict(self.parent),
            "identity": first,
            "providerSha256": self.provider_sha256,
            "parent": self.parent["pid"],
            "kernelStat": raw,
            "independentKernelSdkIdentity": sdk_kernel,
            "capturedMonotonicMs": time.monotonic_ns() // 1000000,
            "applyPhaseQualified": False,
            "signalsSent": False,
        }
        return candidate, evidence

    def capture(self, pid: int) -> ProviderCandidate:
        """Retain and issue the legacy independent process witness."""
        candidate, evidence = self.inspect_candidate(pid)
        self.check_inputs()
        record(self.root / ("provider-" + uuid4().hex + ".private.json"), evidence)
        self.admitted[id(candidate)] = candidate
        return candidate

    def discover(
        self,
        *,
        retain_terminal: Callable[[int, list[str], ActorIdentityUnavailableError], bool]
        | None = None,
    ) -> tuple[ProviderCandidate, ...]:
        """Preserve all original candidates without choosing one."""
        if self.retired:
            _reject("Original provider capture is retired")
        try:
            self.check_inputs()
            self.require_parent()
            found = []
            for folder in Path("/proc").iterdir():
                if not folder.name.isdecimal():
                    continue
                pid = int(folder.name)
                try:
                    raw = (folder / "stat").read_text()
                    fields = raw[raw.rfind(")") + 2 :].split()
                    if (
                        int(fields[1]) != self.parent["pid"]
                        or int(fields[2]) != self.parent["group"]
                    ):
                        continue
                    if (folder / "exe").resolve(strict=True) != self.provider:
                        continue
                    found.append(self.capture(pid))
                except ActorIdentityUnavailableError as error:
                    if retain_terminal is None or not retain_terminal(
                        pid, fields, error
                    ):
                        raise
                except (FileNotFoundError, ProcessLookupError):
                    continue
            self.check_inputs()
            self.require_parent()
        except Exception as error:
            self.failure(error)
            raise
        return tuple(found)

    def require(self, candidate: ProviderCandidate) -> None:
        """Reinspect only a candidate admitted by this original monitor."""
        self._require(candidate, before_witness=False)

    def require_before_witness(self, candidate: ProviderCandidate) -> None:
        """Distinguish exit before witness issuance; changed identities still retire."""
        self._require(candidate, before_witness=True)

    def _require(self, candidate: ProviderCandidate, *, before_witness: bool) -> None:
        """Keep strict ownership checks for both original inspection phases."""
        if self.retired:
            _reject("Original provider capture is retired")
        if (
            not isinstance(candidate, ProviderCandidate)
            or self.admitted.get(id(candidate)) is not candidate
        ):
            _reject("An admitted original provider candidate is required")
        try:
            self.check_inputs()
            self.require_parent()
            try:
                current = self.capture(candidate.pid)
            except (FileNotFoundError, ProcessLookupError) as error:
                if before_witness:
                    message = "Original provider candidate disappeared before witness"
                    raise ProviderCandidateUnavailableError(message) from error
                _reject("Original provider candidate disappeared")
            if asdict(current) != asdict(candidate):
                _reject("Original provider candidate changed")
            self.check_inputs()
        except ProviderCandidateUnavailableError:
            # The creation observer must retain this incomplete candidate. No
            # witness or target coverage is granted; strict callers never enter here.
            raise
        except Exception as error:
            self.failure(error)
            raise

    @staticmethod
    def _inspect_descriptor(
        pid: int, descriptor: int, observe: Callable[[], None] | None = None
    ) -> tuple[int, int, int]:
        """Read kernel FIFO and fdinfo identities without consuming stream bytes."""
        root = Path("/proc") / str(pid)
        path = root / "fd" / str(descriptor)
        first = path.stat()
        if not stat.S_ISFIFO(first.st_mode):
            _reject("Original provider stderr must be a FIFO")
        if str(path.readlink()) != f"pipe:[{first.st_ino}]":
            _reject("Original provider stderr FIFO identity differs")
        rows = (root / "fdinfo" / str(descriptor)).read_text().splitlines()
        flags = [
            row.split(":", 1)[1].strip() for row in rows if row.startswith("flags:")
        ]
        inodes = [
            row.split(":", 1)[1].strip() for row in rows if row.startswith("ino:")
        ]
        if (
            len(flags) != 1
            or re.fullmatch(r"[0-7]+", flags[0]) is None
            or inodes != [str(first.st_ino)]
        ):
            _reject("Original provider stderr descriptor information differs")
        if observe is not None:
            observe()
        second = path.stat()
        if (first.st_dev, first.st_ino, first.st_mode) != (
            second.st_dev,
            second.st_ino,
            second.st_mode,
        ):
            _reject("Original provider stderr changed during kernel capture")
        return (first.st_dev, first.st_ino, int(flags[0], 8))

    @staticmethod
    def descriptor(
        pid: int, descriptor: int, observe: Callable[[], None] | None = None
    ) -> tuple[int, int, int]:
        """Stop on denied inspection and retain a distinct later actor snapshot."""
        started_ms = time.monotonic_ns() // 1000000
        try:
            return OriginalProviderCandidates._inspect_descriptor(
                pid, descriptor, observe
            )
        except PermissionError as error:
            raise ProviderDescriptorAccessDeniedError(
                pid, descriptor, error, started_ms
            ) from error

    def inspect_pipe(
        self,
        candidate: ProviderCandidate,
        require_candidate: Callable[[], None],
        observe: Callable[[], None] | None = None,
    ) -> ProviderStderrPipe:
        """Corroborate the verified actor's fd2 and recheck it before the writer reread."""
        writer = self.descriptor(candidate.pid, PROVIDER_STDERR_FD)
        if writer[2] & os.O_ACCMODE != os.O_WRONLY:
            _reject("Original provider stderr write end required")
        readers = []
        with os.scandir(f"/proc/{candidate.parent}/fd") as descriptors:
            for entry in descriptors:
                if not entry.name.isdecimal():
                    _reject("Original parent stderr descriptor identity malformed")
                try:
                    value = entry.stat()
                    if (
                        not stat.S_ISFIFO(value.st_mode)
                        or (value.st_dev, value.st_ino) != writer[:2]
                    ):
                        continue
                    fd = int(entry.name)
                    observed = self.descriptor(candidate.parent, fd)
                    if observed[:2] != writer[:2]:
                        _reject("Original parent stderr FIFO changed during capture")
                    if observed[2] & os.O_ACCMODE == os.O_RDONLY:
                        readers.append((fd, observed))
                except FileNotFoundError:
                    continue
        if len(readers) != 1:
            _reject("Original provider stderr parent reader missing or ambiguous")
        parent_fd, reader = readers[0]
        if self.descriptor(candidate.parent, parent_fd) != reader:
            _reject("Original provider stderr pipe changed during capture")
        require_candidate()
        # The original writer's flag/inode read and confirming stat bracket
        # the live observation. The later input checks do not advance it.
        if self.descriptor(candidate.pid, PROVIDER_STDERR_FD, observe) != writer:
            _reject("Original provider stderr pipe changed during capture")
        return ProviderStderrPipe(candidate, parent_fd, *writer, reader[2])

    def inspect_stderr(self, candidate: ProviderCandidate) -> ProviderStderrPipe:
        """Reinspect an issued candidate and verify inputs before returning its FIFO."""
        self.require(candidate)
        witness = self.inspect_pipe(candidate, lambda: self.require(candidate))
        self.check_inputs()
        return witness

    def inspect_prospective_stderr(
        self, candidate: ProviderCandidate, observe: Callable[[], None] = lambda: None
    ) -> ProviderStderrPipe:
        """Stamp the writer recheck within the enclosing executor identity checks."""

        def require_candidate() -> None:
            with check_terminal_executable_loss(candidate.pid):
                current, _ = self._inspect_candidate(
                    candidate.pid, self._require_parent_image
                )
            if vars(current) != vars(candidate):
                _reject("Prospective original provider identity changed")

        return self.inspect_pipe(candidate, require_candidate, observe)

    def _terminal_prospect(
        self, pid: int, discovered: list[str], error: ActorIdentityUnavailableError
    ) -> bool:
        """Match an unissued terminal actor without granting live identity."""
        snapshot = error.snapshot
        raw = snapshot.get("kernelStat")
        if not isinstance(raw, str):
            return False
        fields = raw[raw.rfind(")") + 2 :].split()
        return (
            snapshot.get("pid") == pid
            and snapshot.get("uid") == os.getuid()
            and snapshot.get("state") in ("Z", "X")
            and len(fields) >= PROC_STAT_MIN_FIELDS
            and raw.split(" ", 1)[0] == str(pid)
            and fields[0] == snapshot["state"]
            and all(fields[index] == discovered[index] for index in (1, 2, 19))
            and not any(
                isinstance(value, ProviderCandidate) and value.pid == pid
                for value in self.admitted.values()
            )
        )

    def _retain_terminal_prospect(
        self,
        pid: int,
        discovered: list[str],
        prospective: dict[str, object],
        error: ActorIdentityUnavailableError,
    ) -> bool:
        """Persist the failed read before accepting an unissued terminal outcome."""
        terminal = self._terminal_prospect(pid, discovered, error)
        try:
            record(
                self.root / ("acquisition-" + uuid4().hex + ".private.json"),
                {
                    **prospective,
                    "outcome": (
                        "terminal-before-issuance"
                        if terminal
                        else "identity-unavailable-before-issuance"
                    ),
                    "samplingComplete": False,
                    "identityFailure": dict(error.snapshot),
                },
            )
        except Exception as persistence_error:  # noqa: BLE001, RUF100 - preserve the prospective identity and retention failures
            message = "Prospective identity failure and persistence failed"
            raise ExceptionGroup(message, [error, persistence_error]) from None
        if terminal:
            self.check_inputs()
            self.require_parent()
        return terminal

    def corroborate_terminal_candidate(
        self, pid: int, discovered: list[str], snapshot: Mapping[str, object]
    ) -> dict[str, object] | None:
        """Corroborate an original issued actor's exit; never issue live identity."""
        known = [
            value
            for value in self.admitted.values()
            if isinstance(value, ProviderCandidate) and value.pid == pid
        ]
        if not known or any(asdict(value) != asdict(known[0]) for value in known):
            return None
        candidate = known[0]
        raw = snapshot.get("kernelStat")
        if not isinstance(raw, str):
            return None
        fields = raw[raw.rfind(")") + 2 :].split()
        if not self._issued_terminal_snapshot_matches(
            candidate, pid, discovered, snapshot, raw, fields
        ):
            return None
        ending = corroborate_terminal_actor(
            pid, candidate.parent, candidate.group, fields, raw
        )
        if ending is None or (snapshot["uid"] is None and ending[1] != "reaped"):
            return None
        after, terminal_status = ending
        self.check_inputs()
        self.require_parent()
        return {
            "originalCandidate": asdict(candidate),
            "kernelStat": after,
            "independentSdkStatus": terminal_status,
            "identityQualified": False,
        }

    def _issued_terminal_snapshot_matches(
        self,
        candidate: ProviderCandidate,
        pid: int,
        discovered: list[str],
        snapshot: Mapping[str, object],
        raw: str,
        fields: list[str],
    ) -> bool:
        """Match the exact issued actor, parent and boot without granting live identity."""
        boot_path = Path("/proc/sys/kernel/random/boot_id")
        return not (
            snapshot.get("pid") != pid
            or snapshot.get("uid", -1) not in (None, os.getuid())
            or (
                snapshot.get("state") not in ("Z", "X")
                and snapshot.get("exiting") is not True
            )
            or (len(fields) < PROC_STAT_MIN_FIELDS)
            or (raw.split(" ", 1)[0] != str(pid))
            or (fields[0] != snapshot["state"])
            or any(fields[index] != discovered[index] for index in (1, 2, 19))
            or (int(fields[1]) != candidate.parent)
            or (int(fields[2]) != candidate.group)
            or (fields[19] != candidate.start)
            or (candidate.parent != self.parent["pid"])
            or (candidate.group != self.parent["group"])
            or (candidate.boot != self.parent["boot"])
            or (candidate.executable_sha256 != self.provider_sha256)
            or boot_path.read_text().strip() != candidate.boot
        )

    def _retain_terminal_issued_provider(
        self,
        pid: int,
        discovered: list[str],
        prospective: dict[str, object],
        error: ActorIdentityUnavailableError | ProviderDescriptorAccessDeniedError,
    ) -> bool:
        """Persist the original terminal outcome before retiring an issued actor."""
        if isinstance(error, ProviderDescriptorAccessDeniedError):
            denied = error.snapshot
            snapshot = (
                terminal_actor_snapshot(
                    pid, denied["actorStatAfterFailure"], issued_transition=True
                )
                if (denied["pid"], denied["descriptor"], denied["errno"])
                == (pid, PROVIDER_STDERR_FD, errno.EACCES)
                else None
            )
            failure_key = "descriptorAccessFailure"
            refused = "descriptor-unavailable-after-issuance"
        else:
            snapshot = error.snapshot
            failure_key = "identityFailure"
            refused = "identity-unavailable-after-issuance"
        ending = (
            self.corroborate_terminal_candidate(pid, discovered, snapshot)
            if snapshot
            else None
        )
        try:
            record(
                self.root / ("acquisition-" + uuid4().hex + ".private.json"),
                {
                    **prospective,
                    "outcome": (
                        "terminal-after-issuance" if ending is not None else refused
                    ),
                    "samplingComplete": False,
                    failure_key: dict(error.snapshot),
                    **({"terminalEvidence": ending} if ending is not None else {}),
                },
            )
        except Exception as persistence_error:  # noqa: BLE001, RUF100 - preserve the terminal observation and retention failures
            message = "Issued terminal observation and persistence failed"
            raise ExceptionGroup(message, [error, persistence_error]) from None
        return ending is not None

    def _prospect(self, pid: int, raw: str) -> dict[str, object]:
        """Take the original kernel snapshot before inspecting the joint witness."""
        return {
            "schemaVersion": 2,
            "kind": "original-provider-joint-acquisition",
            "executor": dict(self.parent),
            "prospectivePid": pid,
            "kernelStat": raw,
            "capturedMonotonicMs": time.monotonic_ns() // 1000000,
            "applyPhaseQualified": False,
            "signalsSent": False,
        }

    def _retain_prospect(self, prospective: dict[str, object]) -> None:
        """Persist the original attempted kernel observation."""
        record(
            self.root / ("prospective-" + uuid4().hex + ".private.json"),
            {**prospective, "outcome": "pending", "samplingComplete": False},
        )

    def _inspect_joint(
        self, pid: int, start: str, clock: Callable[[], int]
    ) -> tuple[ProviderStderrPipe, dict[str, object]]:
        """Read the live process and FIFO inside acquire_stderr's parent checks."""
        with check_terminal_executable_loss(pid):
            candidate, evidence = self._inspect_candidate(
                pid, self._require_parent_image
            )
        if candidate.start != start:
            _reject("Prospective original provider identity changed")

        def stamp() -> None:
            evidence["capturedMonotonicMs"] = clock()

        return self.inspect_prospective_stderr(candidate, stamp), evidence

    def _prospective_stderr_candidates(
        self, eligible_pids: frozenset[int] | None
    ) -> Iterator[tuple[Path, int, str, list[str]]]:
        """Identify eligible children before any descriptor read."""
        for folder in (
            Path("/proc").iterdir()
            if eligible_pids is None
            else (Path("/proc") / str(pid) for pid in sorted(eligible_pids))
        ):
            if not folder.name.isdecimal():
                continue
            try:
                raw = (folder / "stat").read_text()
                fields = raw[raw.rfind(")") + 2 :].split()
                if (
                    int(fields[1]) != self.parent["pid"]
                    or int(fields[2]) != self.parent["group"]
                    or (folder / "exe").resolve(strict=True) != self.provider
                ):
                    continue
            except (FileNotFoundError, ProcessLookupError):
                continue
            pid = int(folder.name)
            yield folder, pid, raw, fields

    def _retain_acquisition_terminal(
        self,
        pid: int,
        fields: list[str],
        prospective: dict[str, object],
        error: ActorIdentityUnavailableError | ProviderDescriptorAccessDeniedError,
        original: ProviderStderrPipe | None,
    ) -> str | None:
        """Accept exact terminal evidence without admitting a new descriptor witness."""
        if isinstance(error, ProviderDescriptorAccessDeniedError):
            if (
                original is None
                or original.provider.pid != pid
                or self.admitted.get(id(original)) is not original
            ):
                return None
        elif not any(
            isinstance(value, ProviderCandidate) and value.pid == pid
            for value in self.admitted.values()
        ):
            return (
                "prospect"
                if self._retain_terminal_prospect(pid, fields, prospective, error)
                else None
            )
        return (
            "issued"
            if self._retain_terminal_issued_provider(pid, fields, prospective, error)
            else None
        )

    def _retain_issued_executable_loss(
        self,
        original: ProviderStderrPipe,
        discovered: list[str],
        prospective: dict[str, object],
        error: OSError,
    ) -> bool:
        """Allow executable loss only with new, independently corroborated closure."""
        pid = original.provider.pid
        folder = Path("/proc") / str(pid)
        if self.admitted.get(id(original)) is not original or error.filename != str(
            folder / "exe"
        ):
            return False
        try:
            raw = (folder / "stat").read_text()
        except (FileNotFoundError, ProcessLookupError):
            return False
        snapshot = terminal_actor_snapshot(pid, raw, issued_transition=True)
        if snapshot is None or not isinstance(uid := snapshot.get("uid"), int):
            return False
        failure = ActorIdentityUnavailableError(pid, raw, uid)
        failure.snapshot = MappingProxyType(
            {
                **failure.snapshot,
                "executableLost": True,
                "exiting": snapshot.get("exiting", False),
            }
        )
        return self._retain_terminal_issued_provider(
            pid, discovered, prospective, failure
        )

    def acquire_stderr(
        self,
        eligible_pids: frozenset[int] | None = None,
        *,
        established: Mapping[int, ProviderStderrPipe] | None = None,
        clock: Callable[[], int] = lambda: time.monotonic_ns() // 1000000,
    ) -> ProviderAcquisition:
        """Preserve all joint acquisitions and departures without choosing a PID."""
        if self.retired:
            _reject("Original provider capture is retired")
        witnesses: list[ProviderStderrPipe] = []
        incomplete: list[int] = []
        terminal: list[int] = []
        ended: list[int] = []
        observed: dict[int, int] = {}
        try:
            self.check_inputs()
            self.require_parent()
            for folder, pid, raw, fields in self._prospective_stderr_candidates(
                eligible_pids
            ):
                prospective = self._prospect(pid, raw)
                original = established.get(pid) if established is not None else None
                if original is None:
                    self._retain_prospect(prospective)
                try:
                    witness, evidence = self._inspect_joint(pid, fields[19], clock)
                except (FileNotFoundError, ProcessLookupError) as error:
                    if original is not None:
                        self._retain_prospect(prospective)
                        if self._retain_issued_executable_loss(
                            original, fields, prospective, error
                        ):
                            ended.append(pid)
                            continue
                    # An unrelated missing input must never excuse a live actor.
                    try:
                        folder.lstat()
                    except FileNotFoundError:
                        pass
                    else:
                        raise
                    self.check_inputs()
                    self.require_parent()
                    record(
                        self.root / ("acquisition-" + uuid4().hex + ".private.json"),
                        {
                            **prospective,
                            "outcome": "departed-before-issuance",
                            "samplingComplete": False,
                        },
                    )
                    incomplete.append(pid)
                    continue
                except (
                    ActorIdentityUnavailableError,
                    ProviderDescriptorAccessDeniedError,
                ) as error:
                    if original is not None:
                        self._retain_prospect(prospective)
                    terminal_kind = self._retain_acquisition_terminal(
                        pid, fields, prospective, error, original
                    )
                    if terminal_kind is None:
                        raise
                    (ended if terminal_kind == "issued" else terminal).append(pid)
                    continue
                except Exception:
                    if original is not None:
                        self._retain_prospect(prospective)
                    raise
                self._accept_acquisition(prospective, witness, evidence, original)
                witnesses.append(witness)
                observed[pid] = cast("int", evidence["capturedMonotonicMs"])
            self.check_inputs()
            self.require_parent()
        except Exception as error:
            self.failure(error)
            raise
        self.witness_state.current_acquisition = tuple(witnesses)
        return ProviderAcquisition(
            self.witness_state.current_acquisition,
            tuple(incomplete),
            tuple(terminal),
            tuple(ended),
            MappingProxyType(observed),
        )

    def _accept_acquisition(
        self,
        prospective: dict[str, object],
        witness: ProviderStderrPipe,
        evidence: dict[str, object],
        original: ProviderStderrPipe | None,
    ) -> None:
        """Admit a fresh observation. Window endpoints retain unchanged repeats."""
        previous = None if original is None else original.comparison_fields()
        same = (
            previous == witness.comparison_fields()
            and self.admitted.get(id(original)) is original
        )
        try:
            # Only new or changed witnesses write before the final cohort check.
            # Repeated live witnesses use acquire_stderr's final parent check.
            if not same:
                self.check_inputs()
                self.require_parent()
        except Exception:
            if original is not None:
                self._retain_prospect(prospective)
            raise
        if original is not None and not same:
            self._retain_prospect(prospective)
            record(
                self.root / ("acquisition-" + uuid4().hex + ".private.json"),
                {
                    **prospective,
                    "outcome": "changed-after-issuance",
                    "samplingComplete": False,
                    "processEvidence": evidence,
                    "originalWitness": asdict(original),
                    "currentWitness": asdict(witness),
                },
            )
            _reject("Original current joint provider witness changed")
        if original is None:
            record(
                self.root / ("acquisition-" + uuid4().hex + ".private.json"),
                {
                    **prospective,
                    "outcome": "jointly-acquired",
                    "samplingComplete": True,
                    "processEvidence": evidence,
                    "witness": asdict(witness),
                },
            )
        self.admitted[id(witness.provider)] = witness.provider
        self.admitted[id(witness)] = witness

    def capture_stderr(self, candidate: ProviderCandidate) -> ProviderStderrPipe:
        """Persist and issue an exact original provider/parent FIFO capability."""
        if self.retired:
            _reject("Original provider capture is retired")
        try:
            witness = self.inspect_stderr(candidate)
            provider = asdict(candidate)
            provider["executableSha256"] = provider.pop("executable_sha256")
            record(
                self.root / ("stderr-pipe-" + uuid4().hex + ".private.json"),
                {
                    "schemaVersion": 1,
                    "kind": "original-provider-stderr-pipe",
                    "executor": dict(self.parent),
                    "provider": provider,
                    "providerFd": PROVIDER_STDERR_FD,
                    "parentFd": witness.parent_fd,
                    "pipeIdentity": {
                        "dev": str(witness.device),
                        "ino": str(witness.inode),
                    },
                    "providerFlags": witness.provider_flags,
                    "parentFlags": witness.parent_flags,
                    "capturedMonotonicMs": time.monotonic_ns() // 1000000,
                    "applyPhaseQualified": False,
                    "signalsSent": False,
                },
            )
        except Exception as error:
            self.failure(error)
            raise
        self.admitted[id(witness)] = witness
        return witness

    def require_current_stderr(
        self, original: ProviderStderrPipe, current: ProviderStderrPipe
    ) -> None:
        """Consume this acquisition's verified pipe without another live read."""
        if self.retired:
            _reject("Original provider capture is retired")
        try:
            # Both witnesses are immutable and the comparison only reads memory.
            # Recheck source inputs before returning the verified proposal.
            if (
                not isinstance(original, ProviderStderrPipe)
                or self.admitted.get(id(original)) is not original
                or not isinstance(current, ProviderStderrPipe)
                or self.admitted.get(id(current)) is not current
                or not any(
                    value is current for value in self.witness_state.current_acquisition
                )
            ):
                _reject("Current original joint provider witness required")
            if original.comparison_fields() != current.comparison_fields():
                _reject("Original current joint provider witness changed")
            self.check_inputs()
        except Exception as error:
            self.failure(error)
            raise

    def require_stderr(self, witness: ProviderStderrPipe) -> None:
        """Reinspect only this monitor's exact original pipe and process witness."""
        if self.retired:
            _reject("Original provider capture is retired")
        if (
            not isinstance(witness, ProviderStderrPipe)
            or self.admitted.get(id(witness)) is not witness
        ):
            _reject("An admitted original provider stderr witness is required")
        try:
            current = self.inspect_stderr(witness.provider)
            if asdict(current) != asdict(witness):
                _reject("Original provider stderr witness changed")
        except Exception as error:
            self.failure(error)
            raise
