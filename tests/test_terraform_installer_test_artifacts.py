"""Installer test entrypoints must not accumulate default pytest artifacts."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    "name",
    ["test_terraform_runtime_install.py", "test_terraform_user_install.py"],
)
def test_direct_installer_suite_releases_fixtures_and_cache(
    tmp_path: Path, name: str
) -> None:
    temporary = tmp_path / "temporary"
    temporary.mkdir()
    environment = dict(os.environ, TMPDIR=str(temporary), PYTHONDONTWRITEBYTECODE="1")
    environment.pop("PYTEST_ADDOPTS", None)
    result = subprocess.run(  # noqa: S603 -- exact interpreter and repository-owned suite
        [sys.executable, "-B", str(ROOT / "tests" / name)],
        cwd=tmp_path,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "passed" in result.stdout  # Include top-level pytest fixture cases.
    assert not list(temporary.iterdir())
    assert not (tmp_path / ".pytest_cache").exists()
