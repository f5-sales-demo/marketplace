"""One-shot original provider process reader for the compiled GCP controller."""

# The installed runtime admits this standalone reader as one pinned source.
# pylint: disable=too-many-lines
from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import os
import re
import stat
import sys
import time
from dataclasses import asdict, dataclass, field
from importlib.machinery import SourceFileLoader
from operator import attrgetter
from pathlib import Path
from typing import TYPE_CHECKING, NoReturn, NotRequired, TypedDict, TypeGuard, cast

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable
    from types import CodeType, ModuleType

    from .gcp_provider_process import (
        OriginalProviderCandidates,
        ProviderCandidate,
        ProviderStderrPipe,
    )

FILE_FIELDS = ("dev", "ino", "uid", "nlink", "mode", "size", "mtimeNs", "ctimeNs")
PARENT_FIELDS = ("dev", "ino", "uid", "mode")
_file_signature = attrgetter(
    *(f"st_{field}" for field in FILE_FIELDS[:-2]), "st_mtime_ns", "st_ctime_ns"
)
LIMIT = 65536
ASCII_CONTROLS = re.compile(r"[\x00-\x1f\x7f]")
ARGUMENT_COUNT = 5
ORIGINAL_BUDGET_MS = 7200000
FINAL_RESERVE_MS = 300000
EXIT_STAT_FIELDS = 20
PINS = {
    "bootstrap": "aac3ade3f7d90fbf63e3ea0c46120a0cfbd159e1e503dde04721979507a1548b",
    "terraform": "1adb12a74e822f9e41db5716c1b07e361bd488aaf984d5bb6b315ec07b2b7525",
    "provider": "97cc25d78bb8fc4c4cccc0672af0cc776b1175e0f0a5cd6a67ba55f0380189f0",
}


def select_provider_pins(executables: dict[str, dict[str, str]]) -> dict[str, str]:
    """Admit only the current exact executable identities."""
    if all(
        executables.get(role, {}).get("sha256") == digest
        for role, digest in PINS.items()
    ):
        return PINS
    return reject("Current qualified provider executable profile required")


def reject(message: str) -> NoReturn:
    """Refuse malformed or changed original inputs without printing private values."""
    raise ValueError(message)


def identity(value: os.stat_result) -> dict[str, str]:
    """Use the same decimal fields as the original installed context."""
    return dict(zip(FILE_FIELDS, map(str, _file_signature(value)), strict=True))


def _bound_signature(
    values: dict[str, str], fields: tuple[str, ...]
) -> tuple[int, ...]:
    """Decode an immutable binding without accepting noncanonical decimals."""
    original = tuple(values[key] for key in fields)
    try:
        decoded = tuple(map(int, original))
    except (TypeError, ValueError):
        reject("Original admitted provider input identity malformed")
    if tuple(map(str, decoded)) != original:
        reject("Original admitted provider input identity malformed")
    return decoded


def canonical(path: str) -> Path:
    """Require a canonical absolute original path without controls."""
    value = Path(path)
    if (
        not value.is_absolute()
        or value.resolve(strict=True) != value
        or ASCII_CONTROLS.search(path)
    ):
        reject("Original canonical input path required")
    return value


def read_owned(
    path: Path,
    maximum: int,
    before: os.stat_result | None = None,
    *,
    private: bool = False,
) -> bytes:
    """Read immutable owned bytes through one original no-follow descriptor."""
    before = path.lstat() if before is None else before
    if (
        not stat.S_ISREG(before.st_mode)
        or before.st_uid != os.getuid()
        or before.st_nlink != 1
        or before.st_mode & (0o077 if private else 0o022)
        or not 0 < before.st_size <= maximum
    ):
        reject("Original owned single-link input required")
    signature = _file_signature(before)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        if _file_signature(os.fstat(stream.fileno())) != signature:
            reject("Original input changed during open")
        raw = stream.read(maximum + 1)
        if (
            _file_signature(os.fstat(stream.fileno())) != signature
            or _file_signature(path.lstat()) != signature
        ):
            reject("Original input changed during read")
    return raw


class ProviderInputBinding(TypedDict):
    """Retained source file and direct-parent identities."""

    path: str
    expectedIdentity: dict[str, str]
    expectedParentIdentity: dict[str, str]
    sha256: str


