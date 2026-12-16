"""Safety cases for the bundled user-scope runtime installer."""

import hashlib
import importlib.util
import io
import json
import os
import tempfile
import venv
import zipfile
from pathlib import Path
from unittest.mock import patch

import pytest

SOURCE = (
    Path(__file__).resolve().parents[1] / "plugins/terraform/scripts/install_runtime.py"
)
SPEC = importlib.util.spec_from_file_location("terraform_runtime_install", SOURCE)
if SPEC is None or SPEC.loader is None:
    MODULE_ERROR = "Bundled runtime installer loader unavailable"
    raise RuntimeError(MODULE_ERROR)
RUNTIME_INSTALL = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RUNTIME_INSTALL)


def test_bad_archive_cannot_create_runtime(tmp_path: Path) -> None:
    """Checksum refusal precedes all installation writes."""
    target = tmp_path / "runtime"
    with pytest.raises(ValueError, match="checksum"):
        RUNTIME_INSTALL.install_runtime(b"foreign archive", target)
    assert not target.exists()


def test_wheel_directory_records_are_not_extracted_as_files() -> None:
    """Published ZIP directory records must not masquerade as SDK file inputs."""
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("psutil/", b"")
        archive.writestr("psutil/__init__.py", b"fixture only")
        archive.writestr("psutil/_psutil_linux.abi3.so", b"not an executable")
    raw = stream.getvalue()
    with patch.object(RUNTIME_INSTALL, "WHEEL_SHA256", hashlib.sha256(raw).hexdigest()):
        files = RUNTIME_INSTALL.wheel_files(raw)
    assert set(files) == {"psutil/__init__.py", "psutil/_psutil_linux.abi3.so"}


def test_partial_runtime_and_unrelated_files_are_preserved(tmp_path: Path) -> None:
    """An incomplete directory cannot become a verified runtime by a retry."""
    target = tmp_path / "runtime"
    target.mkdir(mode=0o700)
    sentinel = target / "unrelated.txt"
    sentinel.write_bytes(b"retain original")
    with pytest.raises(ValueError, match="incomplete"):
        RUNTIME_INSTALL.inspect_runtime(target)
    assert sentinel.read_bytes() == b"retain original"
    assert sorted(path.name for path in target.iterdir()) == ["unrelated.txt"]


def test_system_site_packages_cannot_be_enabled_in_the_owned_runtime(
    tmp_path: Path,
) -> None:
    """A changed interpreter configuration is refused before process execution."""
    raw = (
        b"home = /foreign/bin\ninclude-system-site-packages = true\n"
        b"version = 3.15.0\nexecutable = /foreign/bin/python3\ncommand = original\n"
    )
    config = tmp_path / "pyvenv.cfg"
    config.write_bytes(raw)
    with pytest.raises(ValueError, match="isolated Python configuration"):
        RUNTIME_INSTALL.python_configuration(tmp_path)
    assert config.read_bytes() == raw


def test_aliased_interpreter_home_cannot_replace_the_qualified_base(
    tmp_path: Path,
) -> None:
    """The original canonical executable and standard-library home must join."""
    binary = tmp_path / "python3"
    binary.write_bytes(b"not the qualified interpreter")
    raw = (
        f"home = {tmp_path}/alias\ninclude-system-site-packages = false\n"
        f"version = 3.15.0\nexecutable = {binary}\ncommand = original\n"
    )
    config = tmp_path / "pyvenv.cfg"
    config.write_text(raw)
    with pytest.raises(ValueError, match="canonical Python base"):
        RUNTIME_INSTALL.python_configuration(tmp_path)
    assert binary.read_bytes() == b"not the qualified interpreter"


def test_symlink_runtime_root_is_refused(tmp_path: Path) -> None:
    """Aliased paths cannot substitute a different installation owner."""
    original = tmp_path / "original"
    original.mkdir(mode=0o700)
    alias = tmp_path / "alias"
    alias.symlink_to(original, target_is_directory=True)
    with pytest.raises(ValueError, match="canonical"):
        RUNTIME_INSTALL.inspect_runtime(alias)
    assert not list(original.iterdir())


def test_hardlinked_archive_is_not_owned_runtime_evidence(tmp_path: Path) -> None:
    """A shared file identity is refused before installation provenance reads."""
    target = tmp_path / "runtime"
    target.mkdir(mode=0o700)
    original = tmp_path / "archive.whl"
    original.write_bytes(b"preserved foreign bytes")
    (target / "archive.whl").hardlink_to(original)
    with pytest.raises(ValueError, match="single-link"):
        RUNTIME_INSTALL.inspect_runtime(target)
    assert original.read_bytes() == b"preserved foreign bytes"
    assert original.stat().st_nlink == 2


