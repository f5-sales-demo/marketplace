"""Check the Noble ttyS0 handoff with original synthetic host-key evidence."""

import base64
import hashlib
import os
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from plugins.terraform.scripts.gcp_host_trust import (
    ALGORITHMS,
    BEGIN,
    END,
    KEYS_END,
    verify_pin,
)


def _console_key(tmp_path: Path) -> tuple[list[str], str]:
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
    return generated, key


def _noble_generation(generated: list[str]) -> bytes:
    banner = (
        "Cloud-init v. 26.2-0ubuntu1~24.04.3 running 'init' at "
        "Mon, 26 Oct 2026 12:00:00 +0000. Up 54.0 seconds."
    )
    return "".join(
        f"[{54 + position / 100:12.6f}] cloud-init[1198]: {row}\r\n"
        for position, row in enumerate([banner, *generated])
    ).encode()


def test_noble_init_echo_overwritten_by_ipv6_report(tmp_path: Path) -> None:
    """Match an overwritten banner and ECDSA tail before the original Ed25519 mirror."""
    generated, wire = _console_key(tmp_path)
    ecdsa = subprocess.run(
        [
            "/usr/bin/ssh-keygen",
            "-t",
            "ecdsa",
            "-b",
            "256",
            "-N",
            "",
            "-C",
            "root@gcp-ce-offline-v15-a",
            "-f",
            "ecdsa",
        ],
        cwd=tmp_path,
        env={**os.environ, "LANG": "C", "LC_ALL": "C"},
        capture_output=True,
        check=True,
        text=True,
    ).stdout.splitlines()
    ecdsa[1] = "Your identification has been saved in /etc/ssh/ssh_host_ecdsa_key"
    ecdsa[2] = "Your public key has been saved in /etc/ssh/ssh_host_ecdsa_key.pub"
    original = _noble_generation([*ecdsa, *generated])
    init = original.splitlines()[0].split(b": ", 1)[1]
    host = b"gcp-ce-offline-v15-a"
    stamp = b"2026-10-26T12:00:01.000000+00:00 "
    journal = stamp + host + b" cloud-init[1198]: "
    overwritten = (
        init.split(b" Up ", 1)[0]
        + b"init[1198]: ci-info: "
        + b"+" * 19
        + b"Route IPv6 info"
        + b"+" * 19
    )
    divider = (
        b"ci-info: +-------+-------------+---------+-----------+--cloud-init[1198]: "
    )
    echo = [
        overwritten,
        divider + ecdsa[8].encode(),
        *(row.encode() for row in ecdsa[9:]),
    ]
    mirror = [row.encode() for row in generated]
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": host.decode(),
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }

    def framed(rows: list[bytes]) -> bytes:
        return b"".join(journal + row + b"\r\n" for row in rows)

    def verify(suffix: bytes, prefix: bytes = original) -> str:
        return _verify_serial(prefix + suffix, wire, ownership)

    assert verify(framed(echo + mirror)) == generated[4].split()[0]
    for changed in (
        framed(echo + mirror).replace(b"Route IPv6 info", b"Route IPv4 info", 1),
        framed(echo + mirror).replace(
            b"init[1198]: ci-info:", b"init[1199]: ci-info:", 1
        ),
        framed(echo + mirror).replace(
            b"--cloud-init[1198]: ", b"--cloud-init[1199]: ", 1
        ),
        framed([overwritten, divider + b"|                 | ", *echo[2:], *mirror]),
        framed(echo[:-1] + mirror),
        framed(echo + mirror[:-1]),
        framed(echo)
        + framed(mirror).replace(stamp, stamp.replace(b"12:00:01", b"12:00:00"), 1),
        framed(echo + mirror).replace(host, b"foreign-observer", 1),
        framed(echo + mirror).replace(
            b"The key fingerprint is:", b"The wrong fingerprint is:", 1
        ),
    ):
        with pytest.raises(ValueError, match="generation"):
            verify(changed)
    with pytest.raises(ValueError, match="generation"):
        verify(framed(echo + mirror), _noble_generation(generated))
    with pytest.raises(ValueError, match="generation"):
        verify(
            framed(echo + mirror),
            original.replace(b"root@" + host, b"root@foreign-observer", 1),
        )


def test_noble_mirror_resumes_after_original_tty_login_frame(tmp_path: Path) -> None:
    """Require one bounded same-host console frame and the complete original mirror."""
    generated, key = _console_key(tmp_path)
    fingerprint = generated[4].split()[0]
    original = _noble_generation(generated)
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
        return _verify_serial(serial, key, ownership)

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


def _verify_serial(serial: bytes, key: str, ownership: dict[str, str]) -> str:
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