def bind_provider_input_verifier(
    request_path: Path,
    request_sha256: str,
    request_identity: dict[str, str],
    bindings: Iterable[ProviderInputBinding],
    *,
    verify_every_byte: bool,
) -> Callable[[], None]:
    """Share ancestor checks within each verification of the original inputs."""
    sources = tuple(
        (
            canonical(binding["path"]),
            _bound_signature(binding["expectedIdentity"], FILE_FIELDS),
            _bound_signature(binding["expectedParentIdentity"], PARENT_FIELDS),
            binding["sha256"],
        )
        for binding in bindings
    )
    ancestors = set(request_path.parents)
    for path, *_ in sources:
        ancestors.update(path.parents)
    verified_bytes: set[Path] = set()

    def directory_snapshot() -> dict[Path, tuple[int, int, int, int]]:
        result = {}
        for path in ancestors:
            value = path.lstat()
            if not stat.S_ISDIR(value.st_mode):
                reject("Original canonical provider input directory required")
            result[path] = (value.st_dev, value.st_ino, value.st_uid, value.st_mode)
        return result

    original_request_parent = directory_snapshot()[request_path.parent]

    def verify() -> None:
        before = directory_snapshot()
        original_request = request_path.lstat()
        same_request = identity(original_request) == request_identity
        if not same_request or before[request_path.parent] != original_request_parent:
            reject("Original provider request changed")
        for path, expected, expected_parent, digest in sources:
            current = _file_signature(path.lstat())
            if current != expected:
                reject("Original admitted provider input identity changed")
            parent = before[path.parent]
            if (
                parent != expected_parent
                or parent[2] != os.getuid()
                or parent[3] & 0o022
            ):
                reject("Original admitted provider input parent changed")
            if verify_every_byte or path not in verified_bytes:
                if (
                    hashlib.sha256(read_owned(path, 256 * 1024 * 1024)).hexdigest()
                    != digest
                ):
                    reject("Original admitted provider input bytes changed")
                verified_bytes.add(path)
            if _file_signature(path.lstat()) != current:
                reject("Original admitted provider input changed during verification")
        # Match the request bytes and pathname to the snapshot before dependency checks.
        request = read_owned(request_path, LIMIT, original_request, private=True)
        if (
            hashlib.sha256(request).hexdigest() != request_sha256
            or directory_snapshot() != before
        ):
            reject("Original provider request or ancestor changed during verification")

    return verify


def ensure_reader_session() -> None:
    """Keep an executor-created original session; create one only if needed."""
    if os.getsid(0) != os.getpid():
        if os.getpgrp() == os.getpid():
            reject("Original provider reader session ownership is ambiguous")
        os.setsid()
    if os.getpgrp() != os.getpid():
        reject("Original provider reader process group required")


def exact_integer(value: object) -> TypeGuard[int]:
    """JSON clock integers exclude booleans and floating-point values."""
    value_type = type(value)
    return isinstance(value, int) and value_type is int


def require_capture_budget(request: dict[str, object], now: int) -> int:
    """Keep the original operation budget and its separately supplied final reserve."""
    start, deadline = request.get("originalStartMs"), request.get("deadlineMs")
    if (
        not exact_integer(start)
        or not exact_integer(deadline)
        or deadline - start != ORIGINAL_BUDGET_MS
        or now < start
    ):
        reject("Original provider observation budget required")
    final = request.get("finalCapture")
    if final is not None:
        if not isinstance(final, dict):
            reject("Original final capture budget required")
        final_start, final_deadline = (
            final.get("finalStartedMs"),
            final.get("finalDeadlineMs"),
        )
        if (
            not exact_integer(final_start)
            or not exact_integer(final_deadline)
            or final_deadline - final_start != FINAL_RESERVE_MS
            or not start <= final_start <= now
        ):
            reject("Original final capture budget required")
        deadline = final_deadline
    if now >= deadline:
        reject("Original provider capture budget exhausted")
    return deadline


