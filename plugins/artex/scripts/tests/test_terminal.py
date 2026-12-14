# ruff: noqa: D101, D102, INP001, PT009, S603
# The PTY child is stopped in the finally block so failures still release it.
# pylint: disable=consider-using-with
"""ARTEX installer terminal input, including masked paste."""

from __future__ import annotations

import os
import pathlib
import pty
import select
import subprocess
import sys
import tty
import unittest


class TerminalTests(unittest.TestCase):
    def run_prompt(self, *, mask: bool, typed: bytes) -> tuple[int, bytes]:
        scripts = pathlib.Path(__file__).resolve().parents[1]
        master, slave = pty.openpty()
        tty.setraw(slave)
        child = subprocess.Popen(
            [
                sys.executable,
                "-c",
                "import sys; sys.path.insert(0, sys.argv[1]); "
                "from artex_terminal import read_terminal_line; "
                f"value=read_terminal_line('Enter value: ', mask={mask}); "
                "print('INPUT_OK' if value==sys.argv[2] else 'INPUT_WRONG')",
                str(scripts),
                "fixture-private-key" if mask else "/home/robin/ARTEX.tar.gz",
            ],
            stdin=slave,
            stdout=slave,
            stderr=slave,
        )
        os.close(slave)
        try:
            ready, _, _ = select.select([master], [], [], 3)
            self.assertTrue(ready, "prompt did not appear")
            output = os.read(master, 4096)
            self.assertIn(b"Enter value:", output)
            os.write(master, typed)
            child.wait(timeout=3)
            while True:
                ready, _, _ = select.select([master], [], [], 0.1)
                if not ready:
                    break
                try:
                    output += os.read(master, 4096)
                except OSError:
                    break
            return child.returncode, output
        finally:
            if child.poll() is None:
                child.kill()
                child.wait()
            os.close(master)

    def test_path_paste_is_accepted_and_echoed(self) -> None:
        path = b"/home/robin/ARTEX.tar.gz"
        code, output = self.run_prompt(
            mask=False, typed=b"\x1b[200~" + path + b"\x1b[201~\r"
        )
        self.assertEqual(code, 0, output.decode(errors="replace"))
        self.assertIn(path, output)
        self.assertIn(b"INPUT_OK", output)

    def test_key_paste_uses_a_fixed_mask(self) -> None:
        key = b"fixture-private-key"
        code, output = self.run_prompt(
            mask=True, typed=b"\x1b[200~" + key + b"\x1b[201~\r"
        )
        self.assertEqual(code, 0, output.decode(errors="replace"))
        self.assertIn(b"XXXXXXXX", output)
        self.assertNotIn(key, output)
        self.assertIn(b"INPUT_OK", output)


if __name__ == "__main__":
    unittest.main()
