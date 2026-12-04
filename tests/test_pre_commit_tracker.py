"""Verify scoped version bumps and the generated tracker remain one commit."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

SOURCE = Path(__file__).resolve().parents[1]


class TestPreCommitTracker:
    root: Path
    env: dict[str, str]
    git_executable: str
    bash_executable: str

    @pytest.fixture(autouse=True)
    def setup_fixture(self):
        with tempfile.TemporaryDirectory(prefix="precommit-tracker-") as scratch:
            self.root = Path(scratch)
            self.prepare_fixture()
            yield

    def prepare_fixture(self):
        self.env = dict(os.environ)
        git_executable = shutil.which("git")
        bash_executable = shutil.which("bash")
        if not git_executable or not bash_executable:
            message = "Git and Bash are required for hook qualification"
            raise RuntimeError(message)
        self.git_executable = git_executable
        self.bash_executable = bash_executable
        self.env["PATH"] = (
            str(self.root / "bin") + os.pathsep + self.env.get("PATH", "")
        )
        for name in (
            "scripts",
            "bin",
            "docs",
            ".xcsh-plugin",
            "plugins/widget/.xcsh-plugin",
        ):
            (self.root / name).mkdir(parents=True, exist_ok=True)
        for name in ("pre-commit-local.sh", "auto-bump-version.sh", "bump-version.sh"):
            destination = self.root / "scripts" / name
            shutil.copyfile(SOURCE / "scripts" / name, destination)
            destination.chmod(0o700)
        self.write(
            ".xcsh-plugin/marketplace.json",
            {"plugins": [{"name": "widget", "version": "1.0.0"}]},
        )
        self.write(
            "plugins/widget/.xcsh-plugin/plugin.json",
            {"name": "widget", "version": "1.0.0"},
        )
        self.write(
            "plugins/widget/package.json", {"name": "widget", "version": "1.0.0"}
        )
        (self.root / "CHANGELOG.md").write_text("# Changes\n\n## [Unreleased]\n")
        (self.root / "plugins/widget/README.md").write_text("Initial content\n")
        (self.root / "docs/marketplace-presentation-todo.md").write_text(
            "version=1.0.0\n"
        )
        (self.root / "scripts/presentation-inventory.test.ts").write_text(
            "// Fixture generator boundary\n"
        )
        stub = (
            f"#!{sys.executable}\n"
            "import json,os,pathlib,sys\n"
            "assert os.environ['TRACKER_ACTION']=='update'\n"
            "assert sys.argv[1:]==['test','scripts/presentation-inventory.test.ts']\n"
            "root=pathlib.Path.cwd()\n"
            "(root/'generator-invoked').write_text('yes')\n"
            "if os.environ.get('XCSH_TEST_TRACKER_EXIT'):sys.exit(int(os.environ['XCSH_TEST_TRACKER_EXIT']))\n"
            "version=json.loads((root/'plugins/widget/.xcsh-plugin/plugin.json').read_text())['version']\n"
            "(root/'docs/marketplace-presentation-todo.md').write_text('version='+version+'\\n')\n"
        )
        (self.root / "bin/bun").write_text(stub)
        (self.root / "bin/bun").chmod(0o700)
        self.git("init", "-q")
        self.git("config", "user.name", "Fixture Developer")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("add", ".")
        self.git(
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            "fixture",
        )

    def write(self, relative, value):
        (self.root / relative).write_text(json.dumps(value) + "\n")

    def git(self, *args):
        return subprocess.run(  # noqa: S603 - fixed fixture arguments in a task-owned repository
            [self.git_executable, *args],
            cwd=self.root,
            env=self.env,
            capture_output=True,
            text=True,
            check=True,
        ).stdout

    def hook(self):
        return subprocess.run(  # noqa: S603 - copied reviewed hook in a task-owned fixture
            [self.bash_executable, str(self.root / "scripts/pre-commit-local.sh")],
            cwd=self.root,
            env=self.env,
            capture_output=True,
            text=True,
            check=False,
        )

    def stage_content(self):
        (self.root / "plugins/widget/README.md").write_text("Changed content\n")
        self.git("add", "plugins/widget/README.md")

    def test_automatic_bump_refreshes_and_stages_final_tracker(self):
        self.stage_content()
        result = self.hook()
        assert result.returncode == 0, result.stderr
        assert (
            self.git("show", ":docs/marketplace-presentation-todo.md")
            == "version=1.0.1\n"
        )
        assert self.git("diff", "--", "docs/marketplace-presentation-todo.md") == ""

    def test_manual_bump_refreshes_without_another_version_change(self):
        self.write(
            "plugins/widget/.xcsh-plugin/plugin.json",
            {"name": "widget", "version": "1.0.4"},
        )
        self.git("add", "plugins/widget/.xcsh-plugin/plugin.json")
        self.stage_content()
        result = self.hook()
        assert result.returncode == 0, result.stderr
        assert (
            self.git("show", ":docs/marketplace-presentation-todo.md")
            == "version=1.0.4\n"
        )

    def test_unstaged_tracker_edits_refuse_before_version_or_tracker_writes(self):
        self.stage_content()
        tracker = self.root / "docs/marketplace-presentation-todo.md"
        tracker.write_text("Unstaged user work\n")
        result = self.hook()
        assert result.returncode != 0
        assert tracker.read_text() == "Unstaged user work\n"
        assert (
            json.loads(
                (self.root / "plugins/widget/.xcsh-plugin/plugin.json").read_text()
            )["version"]
            == "1.0.0"
        )
        assert not (self.root / "generator-invoked").exists()

    def test_generator_failure_blocks_commit_and_keeps_original_tracker(self):
        self.stage_content()
        self.env["XCSH_TEST_TRACKER_EXIT"] = "9"
        result = self.hook()
        assert result.returncode != 0
        assert (self.root / "generator-invoked").exists()
        assert (
            self.git("show", ":docs/marketplace-presentation-todo.md")
            == "version=1.0.0\n"
        )

    def test_unrelated_changes_do_not_run_the_generator(self):
        (self.root / "docs/unrelated.md").write_text("Unrelated content\n")
        self.git("add", "docs/unrelated.md")
        result = self.hook()
        assert result.returncode == 0, result.stderr
        assert not (self.root / "generator-invoked").exists()