def inspect_executor(executor: dict[str, object]) -> tuple[bool, bool]:
    """Inspect original identity and group absence without selecting replacement PIDs."""
    transport = importlib.import_module(
        (__package__ or "xcsh_provider_capture") + ".guest_pty"
    )
    try:
        current = transport.process_identity(executor["pid"])
    except (FileNotFoundError, ProcessLookupError, ValueError):
        return False, transport.group_absent(executor)
    if current != executor:
        reject("Original executor identity changed")
    # The kernel and SDK just verified a live member of the original group.
    # Scan for surviving members only when checking possible closure.
    return True, False


def original_exit_transition(executor: dict[str, object]) -> bool:
    """Corroborate a gone or naturally dying original actor, never a stop."""
    transport = importlib.import_module(
        (__package__ or "xcsh_provider_capture") + ".guest_pty"
    )
    folder = Path("/proc") / str(executor["pid"])
    try:
        owned = folder.stat()
        raw = (folder / "stat").read_text()
    except FileNotFoundError:
        return True
    fields = raw[raw.rfind(")") + 2 :].split()
    if len(fields) < EXIT_STAT_FIELDS or fields[0] not in ("Z", "X"):
        return False
    if (
        int(fields[2]) != executor["group"]
        or fields[19] != executor["start"]
        or Path("/proc/sys/kernel/random/boot_id").read_text().strip()
        != executor["boot"]
        or owned.st_uid != os.getuid()
    ):
        reject("Original exiting executor identity differs")
    try:
        sdk = transport.psutil.Process(executor["pid"])
        ticks = os.sysconf("SC_CLK_TCK")
        birth = (
            int(
                next(
                    line.split()[1]
                    for line in Path("/proc/stat").read_text().splitlines()
                    if line.startswith("btime ")
                )
            )
            + int(fields[19]) / ticks
        )
        if (
            sdk.uids().real != os.getuid()
            or os.getpgid(sdk.pid) != executor["group"]
            or sdk.status()
            not in (transport.psutil.STATUS_ZOMBIE, transport.psutil.STATUS_DEAD)
            or not math.isfinite(sdk.create_time())
            or abs(sdk.create_time() - birth) > 1 / ticks
        ):
            reject("Independent original executor exit identity differs")
    except (FileNotFoundError, ProcessLookupError, transport.psutil.NoSuchProcess):
        try:
            folder.lstat()
        except FileNotFoundError:
            return True
        raise
    return True


def collect_cohort(
    executor: dict[str, object],
    discover: Callable[[], tuple[ProviderCandidate, ...]],
    *,
    assert_inputs: Callable[[], None] | None = None,
    closure_deadline_ms: int | None = None,
    verify_around_discovery: bool = True,
) -> tuple[bool, bool, tuple[ProviderCandidate, ...]]:
    """Accept an exit race only after independent original group absence."""
    if assert_inputs is not None and verify_around_discovery:
        assert_inputs()
    available, closed = inspect_executor(executor)
    if not available and not closed and not original_exit_transition(executor):
        reject("Original executor unavailable while its group remains live")
    candidates: tuple[ProviderCandidate, ...] = ()
    if available:
        try:
            candidates = discover()
        except (FileNotFoundError, ProcessLookupError, ValueError) as error:
            if (
                isinstance(error, ValueError)
                and str(error) != "Original actor is unavailable or stopped"
            ):
                raise
            if assert_inputs is not None:
                assert_inputs()
            missing_image = isinstance(error, FileNotFoundError) and (
                error.filename == f"/proc/{executor['pid']}/exe"
            )
            if not missing_image and not original_exit_transition(executor):
                raise
            available, closed = inspect_executor(executor)
            closure_end = time.monotonic_ns() // 1000000 + 1000
            if closure_deadline_ms is not None:
                closure_end = min(closure_end, closure_deadline_ms)
            while (
                not closed
                and (missing_image or not available)
                and time.monotonic_ns() // 1000000 < closure_end
            ):
                time.sleep(0.01)
                if assert_inputs is not None:
                    assert_inputs()
                available, closed = inspect_executor(executor)
            if available or not closed:
                raise
    if assert_inputs is not None and (verify_around_discovery or not available):
        assert_inputs()
    return available, closed, candidates


class ProviderWindowPipe(TypedDict):
    """Exact kernel FIFO fields for one original provider."""

    providerFd: int
    parentFd: int
    device: str
    inode: str
    providerFlags: int
    parentFlags: int