@pytest.fixture
def owned_probe(tmp_path: Path):
    """Execute an owned real child; SDK identity is synthetic unit-test data."""
    root = tmp_path / "runtime"
    root.mkdir(mode=0o700)
    environment = root / "environment"
    venv.EnvBuilder(with_pip=False, symlinks=False).create(environment)
    program = (environment / "bin/python3").resolve()
    binding = {"pythonPath": str(program), "sdkRoot": str(environment / "sdk")}
    expected = {
        "python": str(program),
        "pythonVersion": [3, 15],
        "sdkVersion": "7.2.2",
        "sdkFile": str(environment / "sdk/psutil/__init__.py"),
        "uid": os.getuid(),
    }
    # CI's general SDK import shim is not part of this isolated probe fixture.
    # Restore the caller's environment after each fixture; exercise refusal explicitly below.
    isolated = {
        key: value
        for key, value in os.environ.items()
        if key not in RUNTIME_INSTALL.LOADER_KEYS
    }
    with (
        patch.dict(os.environ, isolated, clear=True),
        patch.object(
            RUNTIME_INSTALL,
            "PYTHON_SHA256",
            hashlib.sha256(program.read_bytes()).hexdigest(),
        ),
        patch.object(RUNTIME_INSTALL, "runtime_files", return_value=binding),
    ):
        yield root, binding, expected, json


@pytest.mark.parametrize("key", RUNTIME_INSTALL.LOADER_KEYS)
def test_probe_rejects_loader_substitution_before_execution(
    owned_probe, key: str
) -> None:
    """Isolated positive fixtures do not weaken the real loader rejection."""
    root, binding, _, _ = owned_probe
    with (
        patch.dict(os.environ, {key: "private-loader-fixture"}),
        patch.object(RUNTIME_INSTALL.os, "posix_spawn") as spawn,
        pytest.raises(ValueError, match="Runtime loader substitution refused"),
    ):
        RUNTIME_INSTALL.probe_runtime(binding)
    spawn.assert_not_called()
    assert not (root / "checks").exists()


def test_successful_probe_does_not_accumulate_captures(owned_probe) -> None:
    """Repeated validated probes release their task-owned output directories."""
    root, binding, expected, json = owned_probe
    with patch.object(
        RUNTIME_INSTALL, "PROBE", "print(" + repr(json.dumps(expected)) + ")"
    ):
        RUNTIME_INSTALL.probe_runtime(binding)
        RUNTIME_INSTALL.probe_runtime(binding)
    assert not list((root / "checks").glob("*"))


def test_semantically_failed_probe_retains_original_output_and_release_condition(
    owned_probe,
) -> None:
    """Exit zero cannot discard evidence of a wrong observed SDK identity."""
    root, binding, expected, json = owned_probe
    expected["sdkVersion"] = "wrong-sdk-fixture"
    with (
        patch.object(
            RUNTIME_INSTALL, "PROBE", "print(" + repr(json.dumps(expected)) + ")"
        ),
        pytest.raises(
            ValueError, match="observer interpreter, SDK or ownership differs"
        ),
    ):
        RUNTIME_INSTALL.probe_runtime(binding)
    captures = list((root / "checks").iterdir())
    assert len(captures) == 1
    assert b"wrong-sdk-fixture" in (captures[0] / "stdout.private").read_bytes()
    assert (
        json.loads((captures[0] / "result.private.json").read_text())["exitCode"] == 0
    )
    retention = json.loads((captures[0] / "retention.private.json").read_text())
    assert retention["owner"]
    assert retention["purpose"]
    assert retention["releaseCondition"]


def test_process_failed_probe_retains_original_capture(owned_probe) -> None:
    """A child failure remains attributable while successful probes are released."""
    root, binding, _, json = owned_probe
    with (
        patch.object(
            RUNTIME_INSTALL,
            "PROBE",
            "print('owned failure fixture');raise SystemExit(3)",
        ),
        pytest.raises(ValueError, match="probe failed; private capture retained"),
    ):
        RUNTIME_INSTALL.probe_runtime(binding)
    capture = next((root / "checks").iterdir())
    assert (capture / "stdout.private").read_bytes() == b"owned failure fixture\n"
    assert json.loads((capture / "result.private.json").read_text())["exitCode"] == 3
    assert json.loads((capture / "retention.private.json").read_text())[
        "releaseCondition"
    ]


def test_truncated_probe_retains_incomplete_evidence(owned_probe) -> None:
    """Bounded partial output is retained as incomplete instead of accepted."""
    root, binding, _, json = owned_probe
    with (
        patch.object(RUNTIME_INSTALL, "PROBE", "print('x'*70000)"),
        pytest.raises(
            ValueError, match="Bounded original observer probe output required"
        ),
    ):
        RUNTIME_INSTALL.probe_runtime(binding)
    capture = next((root / "checks").iterdir())
    assert (
        len((capture / "stdout.private").read_bytes())
        == RUNTIME_INSTALL.PROBE_MAXIMUM + 1
    )
    assert json.loads((capture / "result.private.json").read_text())["stdoutTruncated"]
    assert json.loads((capture / "retention.private.json").read_text())[
        "releaseCondition"
    ]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="terraform-installer-tests-") as directory:
        raise SystemExit(
            pytest.main(
                [
                    "-p",
                    "no:cacheprovider",
                    "--basetemp",
                    str(Path(directory) / "fixtures"),
                    __file__,
                ]
            )
        )