def test_lone_noble_key_listing_end_requires_original_generation_and_wire(
    tmp_path: Path,
) -> None:
    """Require intact original generation and wire evidence with a bare closer."""
    host = "fixture"
    generated, wire = _console_key(tmp_path)
    foreign = tmp_path / "other"
    foreign.mkdir()
    _, foreign_wire = _console_key(foreign)
    original = _noble_generation(generated)
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": host,
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }
    closing = KEYS_END.encode() + b"\r\n"
    fingerprint = generated[4].split()[0]
    authorized_key_table = b"ci-info: | ssh-ed25519 | authorized user key |\r\n"
    serial = original + authorized_key_table + closing + b"cloud-init finished\r\n"
    assert _verify_serial(serial, wire, ownership) == fingerprint

    public_claim = f"{wire.split(' ', 1)[1]} root@{host}\r\n".encode()
    fingerprint_claim = f"256 {fingerprint} root@{host} (ED25519)\r\n".encode()
    for refused in (
        original + closing * 2,
        closing + original,
        original + closing.removesuffix(b"\r\n"),
        serial.replace(b"24.04.3", b"24.04.2"),
        original + b"console: " + closing,
        original + fingerprint_claim + closing,
        original + public_claim + closing,
        original.replace(host.encode(), b"foreign") + closing,
    ):
        with pytest.raises(
            ValueError, match=r"companion trailer|Ed25519 wire key|fingerprint row"
        ):
            _verify_serial(refused, wire, ownership)
    with pytest.raises(ValueError, match="Ed25519 wire key"):
        _verify_serial(serial, foreign_wire, ownership)


def test_noble_completion_splits_opening_generation_mirror_row(tmp_path: Path) -> None:
    """Join only the supported GCE completion and the complete original key mirror."""
    generated, wire = _console_key(tmp_path)
    original = _noble_generation(generated)
    fingerprint = generated[4].split()[0]
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": "gcp-ce-offline-v15-a",
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }
    host = ownership["nodeName"].encode()
    stamp = b"2026-10-26T12:00:01.000000+00:00 "
    journal = stamp + host + b" cloud-init[1198]: "
    finished = (
        b"[   62.366556] cloud-init[2222]: Cloud-init v. 26.2-0ubuntu1~24.04.3 "
        b"finished at Mon, 26 Oct 2026 12:00:08 +0000. "
        b"Datasource DataSourceGCELocal.  Up 62.35 seconds\r\n"
    )
    mirror = [journal + row.encode() + b"\r\n" for row in generated]
    cut = len(stamp) - 2
    split = mirror[0][:cut] + finished + mirror[0][cut:]
    tail = b"".join(mirror[1:])
    assert _verify_serial(original + split + tail, wire, ownership) == fingerprint
    for changed in (
        split.replace(b"24.04.3", b"24.04.2", 1),
        split.replace(b"GCELocal", b"NoCloud", 1),
        split.replace(b"Mon,", b"Tue,", 1),
        split.replace(b"12:00:08", b"12:00:00", 1),
        split.replace(b"cloud-init[2222]", b"cloud-init[1198]", 1),
        split.replace(b"Up 62.35", b"Up 72.35", 1),
        split.replace(host, b"another-observer", 1),
        split.replace(b"cloud-init[1198]", b"cloud-init[1199]", 1),
    ):
        with pytest.raises(ValueError, match="generation"):
            _verify_serial(original + changed + tail, wire, ownership)
    with pytest.raises(ValueError, match="generation"):
        _verify_serial(original + split + tail[: -len(mirror[-1])], wire, ownership)


def test_noble_authorized_keys_divider_splits_mirrored_randomart(
    tmp_path: Path,
) -> None:
    """Reassemble the exact original row across a supported GCE console divider."""
    generated, wire = _console_key(tmp_path)
    original = _noble_generation(generated)
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": "gcp-ce-offline-v15-a",
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }
    stamp = b"2026-10-26T12:00:01.000000+00:00 "
    host = ownership["nodeName"].encode()
    journal = stamp + host + b" cloud-init[1198]: "
    rows = [journal + line.encode() + b"\r\n" for line in generated]
    position = next(i for i, line in enumerate(generated) if line.startswith("|"))
    target = rows[position]
    split_at = len(journal) + 4
    separator = (
        b"ci-info: +" + b"+".join(b"-" * width for width in (13, 97, 9, 9)) + b"+\r\n"
    )
    split = target[:split_at] + separator + target[split_at:]
    before, after = b"".join(rows[:position]), b"".join(rows[position + 1 :])
    assert (
        _verify_serial(original + before + split + after, wire, ownership)
        == generated[4].split()[0]
    )
    for changed in (
        split.replace(b"-" * 97, b"-" * 96, 1),
        split.replace(b"ci-info:", b"other-info:", 1),
        split.replace(host, b"another-observer", 1),
        split.replace(b"cloud-init[1198]", b"cloud-init[1199]", 1),
        split.replace(b"12:00:01", b"12:00:00", 1),
        split[: split_at + len(separator)] + b" " + split[split_at + len(separator) :],
    ):
        with pytest.raises(ValueError, match="generation"):
            _verify_serial(original + before + changed + after, wire, ownership)