class ProviderWindowObservation(TypedDict):
    """One source-issued original candidate and its sampling history."""

    candidate: dict[str, int | str]
    stderr: ProviderWindowPipe
    firstObservedMs: int
    lastObservedMs: int
    presentAtLastSample: bool


class ProviderWindowResult(TypedDict):
    """Completed bounded sampling evidence without apply authority."""

    windowStartedMs: int
    windowDeadlineMs: int
    finishedMs: int
    samplingWindowComplete: bool
    observations: list[ProviderWindowObservation]
    executorAvailable: bool
    executorGroupClosed: bool
    verificationPolicy: NotRequired[str]
    boundaryAttempts: NotRequired[int]


VERIFIED_WINDOW_SCHEMA_VERSION = 4
COMMAND_MS = 60000
WINDOW_MS = 45000
WINDOW_PROVIDER_LIMIT = 64


def provider_request_profile(request: dict[str, object]) -> str:
    """Admit the current diagnostic cohort or fixed verified FIFO window."""
    version = request.get("schemaVersion")
    if not exact_integer(version):
        reject("Original provider request version required")
    if version == 1 and "kind" not in request and "windowMs" not in request:
        return "cohort"
    if (
        version == VERIFIED_WINDOW_SCHEMA_VERSION
        and request.get("kind") == "original-provider-stderr-verified-window"
        and exact_integer(request.get("windowMs"))
        and request["windowMs"] == WINDOW_MS
    ):
        return "stderr-verified-window"
    reject("Original provider observation profile required")


def collect_window_cohort(
    monitor: OriginalProviderCandidates,
    *,
    verify: Callable[[], None],
    deadline: int,
    clock: Callable[[], int],
    eligible_pids: frozenset[int] | None = None,
    established: dict[int, ProviderStderrPipe] | None = None,
) -> tuple[
    bool,
    bool,
    tuple[ProviderCandidate, ...],
    dict[int, tuple[ProviderStderrPipe, int]],
]:
    """Collect one original cohort through joint process and FIFO acquisition."""
    acquired: dict[int, tuple[ProviderStderrPipe, int]] = {}

    def discover_joint() -> tuple[ProviderCandidate, ...]:
        acquisition = monitor.acquire_stderr(
            eligible_pids, established=established or None, clock=clock
        )
        if acquisition.incomplete_pids:
            reject("Prospective original provider acquisition incomplete")
        for witness in acquisition.witnesses:
            pid = witness.provider.pid
            acquired[pid] = witness, acquisition.observed_monotonic_ms[pid]
        return tuple(value.provider for value in acquisition.witnesses)

    available, closed, candidates = collect_cohort(
        dict(monitor.parent),
        discover_joint,
        assert_inputs=verify,
        closure_deadline_ms=deadline,
        # Joint acquisition checks the inputs on both sides of the live read.
        # The admitted window checks them again before committing the sample.
        verify_around_discovery=eligible_pids is None,
    )
    return available, closed, candidates, acquired


@dataclass
class WindowSample:
    """A proposed sample that has not passed its final input verification."""

    witnesses: dict[int, ProviderStderrPipe]
    observations: dict[int, ProviderWindowObservation]


