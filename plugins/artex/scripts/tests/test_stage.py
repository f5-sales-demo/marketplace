# ruff: noqa: D101, D102, INP001, PT009, PT027, S603
# unittest cleanup owns temporary directories and subprocesses across methods.
# pylint: disable=consider-using-with
"""Source selection and atomic staging acceptance tests."""

from __future__ import annotations

import hashlib
import io
import os
import pathlib
import pty
import select
import stat
import subprocess
import sys
import tarfile
import tempfile
import tty
import unittest
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from artex_stage import StageError, stage_source


class StageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="artex-stage-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = pathlib.Path(self.temporary.name)
        self.home = self.root / "owned service"

    def source_directory(self, name: str = "ARTEX source") -> pathlib.Path:
        source = self.root / name
        source.mkdir()
        (source / "go.mod").write_text("module artex\n")
        (source / "docker-compose.yml").write_text("services: {}\n")
        (source / "web").mkdir()
        (source / "web" / "app.txt").write_text("app\n")
        (source / "data").mkdir()
        (source / "data" / "original.txt").write_text("private data\n")
        (source / ".env").write_text("PRIVATE=value\n")
        return source

    def archive(self, name: str = "ARTEX archive.tar.gz") -> pathlib.Path:
        source = self.source_directory("archive source")
        target = self.root / name
        with tarfile.open(target, "w:gz") as tar:
            tar.add(source, arcname="ARTEX")
        return target

    def test_directory_path_with_spaces_preserves_original_state(self) -> None:
        source = self.source_directory()
        result = stage_source(self.home, str(source), cwd=self.root)
        self.assertEqual(result.kind, "directory")
        self.assertTrue((self.home / "service" / "web" / "app.txt").exists())
        self.assertFalse((self.home / "service" / "data").exists())
        self.assertFalse((self.home / "service" / ".env").exists())
        self.assertTrue((source / "data" / "original.txt").exists())
        self.assertEqual(list(self.home.glob("stage.*")), [])

    def test_archive_is_hashed_before_extraction(self) -> None:
        archive = self.archive()
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        result = stage_source(
            self.home, str(archive), cwd=self.root, expected_sha256=digest
        )
        self.assertEqual(result.kind, "archive")
        self.assertEqual(result.sha256, digest)
        self.assertTrue((self.home / "service" / "go.mod").exists())
        self.assertFalse((self.home / "service" / ".env").exists())
        self.assertTrue(archive.exists())

    def test_zip_archive_stages_and_rejects_links(self) -> None:
        archive = self.root / "ARTEX source.zip"
        with zipfile.ZipFile(archive, "w") as writer:
            writer.writestr("ARTEX/go.mod", "module artex\n")
            writer.writestr("ARTEX/docker-compose.yml", "services: {}\n")
        result = stage_source(self.home, str(archive), cwd=self.root)
        self.assertEqual(result.kind, "archive")
        self.assertTrue((self.home / "service" / "go.mod").exists())

        unsafe = self.root / "unsafe.zip"
        with zipfile.ZipFile(unsafe, "w") as writer:
            member = zipfile.ZipInfo("ARTEX/link")
            member.create_system = 3
            member.external_attr = (stat.S_IFLNK | 0o777) << 16
            writer.writestr(member, "go.mod")
        with self.assertRaisesRegex(StageError, "unsafe archive"):
            stage_source(self.root / "other-home", str(unsafe), cwd=self.root)

    def test_digest_mismatch_leaves_service_absent(self) -> None:
        archive = self.archive()
        with self.assertRaisesRegex(StageError, "digest mismatch"):
            stage_source(
                self.home, str(archive), cwd=self.root, expected_sha256="a" * 64
            )
        self.assertFalse((self.home / "service").exists())

    def test_missing_invalid_and_unsupported_paths_are_specific(self) -> None:
        with self.assertRaisesRegex(StageError, "does not exist"):
            stage_source(self.home, "missing", cwd=self.root)
        notes = self.root / "notes.txt"
        notes.write_text("notes\n")
        with self.assertRaisesRegex(StageError, "supported archive"):
            stage_source(self.home, str(notes), cwd=self.root)
        invalid = self.root / "invalid"
        invalid.mkdir()
        with self.assertRaisesRegex(StageError, "go.mod and docker-compose.yml"):
            stage_source(self.home, str(invalid), cwd=self.root)

    def test_unsafe_archive_member_and_link_are_rejected(self) -> None:
        for name, link in (("ARTEX/../../escape", False), ("ARTEX/link", True)):
            with self.subTest(name=name):
                archive = self.root / ("link.tar.gz" if link else "escape.tar.gz")
                with tarfile.open(archive, "w:gz") as tar:
                    root = tarfile.TarInfo("ARTEX")
                    root.type = tarfile.DIRTYPE
                    tar.addfile(root)
                    item = tarfile.TarInfo(name)
                    if link:
                        item.type = tarfile.SYMTYPE
                        item.linkname = "go.mod"
                        tar.addfile(item)
                    else:
                        item.size = 1
                        tar.addfile(item, io.BytesIO(b"x"))
                with self.assertRaisesRegex(StageError, "unsafe archive"):
                    stage_source(self.home, str(archive), cwd=self.root)
                self.assertFalse((self.home / "service").exists())

    def test_interruption_discards_temporary_stage(self) -> None:
        source = self.source_directory()

        def interrupt(_stage: pathlib.Path) -> None:
            raise KeyboardInterrupt

        with self.assertRaises(KeyboardInterrupt):
            stage_source(
                self.home, str(source), cwd=self.root, before_publish=interrupt
            )
        self.assertFalse((self.home / "service").exists())
        self.assertEqual(list(self.home.glob("stage.*")), [])

    def test_resume_keeps_service_data_env_and_credentials_without_source(self) -> None:
        source = self.source_directory()
        stage_source(self.home, str(source), cwd=self.root)
        service = self.home / "service"
        (service / "data").mkdir()
        (service / "data" / "run.json").write_text("saved\n")
        (service / ".env").write_text("POSTGRES_PASSWORD=saved\n")
        (self.home / "credentials.json").write_text("stored\n")
        result = stage_source(self.home, None, cwd=self.root)
        self.assertEqual(result.kind, "existing")
        self.assertEqual((service / "data" / "run.json").read_text(), "saved\n")
        self.assertEqual((service / ".env").read_text(), "POSTGRES_PASSWORD=saved\n")
        self.assertEqual((self.home / "credentials.json").read_text(), "stored\n")

    def test_incomplete_service_is_preserved(self) -> None:
        service = self.home / "service"
        service.mkdir(parents=True)
        (service / ".env").write_text("keep\n")
        with self.assertRaisesRegex(StageError, "incomplete service"):
            stage_source(self.home, str(self.source_directory()), cwd=self.root)
        self.assertEqual((service / ".env").read_text(), "keep\n")

    def test_terminal_retries_invalid_path_then_stages_relative_path(self) -> None:
        source = self.source_directory("source with spaces")
        script = pathlib.Path(__file__).resolve().parents[1] / "artex_stage.py"
        result = subprocess.run(
            [sys.executable, str(script), str(self.home)],
            input=f"missing\n{source.name}\n",
            cwd=self.root,
            capture_output=True,
            text=True,
            check=False,
            env={**os.environ, "ARTEX_SOURCE": ""},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("missing does not exist", result.stderr)
        self.assertEqual(result.stdout.count("ARTEX source path:"), 2)
        self.assertEqual(result.stdout.count("selected directory source"), 1)
        self.assertTrue((self.home / "service" / "go.mod").exists())

    def test_scripted_source_and_resume_do_not_prompt(self) -> None:
        archive = self.archive()
        script = pathlib.Path(__file__).resolve().parents[1] / "artex_stage.py"
        environment = {**os.environ, "ARTEX_SOURCE": str(archive)}
        first = subprocess.run(
            [sys.executable, str(script), str(self.home)],
            input="",
            cwd=self.root,
            capture_output=True,
            text=True,
            check=False,
            env=environment,
        )
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertNotIn("ARTEX source path:", first.stdout)
        resumed = subprocess.run(
            [sys.executable, str(script), str(self.home)],
            input="",
            cwd=self.root,
            capture_output=True,
            text=True,
            check=False,
            env={**os.environ, "ARTEX_SOURCE": ""},
        )
        self.assertEqual(resumed.returncode, 0, resumed.stderr)
        self.assertNotIn("ARTEX source path:", resumed.stdout)
        self.assertIn("service already staged", resumed.stdout)

    def test_raw_setup_terminal_cancels_immediately(self) -> None:
        script = pathlib.Path(__file__).resolve().parents[1] / "artex_stage.py"
        master, slave = pty.openpty()
        tty.setraw(slave)
        process = subprocess.Popen(
            [sys.executable, str(script), str(self.home)],
            stdin=slave,
            stdout=slave,
            stderr=slave,
            cwd=self.root,
            env={**os.environ, "ARTEX_SOURCE": ""},
        )
        os.close(slave)
        try:
            readable, _, _ = select.select([master], [], [], 3)
            self.assertTrue(readable, "setup prompt did not appear")
            self.assertIn(b"ARTEX source path:", os.read(master, 4096))
            os.write(master, b"\x03")
            self.assertEqual(process.wait(timeout=3), 130)
            self.assertFalse((self.home / "service").exists())
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            os.close(master)


if __name__ == "__main__":
    unittest.main()
