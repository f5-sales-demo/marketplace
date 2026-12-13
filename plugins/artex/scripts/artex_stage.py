# ruff: noqa: EM101, EM102, INP001, T201, TRY003, UP017
"""Select and atomically stage an ARTEX directory or archive."""

from __future__ import annotations

import dataclasses
import datetime
import hashlib
import json
import os
import pathlib
import shutil
import stat
import sys
import tarfile
import tempfile
import zipfile
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Callable

ARCHIVE_SUFFIXES = (".tar.gz", ".tgz", ".tar", ".zip")
EXCLUDED = {".git", ".env", "data", "keys", "node_modules", ".admin-password.tmp"}
MAX_MEMBERS = 20_000
MAX_BYTES = 2 * 1024**3
SHA256_HEX_LENGTH = 64


class StageError(RuntimeError):
    """A source or staging failure safe to display in the setup terminal."""


@dataclasses.dataclass(frozen=True)
class StageResult:
    """Selected source and its archive digest, if any."""

    kind: str
    path: pathlib.Path
    sha256: str | None = None


def _complete(service: pathlib.Path) -> bool:
    return service.is_dir() and all(
        (service / name).is_file() and not (service / name).is_symlink()
        for name in ("go.mod", "docker-compose.yml")
    )


def _source_path(value: str, cwd: pathlib.Path) -> pathlib.Path:
    if any(char < " " or char == "\x7f" for char in value):
        raise StageError("source path contains control characters")
    path = pathlib.Path(value).expanduser()
    return path if path.is_absolute() else cwd / path


def _require_markers(directory: pathlib.Path, label: str) -> None:
    if not _complete(directory):
        raise StageError(
            f"{label} is not an ARTEX directory (go.mod and docker-compose.yml are required)"
        )


def _copy_directory(source: pathlib.Path, target: pathlib.Path) -> None:
    target.mkdir()

    def copy(from_dir: pathlib.Path, to_dir: pathlib.Path) -> None:
        with os.scandir(from_dir) as entries:
            for entry in entries:
                if entry.name in EXCLUDED:
                    continue
                source_entry = pathlib.Path(entry.path)
                destination = to_dir / entry.name
                if entry.is_symlink():
                    raise StageError(f"source contains a symbolic link: {source_entry}")
                if entry.is_dir(follow_symlinks=False):
                    destination.mkdir()
                    copy(source_entry, destination)
                elif entry.is_file(follow_symlinks=False):
                    shutil.copy2(source_entry, destination, follow_symlinks=False)
                else:
                    raise StageError(f"source contains a special file: {source_entry}")

    copy(source, target)


def _member_parts(name: str) -> tuple[str, ...]:
    if not name or name.startswith("/") or "\\" in name:
        raise StageError(f"unsafe archive member: {name}")
    parts = tuple(part for part in name.rstrip("/").split("/"))
    if not parts or any(part in ("", ".", "..") for part in parts):
        raise StageError(f"unsafe archive member: {name}")
    return parts


def _archive_members(
    archive: tarfile.TarFile | zipfile.ZipFile,
) -> tuple[str, list[tuple[object, tuple[str, ...], bool]]]:
    entries: list[tuple[object, tuple[str, ...], bool]] = []
    roots: set[str] = set()
    seen: set[tuple[str, ...]] = set()
    total = 0
    members = (
        archive.getmembers()
        if isinstance(archive, tarfile.TarFile)
        else archive.infolist()
    )
    if len(members) > MAX_MEMBERS:
        raise StageError(f"unsafe archive: more than {MAX_MEMBERS} members")
    for member in members:
        name = member.name if isinstance(member, tarfile.TarInfo) else member.filename
        parts = _member_parts(name)
        if parts in seen:
            raise StageError(f"unsafe archive: duplicate member {name}")
        seen.add(parts)
        roots.add(parts[0])
        if isinstance(member, tarfile.TarInfo):
            directory = member.isdir()
            if not directory and not member.isfile():
                raise StageError(f"unsafe archive member type: {name}")
            size = member.size
        else:
            directory = member.is_dir()
            mode = member.external_attr >> 16
            file_type = stat.S_IFMT(mode)
            if file_type not in (0, stat.S_IFDIR if directory else stat.S_IFREG):
                raise StageError(f"unsafe archive member type: {name}")
            size = member.file_size
        total += size
        if total > MAX_BYTES:
            raise StageError(f"unsafe archive: expanded size exceeds {MAX_BYTES} bytes")
        entries.append((member, parts, directory))
    if len(roots) != 1:
        raise StageError("unsafe archive: expected exactly one root directory")
    return next(iter(roots)), entries


def _extract_archive(archive_path: pathlib.Path, target: pathlib.Path) -> None:
    try:
        with (
            zipfile.ZipFile(archive_path)
            if archive_path.name.lower().endswith(".zip")
            else tarfile.open(archive_path, "r:*")
        ) as archive:
            root, members = _archive_members(archive)
            target.mkdir()
            for member, parts, directory in members:
                if len(parts) == 1:
                    if not directory:
                        raise StageError("unsafe archive: root is not a directory")
                    continue
                if any(part in EXCLUDED for part in parts[1:]):
                    continue
                destination = target.joinpath(*parts[1:])
                if directory:
                    destination.mkdir(parents=True, exist_ok=True)
                    continue
                destination.parent.mkdir(parents=True, exist_ok=True)
                source = (
                    archive.extractfile(member)
                    if isinstance(archive, tarfile.TarFile)
                    else archive.open(member)
                )
                if source is None:
                    raise StageError(f"unsafe archive: cannot read {destination.name}")
                with source, destination.open("xb") as output:
                    shutil.copyfileobj(source, output, 1024 * 1024)
                mode = (
                    member.mode
                    if isinstance(member, tarfile.TarInfo)
                    else member.external_attr >> 16
                )
                if mode:
                    destination.chmod(mode & 0o777)
            _require_markers(target, f"archive root {root}")
    except (OSError, tarfile.TarError, zipfile.BadZipFile, RuntimeError) as error:
        if isinstance(error, StageError):
            raise
        raise StageError(f"unsafe archive: {error}") from error