@dataclass
class WindowSamplingState:
    """Commit only observations verified before the fixed window boundary."""

    witnesses: dict[int, ProviderStderrPipe] = field(default_factory=dict)
    observations: dict[int, ProviderWindowObservation] = field(default_factory=dict)
    boundary_attempts: int = 0

    def propose(
        self,
        monitor: OriginalProviderCandidates,
        candidates: tuple[ProviderCandidate, ...],
        acquired: dict[int, tuple[ProviderStderrPipe, int]],
    ) -> WindowSample:
        """Retain original witness checks without admitting an unfinished sample."""
        witnesses = dict(self.witnesses)
        observations = {
            pid: cast("ProviderWindowObservation", dict(value))
            for pid, value in self.observations.items()
        }
        for value in observations.values():
            value["presentAtLastSample"] = False
        for candidate in candidates:
            witness, captured = acquired[candidate.pid]
            if candidate.pid not in witnesses:
                if len(witnesses) >= WINDOW_PROVIDER_LIMIT:
                    reject("Original provider window candidate limit exceeded")
                monitor.require_current_stderr(witness, witness)
                witnesses[candidate.pid] = witness
                observations[candidate.pid] = {
                    "candidate": asdict(candidate),
                    "stderr": {
                        "providerFd": 2,
                        "parentFd": witness.parent_fd,
                        "device": str(witness.device),
                        "inode": str(witness.inode),
                        "providerFlags": witness.provider_flags,
                        "parentFlags": witness.parent_flags,
                    },
                    "firstObservedMs": captured,
                    "lastObservedMs": captured,
                    "presentAtLastSample": True,
                }
            else:
                monitor.require_current_stderr(witnesses[candidate.pid], witness)
            observations[candidate.pid]["lastObservedMs"] = captured
            observations[candidate.pid]["presentAtLastSample"] = True
        return WindowSample(witnesses, observations)

    def commit(self, proposed: WindowSample) -> None:
        """Publish completed verification without moving the live observation."""
        self.witnesses = proposed.witnesses
        self.observations = proposed.observations

    def boundary(
        self,
        verified: int,
        proposed: WindowSample | None,
        emit: Callable[[dict[str, object]], None],
    ) -> None:
        """Preserve late attempts separately without admitting their observations."""
        self.boundary_attempts += 1
        emit(
            {
                "kind": "boundary-attempt",
                "verifiedAtMs": verified,
                "samplingWindowComplete": False,
                "observations": list(proposed.observations.values())
                if proposed
                else [],
            }
        )

    def closed(self) -> None:
        """Original independently closed group has no currently present providers."""
        for value in self.observations.values():
            value["presentAtLastSample"] = False


class ExecutorClosedBeforeReadinessError(Exception):
    """The exact executor group was verified absent before readiness."""


def require_window_start(
    monitor: OriginalProviderCandidates, clock: Callable[[], int], ended: int
) -> None:
    """Check the original group and deadline immediately before publishing readiness."""
    if inspect_executor(dict(monitor.parent)) == (False, True):
        raise ExecutorClosedBeforeReadinessError
    if clock() >= ended:
        reject("Original provider window budget exhausted")


def capture_stderr_window(
    monitor: OriginalProviderCandidates,
    *,
    deadline: int,
    verify: Callable[[], None],
    emit: Callable[[dict[str, object]], None],
    read_eligible_pids: Callable[[], frozenset[int]] | None = None,
    clock: Callable[[], int] = lambda: time.monotonic_ns() // 1000000,
    pause: Callable[[], None] | None = None,
) -> ProviderWindowResult:
    """Retain a fixed45s sampling window with an independently fixed command end."""
    started = clock()
    ended = min(deadline, started + WINDOW_MS)
    if started >= ended:
        reject("Original provider window budget exhausted")
    command_end = min(deadline, started + COMMAND_MS)
    state = WindowSamplingState()
    available, closed = False, False
    try:
        verify()
        require_window_start(monitor, clock, ended)
        emit({"kind": "ready", "windowStartedMs": started, "windowDeadlineMs": ended})
        while clock() < ended:
            eligible_pids = read_eligible_pids() if read_eligible_pids else None
            available, closed, candidates, acquired = collect_window_cohort(
                monitor,
                verify=verify,
                deadline=ended,
                clock=clock,
                eligible_pids=eligible_pids,
                established=state.witnesses if read_eligible_pids else None,
            )
            captured = clock()
            if captured >= ended:
                state.boundary(captured, None, emit)
                break
            if closed:
                break
            proposed = state.propose(monitor, candidates, acquired)
            verify()
            if read_eligible_pids:
                read_eligible_pids()
            verified = clock()
            if verified >= ended:
                state.boundary(verified, proposed, emit)
                break
            state.commit(proposed)
            emit(
                {
                    "kind": "sample",
                    "capturedMonotonicMs": verified,
                }
            )
            if pause is not None:
                pause()
            elif not candidates:
                time.sleep(0.01)
            elif read_eligible_pids is None:
                time.sleep(0.002)
        verify()
        available, closed = inspect_executor(dict(monitor.parent))
        if not available and not closed:
            reject("Original executor unavailable while its group remains live")
        if clock() >= command_end:
            reject("Original provider command finalisation budget exhausted")
        if not state.observations and not (
            closed and read_eligible_pids is not None and not state.boundary_attempts
        ):
            reject("Original verified provider observation required")
        if closed:
            state.closed()
        result: ProviderWindowResult = {
            "windowStartedMs": started,
            "windowDeadlineMs": ended,
            "finishedMs": clock(),
            "samplingWindowComplete": True,
            "observations": list(state.observations.values()),
            "executorAvailable": available,
            "executorGroupClosed": closed,
        }
        result["verificationPolicy"] = "completed-before-window-end"
        result["boundaryAttempts"] = state.boundary_attempts
    except ExecutorClosedBeforeReadinessError:
        raise
    except Exception:
        emit(
            {
                "kind": "failed",
                "observations": list(state.observations.values()),
                "samplingWindowComplete": False,
            }
        )
        raise
    return result


