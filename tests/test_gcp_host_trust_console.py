"""Check the Noble ttyS0 handoff with original synthetic host-key evidence."""

import hashlib
import os
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from plugins.terraform.scripts.gcp_host_trust import verify_pin


def test_noble_mirror_resumes_after_original_tty_login_frame(tmp_path: Path) -> None:
    """Require one bounded same-host console frame and the complete original mirror."""
    generated = subprocess.run(
        [
            "/usr/bin/ssh-keygen",
            "-t",
            "ed25519",
            "-N",
            "",
            "-C",
            "root@fixture",
            "-f",
            "key",
        ],
        cwd=tmp_path,
        env={**os.environ, "LANG": "C", "LC_ALL": "C"},
        capture_output=True,
        check=True,
        text=True,
    ).stdout.splitlines()
    generated[1] = "Your identification has been saved in /etc/ssh/ssh_host_ed25519_key"
    generated[2] = "Your public key has been saved in /etc/ssh/ssh_host_ed25519_key.pub"
    key = "192.0.2.7 " + " ".join((tmp_path / "key.pub").read_text().split()[:2])
    fingerprint = generated[4].split()[0]
    banner = (
        "Cloud-init v. 26.2-0ubuntu1~24.04.3 running 'init' at "
        "Mon, 26 Oct 2026 12:00:00 +0000. Up 54.0 seconds."
    )
    original = "".join(
        f"[{54 + position / 100:12.6f}] cloud-init[1198]: {row}\r\n"
        for position, row in enumerate([banner, *generated])
    ).encode()
    host = b"gcp-ce-offline-v15-a"
    stamp = b"2026-10-26T12:00:01.000000+00:00 " + host
    journal = stamp + b" cloud-init[1198]: "
    kernel = stamp + b" kernel: Reached target - Local Integrity "
    ordinary = kernel + b"Protected Volumes.\r\n"
    frame = (
        kernel
        + b"\r\r\nUbuntu 24.04.5 LTS "
        + host
        + b".c.example-project.internal ttyS0\r\n\r\n"
        + host
        + b" login: Protected Volumes.\r\n"
    )
    mirror = [journal + row.encode() + b"\r\n" for row in generated]
    before = b"".join(mirror[:7]) + ordinary * 149
    after = ordinary * 74 + b"".join(mirror[7:])
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": host.decode(),
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }

    def verify(gap: bytes, following: bytes = after) -> str:
        serial = original + before + gap + following
        return verify_pin(
            {**ownership, "address": "192.0.2.7"},
            {
                **ownership,
                "transport": "gcp-original-bound-serial-port-1",
                "startedAtEpoch": 1000,
                "finishedAtEpoch": 1001,
                "exitCode": 0,
                "truncated": False,
                "retainedBytes": len(serial),
                "sha256": hashlib.sha256(serial).hexdigest(),
            },
            serial,
            key,
            now=1002,
        )

    assert verify(frame) == fingerprint
    for changed in (
        b"",
        frame + frame,
        frame.replace(b"ttyS0", b"ttyS1"),
        frame.replace(host + b" login: ", b"other-host login: "),
        frame.replace(host + b".c.", b"other-host.c."),
        frame.replace(b" kernel: ", b" cloud-init[1198]: "),
        frame.replace(b"Protected Volumes.\r\n", b"\r\n"),
        frame + ordinary * 32,
    ):
        with pytest.raises(ValueError, match="generation"):
            verify(changed)

    _assert_authorized_keys_interruption(
        after, mirror[9], host, fingerprint, lambda following: verify(frame, following)
    )


def _assert_authorized_keys_interruption(
    after: bytes,
    mirror_row: bytes,
    host: bytes,
    fingerprint: str,
    verify: Callable[[bytes], str],
) -> None:
    timestamp, continuation = mirror_row.split(b" ", 1)
    heading = (
        timestamp
        + b"ci-info: "
        + b"+" * 31
        + b"Authorized keys from /home/ubuntu/.ssh/authorized_keys for user ubuntu"
        + b"+" * 32
        + b"\r\n"
    )
    interrupted = heading + b" " + continuation
    assert verify(after.replace(mirror_row, interrupted, 1)) == fingerprint
    for changed in (
        interrupted.replace(b"for user ubuntu", b"for user root"),
        interrupted.replace(host, b"foreign-observer"),
        interrupted.replace(b"cloud-init[1198]", b"cloud-init[1199]"),
        interrupted.replace(continuation, continuation.replace(b"|", b":", 1)),
        interrupted.replace(continuation, b""),
    ):
        with pytest.raises(ValueError, match="generation"):
            verify(after.replace(mirror_row, changed, 1))
