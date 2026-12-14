# ruff: noqa: EM101, INP001, PLC0415, T201, TRY003
# termios and tty are imported only on POSIX hosts.
# pylint: disable=import-outside-toplevel
"""Read ARTEX setup input from xcsh's raw terminal without revealing keys."""

from __future__ import annotations

import getpass
import os
import select
import sys

MASK = "XXXXXXXX"


def _escape_tail(fd: int) -> bytes:
    """Return the bytes after ESC, or empty bytes for a standalone Escape."""
    if not select.select([fd], [], [], 0.05)[0]:
        return b""
    first = os.read(fd, 1)
    if first != b"[":
        return first
    sequence = bytearray(first)
    for _ in range(8):
        if not select.select([fd], [], [], 0.05)[0]:
            break
        key = os.read(fd, 1)
        sequence.extend(key)
        if key == b"~" or b"A" <= key <= b"Z" or b"a" <= key <= b"z":
            break
    return bytes(sequence)


def _read_raw(prompt: str, mask: bool) -> str:
    print(prompt, end="", flush=True)
    fd = sys.stdin.fileno()
    entered = bytearray()
    mask_visible = False
    while True:
        key = os.read(fd, 1)
        if not key:
            raise EOFError
        if key == b"\x03":
            raise KeyboardInterrupt
        if key == b"\x1b":
            sequence = _escape_tail(fd)
            if not sequence:
                raise KeyboardInterrupt
            # Herdr and other terminals wrap pasted text in these markers.
            if sequence in (b"[200~", b"[201~"):
                continue
            continue
        if key in (b"\r", b"\n"):
            print(flush=True)
            return os.fsdecode(bytes(entered))
        if key in (b"\x7f", b"\x08"):
            if entered:
                value = os.fsdecode(bytes(entered))[:-1]
                entered = bytearray(os.fsencode(value))
                if mask and not entered and mask_visible:
                    sys.stdout.write(
                        "\b" * len(MASK) + " " * len(MASK) + "\b" * len(MASK)
                    )
                    mask_visible = False
                elif not mask:
                    sys.stdout.write("\b \b")
                sys.stdout.flush()
            continue
        if key >= b" ":
            entered.extend(key)
            if mask:
                if not mask_visible:
                    sys.stdout.write(MASK)
                    sys.stdout.flush()
                    mask_visible = True
            else:
                sys.stdout.buffer.write(key)
                sys.stdout.buffer.flush()


def read_terminal_line(prompt: str, *, mask: bool = False) -> str:
    """Read one literal line; a secret displays only a fixed eight-X mask."""
    if not sys.stdin.isatty():
        if mask:
            raise RuntimeError("a terminal is required to enter the model key")
        return input(prompt)
    try:
        import termios
        import tty

        fd = sys.stdin.fileno()
        original = termios.tcgetattr(fd)
    except (ImportError, OSError):
        return getpass.getpass(prompt) if mask else input(prompt)
    if not original[3] & termios.ICANON:
        return _read_raw(prompt, mask)
    if not mask:
        return input(prompt)
    try:
        tty.setraw(fd)
        return _read_raw(prompt, True)
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, original)