def require_private_root(root: Path) -> None:
    """Keep the original request's owned private evidence directory."""
    parent = root.lstat()
    if (
        not stat.S_ISDIR(parent.st_mode)
        or parent.st_uid != os.getuid()
        or parent.st_mode & 0o077
    ):
        reject("Original private provider reader directory required")


def apply_provider_sources(
    directory: Path, executor: object, plan_sha256: object, provider_path: str
) -> Callable[[], frozenset[int]]:
    """Read immutable PID hints issued by the sole original Terraform output reader."""
    if not isinstance(plan_sha256, str) or not re.fullmatch(
        r"[a-f0-9]{64}", plan_sha256
    ):
        reject("Original provider apply plan digest required")
    require_private_root(directory)

    def directory_identity() -> dict[str, str]:
        current = identity(directory.lstat())
        return {key: current[key] for key in PARENT_FIELDS}

    original = directory_identity()
    path_digest = hashlib.sha256(provider_path.encode()).hexdigest()
    known: dict[Path, dict[str, str]] = {}
    hashes = {
        "applyGraphRecordSha256",
        "applyWalkRecordSha256",
        "startingRecordSha256",
        "startedRecordSha256",
    }
    scope = {
        "executor": executor,
        "providerPathSha256": path_digest,
        "planSha256": plan_sha256,
    }
    fields = hashes | scope.keys() | {"schemaVersion", "providerPid"}

    def read_pids() -> frozenset[int]:
        if directory_identity() != original:
            reject("Original provider apply source directory changed")
        current = set(directory.iterdir())
        if len(current) > WINDOW_PROVIDER_LIMIT or not known.keys() <= current:
            reject("Original provider apply sources changed")
        result: set[int] = set()
        for path in current:
            match = re.fullmatch(r"([1-9][0-9]{0,9})[.]private[.]json", path.name)
            if not match:
                reject("Original provider apply source filename differs")
            pid = int(match[1])
            before = identity(path.lstat())
            if path in known:
                if known[path] != before:
                    reject("Original provider apply source changed")
            else:
                value = json.loads(read_owned(path, LIMIT, private=True))
                if (
                    not isinstance(value, dict)
                    or value.keys() != fields
                    or not exact_integer(value["schemaVersion"])
                    or value["schemaVersion"] != 1
                ):
                    reject("Original provider apply source format differs")
                if (
                    not exact_integer(value["providerPid"])
                    or value["providerPid"] != pid
                    or any(value[key] != expected for key, expected in scope.items())
                    or any(
                        not isinstance(value[key], str)
                        or not re.fullmatch(r"[a-f0-9]{64}", value[key])
                        for key in hashes
                    )
                    or identity(path.lstat()) != before
                ):
                    reject("Original provider apply source attribution differs")
                known[path] = before
            result.add(pid)
        if directory_identity() != original:
            reject("Original provider apply source directory changed")
        return frozenset(result)

    return read_pids


class AdmittedReaderSourceLoader(SourceFileLoader):
    """Load only captured source bytes through Python's standard source loader."""

    def __init__(self, name: str, path: str, source: bytes) -> None:
        """Bind one module name, canonical source path and admitted byte buffer."""
        super().__init__(name, path)
        self._admitted_source = source

    def get_code(self, fullname: str) -> CodeType:
        """Compile the admitted source without consulting a bytecode cache."""
        if fullname != self.name:
            reject("Original provider source module name changed")
        return self.source_to_code(self._admitted_source, self.path)