def _copy_archive(
    source: pathlib.Path, target: pathlib.Path, expected: str | None
) -> str:
    if expected and (
        len(expected) != SHA256_HEX_LENGTH
        or any(char not in "0123456789abcdefABCDEF" for char in expected)
    ):
        raise StageError("ARTEX_SOURCE_SHA256 must be 64 hexadecimal characters")
    copied = target.parent / (
        "source-archive.zip"
        if source.name.lower().endswith(".zip")
        else "source-archive.tar"
    )
    digest = hashlib.sha256()
    with source.open("rb") as incoming, copied.open("xb") as output:
        for chunk in iter(lambda: incoming.read(1024 * 1024), b""):
            digest.update(chunk)
            output.write(chunk)
    actual = digest.hexdigest()
    if expected and actual != expected.lower():
        raise StageError(
            f"archive digest mismatch: expected {expected.lower()}, found {actual}"
        )
    _extract_archive(copied, target)
    return actual


def _record(home: pathlib.Path, result: StageResult) -> None:
    state = home / "state"
    state.mkdir(mode=0o700, exist_ok=True)
    record = {
        "kind": result.kind,
        "path": str(result.path),
        "stagedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    if result.sha256:
        record["sha256"] = result.sha256
    temporary = state / "source.json.tmp"
    temporary.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    temporary.replace(state / "source.json")


def stage_source(
    home: pathlib.Path,
    source: str | None,
    *,
    cwd: pathlib.Path,
    expected_sha256: str | None = None,
    before_publish: Callable[[pathlib.Path], None] | None = None,
) -> StageResult:
    """Stage one source; any failure leaves the existing service untouched."""
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    home.chmod(0o700)
    service = home / "service"
    if _complete(service):
        return StageResult("existing", service)
    if service.exists() or service.is_symlink():
        raise StageError(
            f"incomplete service at {service}; preserve it and repair or move it before setup"
        )
    if not source:
        raise StageError("source path is empty")
    selected = _source_path(source, cwd)
    if not selected.exists():
        raise StageError(f"{selected} does not exist")
    if selected.is_dir():
        _require_markers(selected, str(selected))
        kind = "directory"
    elif selected.is_file() and selected.name.lower().endswith(ARCHIVE_SUFFIXES):
        kind = "archive"
    else:
        raise StageError(
            f"{selected} is neither an ARTEX directory nor a supported archive ({', '.join(ARCHIVE_SUFFIXES)})"
        )
    with tempfile.TemporaryDirectory(prefix="stage.", dir=home) as temporary:
        target = pathlib.Path(temporary) / "service"
        digest = None
        if kind == "directory":
            _copy_directory(selected, target)
            _require_markers(target, str(selected))
        else:
            digest = _copy_archive(selected, target, expected_sha256)
        if before_publish:
            before_publish(target)
        target.replace(service)
    result = StageResult(kind, selected, digest)
    _record(home, result)
    return result


def _read_source_path() -> str:
    """Read a path from either a normal line terminal or xcsh's raw setup terminal."""
    if not sys.stdin.isatty():
        return input("ARTEX source path: ")
    try:
        import termios  # noqa: PLC0415 - unavailable on some supported Python hosts

        canonical = bool(termios.tcgetattr(sys.stdin.fileno())[3] & termios.ICANON)
    except (ImportError, OSError):
        canonical = True
    if canonical:
        return input("ARTEX source path: ")

    print("ARTEX source path: ", end="", flush=True)
    entered = bytearray()
    while True:
        key = os.read(sys.stdin.fileno(), 1)
        if not key:
            raise EOFError
        if key in (b"\x03", b"\x1b"):
            raise KeyboardInterrupt
        if key in (b"\r", b"\n"):
            print(flush=True)
            return os.fsdecode(entered)
        if key in (b"\x7f", b"\x08"):
            if entered:
                entered.pop()
                sys.stdout.write("\b \b")
                sys.stdout.flush()
        elif key >= b" ":
            entered.extend(key)
            sys.stdout.buffer.write(key)
            sys.stdout.buffer.flush()


def main() -> int:
    """Prompt for one source or run a scripted stage."""
    home = pathlib.Path(sys.argv[1])
    source = os.environ.get("ARTEX_SOURCE")
    expected = os.environ.get("ARTEX_SOURCE_SHA256")
    scripted = bool(source)
    while True:
        if not scripted and not _complete(home / "service"):
            try:
                source = _read_source_path()
            except EOFError:
                print("artex-setup: source path was not provided", file=sys.stderr)
                return 1
        try:
            result = stage_source(
                home, source, cwd=pathlib.Path.cwd(), expected_sha256=expected
            )
        except (StageError, OSError) as error:
            print(f"artex-setup: {error}", file=sys.stderr)
            if scripted or (home / "service").exists():
                return 1
            continue
        if result.kind == "existing":
            print(
                f"artex-setup: service already staged at {result.path}; preserving its data and .env"
            )
        else:
            print(f"artex-setup: selected {result.kind} source {result.path}")
            print(f"artex-setup: staged ARTEX source at {home / 'service'}")
        return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nartex-setup: staging cancelled", file=sys.stderr)
        sys.exit(130)