def final_host_key_printout(host: bytes, wire: str) -> tuple[list[bytes], list[bytes]]:
    console = b"<14>Oct 26 12:00:02 cloud-init: "
    separator = console + b"#" * 61
    key_types = (b"ecdsa-sha2-nistp256", b"ssh-ed25519", b"ssh-rsa")

    def wire_fields(*fields):
        return base64.b64encode(
            b"".join(len(field).to_bytes(4, "big") + field for field in fields)
        )

    keys = (
        wire_fields(key_types[0], b"nistp256", b"\x04" + b"\x01" * 64),
        wire.split(" ")[2].encode(),
        wire_fields(key_types[2], b"\x03", b"\x7f" * 384),
    )
    fingerprints = [
        console
        + str(bits).encode()
        + b" SHA256:"
        + base64.b64encode(hashlib.sha256(base64.b64decode(key)).digest()).rstrip(b"=")
        + b" root@"
        + host
        + b" ("
        + ALGORITHMS[algorithm.decode()].encode()
        + b")"
        for algorithm, key, bits in zip(key_types, keys, (256, 256, 3072), strict=True)
    ]
    final_keys = [
        b" ".join((algorithm, key, b"root@" + host))
        for algorithm, key in zip(key_types, keys, strict=True)
    ]
    return [
        separator,
        console + BEGIN.encode(),
        *fingerprints,
        console + END.encode(),
        separator,
        b"-----BEGIN SSH HOST KEY KEYS-----",
        *final_keys,
        b"-----END SSH HOST KEY KEYS-----",
    ], final_keys


def test_noble_final_printout_preserves_trust_after_late_randomart_collision(
    tmp_path: Path,
) -> None:
    """Admit a complete printout with the observed collision and reject changed evidence."""
    generated, wire = _console_key(tmp_path)
    fingerprint = generated[4].split()[0]
    original = _noble_generation(generated)
    payloads = [row.encode() for row in generated]
    ownership = {
        "campaign": "guest-offline-v15",
        "nodeName": "fixture",
        "instanceId": "12345",
        "ownershipSha256": "a" * 64,
    }
    (tmp_path / "other").mkdir()
    _, foreign_wire = _console_key(tmp_path / "other")

    def verify(serial: bytes, key: str = wire) -> str:
        return _verify_serial(serial, key, ownership)

    stamp = b"2026-10-26T12:00:01.000000"
    envelope = b"+00:00 fixture cloud-init[1198]: "
    mirror = [stamp + envelope + payload for payload in payloads]
    printout, keys = final_host_key_printout(b"fixture", wire)
    printout[0] = stamp + printout[0]
    mirror_prefix = [*mirror[:6], *printout, envelope + payloads[6], *mirror[7:15]]
    collision = (
        stamp
        + envelope
        + b"|1]: Listening on iscsid.socket - Open-iSCSI iscsid Socket."
    )
    suffix = b"".join(row + b"\r\n" for row in [*mirror_prefix, collision])
    complete = b"".join(row + b"\r\n" for row in [*mirror_prefix, *mirror[15:]])
    assert verify(original + complete) == fingerprint
    assert verify(original + suffix) == fingerprint

    changed_original = original.replace(
        b"The key fingerprint is:", b"Changed original fingerprint:", 1
    )
    with pytest.raises(ValueError, match=r"generation|fingerprint|host-key|host key"):
        verify(changed_original + suffix)
    with pytest.raises(ValueError, match=r"generation|fingerprint|host-key|host key"):
        verify(original + suffix, key=foreign_wire)
    for altered in (
        suffix.replace(collision, b""),
        suffix.replace(b"iscsid.socket", b"sshd.socket"),
        suffix.replace(collision, collision.replace(b"1198", b"1199")),
        suffix.replace(mirror[4], mirror[4].replace(b"SHA256:", b"SHA512:")),
        suffix.replace(keys[1], keys[0]),
        suffix.replace(KEYS_END.encode(), b"missing public-key closer"),
        suffix + mirror[16] + b"\r\n",
        suffix + keys[1] + b"\r\n",
        suffix + fingerprint.encode() + b"\r\n",
    ):
        with pytest.raises(
            ValueError, match=r"generation|fingerprint|host-key|host key"
        ):
            verify(original + altered)