def load_reader_modules(scripts: Path) -> tuple[ModuleType, ModuleType]:
    """Compile the admitted sources directly; never execute cached bytecode."""
    for name, filename in [
        ("xcsh_provider_capture", "__init__.py"),
        ("xcsh_provider_capture.guest_pty", "guest_pty.py"),
        ("xcsh_provider_capture.gcp_provider_process", "gcp_provider_process.py"),
    ]:
        path = canonical(str(scripts / filename))
        raw = read_owned(path, LIMIT)
        loader = AdmittedReaderSourceLoader(name, str(path), raw)
        spec = importlib.util.spec_from_file_location(
            name,
            path,
            loader=loader,
            submodule_search_locations=[str(scripts)]
            if filename == "__init__.py"
            else None,
        )
        if spec is None:
            reject("Original provider source module unavailable")
        loaded = importlib.util.module_from_spec(spec)
        sys.modules[name] = loaded
        loader.exec_module(loaded)
    return (
        sys.modules["xcsh_provider_capture.gcp_provider_process"],
        sys.modules["xcsh_provider_capture.guest_pty"],
    )


def record_stderr_window(
    monitor_module: ModuleType,
    transport: ModuleType,
    request: dict[str, object],
    root: Path,
    reader: dict[str, object],
    deadline: int,
    verify: Callable[[], None],
) -> None:
    """Dispatch the fixed window through the original verified modules."""
    executables = cast("dict[str,dict[str,str]]", request["executables"])
    selected_pins = select_provider_pins(executables)
    executor = cast("dict[str, object]", request["executor"])
    read_eligible_pids = apply_provider_sources(
        root.parent / "apply-providers",
        executor,
        request.get("applyPlanSha256"),
        executables["provider"]["path"],
    )

    def record_startup_closure() -> None:
        """Publish the verified original group closure without window evidence."""
        verify()
        observed = time.monotonic_ns() // 1000000
        if observed >= deadline:
            reject("Original provider capture budget exhausted")
        transport.record(
            root / "provider-closed-before-ready.private.json",
            {
                "schemaVersion": request["schemaVersion"],
                "kind": "original-provider-executor-closed-before-readiness",
                "requestSha256": sys.argv[4],
                "executor": request["executor"],
                "reader": reader,
                "observedAtMs": observed,
            },
        )

    try:
        monitor = monitor_module.OriginalProviderCandidates(
            root / "provider-window-captures",
            executor,
            executables=monitor_module.ProviderExecutables(
                terraform=monitor_module.PinnedExecutable(
                    canonical(executables["terraform"]["path"]),
                    selected_pins["terraform"],
                ),
                provider=monitor_module.PinnedExecutable(
                    canonical(executables["provider"]["path"]),
                    selected_pins["provider"],
                ),
                bootstrap=monitor_module.PinnedExecutable(
                    canonical(executables["bootstrap"]["path"]),
                    selected_pins["bootstrap"],
                ),
            ),
            assert_inputs=verify,
        )
    except FileNotFoundError as error:
        # The admitted Terraform parent can exit between scheduling and monitor
        # initialization. Record only its verified closure before any readiness.
        executor_path = f"/proc/{executor['pid']}"
        if executor["group"] != executor["pid"] or error.filename not in (
            executor_path,
            f"{executor_path}/stat",
        ):
            raise
        verify()
        if inspect_executor(executor) != (False, True):
            raise
        record_startup_closure()
        return

    provenance = {
        "schemaVersion": request["schemaVersion"],
        "requestSha256": sys.argv[4],
        "executor": request["executor"],
        "reader": reader,
        "applyPhaseQualified": False,
        "signalsSent": False,
        "cloudSubmissions": 0,
    }

    def emit(value: dict[str, object]) -> None:
        """Persist readiness and incomplete observations in the original root."""
        if value["kind"] == "ready":
            transport.record(
                root / "provider-ready.private.json",
                {
                    **value,
                    **provenance,
                    "kind": "original-provider-stderr-ready",
                },
            )
        elif value["kind"] == "boundary-attempt":
            transport.record(root / "provider-window-boundary.private.json", value)
        elif value["kind"] == "failed":
            transport.record(
                root / "provider-window-failed.private.json", {**value, **provenance}
            )

    try:
        result = capture_stderr_window(
            monitor,
            deadline=deadline,
            verify=verify,
            emit=emit,
            read_eligible_pids=read_eligible_pids,
        )
    except ExecutorClosedBeforeReadinessError:
        record_startup_closure()
        return
    verify()
    transport.record(
        root / "provider-result.private.json",
        {
            **result,
            **provenance,
            "kind": request["kind"],
        },
    )


def main() -> None:
    """Inspect one original provider cohort and exit naturally without signals."""
    os.umask(0o077)
    ensure_reader_session()
    if (
        len(sys.argv) != ARGUMENT_COUNT
        or sys.argv[1] != "--request"
        or sys.argv[3] != "--sha256"
    ):
        reject("Fixed provider reader arguments required")
    request_path = canonical(sys.argv[2])
    request_stat = request_path.lstat()
    raw = read_owned(request_path, LIMIT, request_stat, private=True)
    if hashlib.sha256(raw).hexdigest() != sys.argv[4]:
        reject("Original provider request bytes changed")
    request = json.loads(raw)
    root = request_path.parent
    require_private_root(root)
    profile = provider_request_profile(request)
    if not isinstance(request.get("inputs"), dict):
        reject("Original provider reader admission required")
    deadline = require_capture_budget(request, time.monotonic_ns() // 1000000)

    verify = bind_provider_input_verifier(
        request_path,
        sys.argv[4],
        identity(request_stat),
        request["inputs"].values(),
        verify_every_byte=profile == "cohort",
    )
    verify()
    scripts = Path(__file__).resolve().parent
    for name in (
        "__init__.py",
        "guest_pty.py",
        "gcp_provider_process.py",
        "gcp_provider_reader.py",
    ):
        binding = request["inputs"].get("script:" + name)
        if binding is None or canonical(binding["path"]) != scripts / name:
            reject("All original provider reader sources required")
    selected_pins = select_provider_pins(request["executables"])
    for role in selected_pins:
        binding = request["executables"][role]
        if binding["sha256"] != selected_pins[role] or not any(
            binding == value for value in request["inputs"].values()
        ):
            reject("Original qualified provider executable required")
    if Path(sys.executable).resolve() != canonical(
        request["executables"]["bootstrap"]["path"]
    ):
        reject("Original provider reader interpreter changed")
    monitor_module, transport = load_reader_modules(scripts)
    reader = transport.process_identity(os.getpid())

    def discover() -> tuple[ProviderCandidate, ...]:
        """Admit a monitor only while inspecting this original cohort."""
        monitor = cast(
            "OriginalProviderCandidates",
            monitor_module.OriginalProviderCandidates(
                root / "provider-captures",
                request["executor"],
                executables=monitor_module.ProviderExecutables(
                    terraform=monitor_module.PinnedExecutable(
                        canonical(request["executables"]["terraform"]["path"]),
                        selected_pins["terraform"],
                    ),
                    provider=monitor_module.PinnedExecutable(
                        canonical(request["executables"]["provider"]["path"]),
                        selected_pins["provider"],
                    ),
                    bootstrap=monitor_module.PinnedExecutable(
                        canonical(request["executables"]["bootstrap"]["path"]),
                        selected_pins["bootstrap"],
                    ),
                ),
                assert_inputs=verify,
            ),
        )
        return monitor.discover()

    if profile == "stderr-verified-window":
        record_stderr_window(
            monitor_module, transport, request, root, reader, deadline, verify
        )
        return
    available, closed, candidates = collect_cohort(
        request["executor"], discover, assert_inputs=verify
    )
    verify()
    if time.monotonic_ns() // 1000000 >= deadline:
        reject("Original provider observation deadline exhausted")
    transport.record(
        root / "provider-result.private.json",
        {
            "schemaVersion": 1,
            "kind": "original-provider-cohort",
            "requestSha256": sys.argv[4],
            "executor": request["executor"],
            "reader": reader,
            "candidates": [asdict(value) for value in candidates],
            "executorAvailable": available,
            "executorGroupClosed": closed,
            "applyPhaseQualified": False,
            "signalsSent": False,
            "cloudSubmissions": 0,
        },
    )


if __name__ == "__main__":
    main()
