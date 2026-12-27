"""Synthetic host-key consistency regressions; no cloud or guest acceptance."""

import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from typing import ClassVar

import pytest

from plugins.terraform.scripts import gcp_host_trust as candidate

_REFUSALS = {
    "test_conflicting_qualified_generation_cannot_hide_behind_legacy_section": [
        "Conflicting qualified generation and final fingerprints"
    ],
    "test_duplicate_complete_or_dangling_generations_refuse": [
        "Unique complete Ed25519 generation block required"
    ],
    "test_every_generation_row_and_init_banner_are_required": [
        "Truncated Ed25519 generation block",
        "Unique complete Ed25519 generation block required",
        "Unique preceding cloud-init init producer required",
    ],
    "test_freshness_boundary_and_original_ownership_remain_required": [
        "Finite capture timestamps required",
        "Foreign or replaced original capture",
        "Incomplete serial capture",
        "Serial size or hash mismatch",
        "Stale, future or unordered serial capture",
        "Unsupported trust source",
    ],
    "test_generator_fingerprint_has_no_listing_bit_count_or_algorithm_suffix": [
        "Malformed generation fingerprint row"
    ],
    "test_incomplete_or_conflicting_final_sections_cannot_fall_back_to_keygen": [
        "Missing, changed or ambiguous host fingerprint",
        "Unique host fingerprint section required",
    ],
    "test_init_banner_requires_a_real_utc_calendar_and_weekday": [
        "Inconsistent cloud-init init calendar",
        "day 32 must be in range 1..31 for month 10 in year 2026",
        "hour must be in 0..23, not 24",
    ],
    "test_interleaved_application_output_and_control_injection_refuse": [
        "Complete cloud-init generation envelope required",
        "Malformed serial framing",
    ],
    "test_malformed_24_4_generation_cannot_hide_behind_a_valid_final_section": [
        "Complete cloud-init generation envelope required",
        "Unqualified cloud-init generation version or init banner",
    ],
    "test_private_and_public_paths_are_exact": [
        "Incomplete generation output or foreign host-key paths"
    ],
    "test_randomart_cannot_replace_fingerprint_or_wire_key": [
        "Malformed or mismatched SHA256 Ed25519 randomart",
        "Missing, changed or ambiguous original Ed25519 wire key",
    ],
    "test_randomart_cells_dimensions_and_sha256_label_match_wire_digest": [
        "Malformed or mismatched SHA256 Ed25519 randomart"
    ],
    "test_unqualified_version_stage_and_duplicate_init_producer_refuse": [
        "Complete cloud-init generation envelope required",
        "Unique preceding cloud-init init producer required",
        "Unqualified cloud-init generation version or init banner",
    ],
    "test_unterminated_generation_frame_remains_incomplete": [
        "Truncated Ed25519 generation block"
    ],
    "test_uptime_regression_and_nonfinite_envelopes_refuse": [
        "Changed cloud-init producer or regressed guest uptime",
        "Complete cloud-init generation envelope required",
    ],
    "test_wire_algorithm_length_encoding_and_address_are_not_relaxed": [
        "Foreign address or unsupported host key",
        "Host algorithm differs from wire key",
        "Invalid SSH wire key field",
        "Trailing SSH wire key fields",
    ],
    "test_wrong_producer_or_missing_per_row_envelope_refuses": [
        "Changed cloud-init producer or regressed guest uptime",
        "Complete cloud-init generation envelope required",
    ],
}


def _refusal_regex(test_name: str) -> str:
    """Match exact refusal messages retained from the frozen validator."""
    return (
        "^(?:" + "|".join(re.escape(message) for message in _REFUSALS[test_name]) + ")$"
    )


class KeyGenerationTrustTests(unittest.TestCase):
    outputs: ClassVar[list[list[str]]]
    keys: ClassVar[list[str]]
    fingerprints: ClassVar[list[str]]
    fixture: ClassVar[str]
    resources: ClassVar[ExitStack]

    @classmethod
    def setUpClass(cls):
        cls.resources = ExitStack()
        cls.addClassCleanup(cls.resources.close)
        cls.fixture = cls.resources.enter_context(
            tempfile.TemporaryDirectory(prefix="host-trust-offline-")
        )
        cls.outputs = []
        cls.keys = []
        cls.fingerprints = []
        for name in ("first", "other"):
            directory = Path(cls.fixture) / name
            directory.mkdir(mode=448)
            path = directory / "key"
            result = subprocess.run(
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
                cwd=directory,
                env={**os.environ, "LANG": "C", "LC_ALL": "C"},
                capture_output=True,
                check=True,
            )
            rows = result.stdout.decode().splitlines()
            assert rows[0] == "Generating public/private ed25519 key pair."
            rows[1] = (
                "Your identification has been saved in /etc/ssh/ssh_host_ed25519_key"
            )
            rows[2] = (
                "Your public key has been saved in /etc/ssh/ssh_host_ed25519_key.pub"
            )
            public = path.with_suffix(".pub").read_text().split()
            fingerprint = (
                subprocess.run(
                    ["/usr/bin/ssh-keygen", "-l", "-E", "sha256", "-f", "key.pub"],
                    cwd=directory,
                    capture_output=True,
                    check=True,
                )
                .stdout.decode()
                .split()[1]
            )
            cls.outputs.append(rows)
            cls.keys.append("192.0.2.7 " + public[0] + " " + public[1])
            cls.fingerprints.append(fingerprint)

    def setUp(self):
        self.expected = {
            "campaign": "guest-offline-v15",
            "nodeName": "gcp-ce-offline-v15-a",
            "instanceId": "12345",
            "address": "192.0.2.7",
            "ownershipSha256": "a" * 64,
        }
        self.key = self.keys[0]
        self.fingerprint = self.fingerprints[0]

    def _serial(self, rows=None, *, pid="1198", version="24.4-8.el9_8.1", stage="init"):
        banner = f"Cloud-init v. {version} running '{stage}' at Mon, 26 Oct 2026 12:00:00 +0000. Up 54.0 seconds."
        return "".join(
            (
                f"[{54.0 + index * 0.01:12.6f}] cloud-init[{pid}]: {row}\r\n"
                for index, row in enumerate(
                    [banner, *(self.outputs[0] if rows is None else rows)]
                )
            )
        ).encode()

    def _receipt(self, serial):
        return {
            **{
                field: self.expected[field]
                for field in ("campaign", "nodeName", "instanceId", "ownershipSha256")
            },
            "transport": "gcp-original-bound-serial-port-1",
            "startedAtEpoch": 1000.0,
            "finishedAtEpoch": 1001.0,
            "exitCode": 0,
            "truncated": False,
            "retainedBytes": len(serial),
            "sha256": hashlib.sha256(serial).hexdigest(),
        }

    def _verify(self, serial=None, *, receipt=None, key=None, now=1002.0):
        serial = self._serial() if serial is None else serial
        return candidate.verify_pin(
            self.expected,
            self._receipt(serial) if receipt is None else receipt,
            serial,
            self.key if key is None else key,
            now=now,
        )

    def _legacy(self, fingerprint=None):
        return (
            "\n".join(
                [
                    candidate.BEGIN,
                    "256 "
                    + (fingerprint or self.fingerprint)
                    + " root@fixture (ED25519)",
                    candidate.END,
                ]
            )
            + "\n"
        ).encode()

    def test_complete_documented_generation_matches_independent_wire_key(self):
        assert self._verify() == self.fingerprint

    def test_unsuffixed_qualified_cloud_init_version_and_lf_are_accepted(self):
        assert (
            self._verify(self._serial(version="24.4").replace(b"\r\n", b"\n"))
            == self.fingerprint
        )

    def test_noble_generation_allows_interleaved_systemd_status(self):
        rows = self._serial(version="26.2-0ubuntu1~24.04.2").split(b"\n")
        reached = (
            b"[\x1b[0;32m  OK  \x1b[0m] Reached target "
            b"\x1b[0;1;39mbasic.target\x1b[0m - Basic System.\r\r"
        )
        started = (
            b"         Starting \x1b[0;1;39mchrony.service\x1b[0m"
            b" - chrony, an NTP client/server...\r\r"
        )
        rows.insert(2, reached)
        rows.insert(5, started)
        assert self._verify(b"\n".join(rows)) == self.fingerprint
        rows[5] = started.replace(
            b"chrony, an NTP client/server", b"ssh_host_ed25519_key"
        )
        with pytest.raises(ValueError, match="Duplicate or dangling"):
            self._verify(b"\n".join(rows))

        with self.subTest(case="shortened status lines"):
            rows = self._serial(version="26.2-0ubuntu1~24.04.2").split(b"\n")
            rows.insert(
                5,
                (
                    "         Starting e2scrub_reap.service - Re…ne ext4 Metadata Check Snapshots...\r\r"
                ).encode(),
            )
            rows.insert(
                10,
                (
                    "         Starting gce-workload-cert-refresh…GCE Workload Certificate refresh...\r\r"
                ).encode(),
            )
            assert self._verify(b"\n".join(rows)) == self.fingerprint

    def test_identical_noble_journal_mirror_preserves_original_key_generation(self):
        serial = self._serial(version="26.2-0ubuntu1~24.04.2")
        rows = [line.split(b": ", 1)[1] for line in serial.splitlines()]
        assert b" running 'init'" in rows[0]
        host = self.expected["nodeName"].encode()
        prefix = b"2026-10-26T12:00:01.000000+00:00 " + host + b" cloud-init[1198]: "
        for offset in (0, 1):
            with self.subTest(init_banner_echoed=offset == 0):
                mirror = b"".join(prefix + row + b"\r\n" for row in rows[offset:])
                assert self._verify(serial + mirror) == self.fingerprint
                for changed in (
                    mirror.replace(host, b"foreign-observer"),
                    mirror.replace(b"cloud-init[1198]", b"cloud-init[1199]"),
                    mirror.replace(
                        b"The key fingerprint is:", b"The wrong fingerprint is:"
                    ),
                    b"".join(mirror.splitlines(keepends=True)[:-1]),
                ):
                    with pytest.raises(ValueError, match="generation"):
                        self._verify(serial + changed)

        with self.subTest(case="journal prefix split by final host keys"):
            self._assert_exact_split_journal_mirror()
        with self.subTest(case="Noble .3 kernel row split by final host keys"):
            self._assert_exact_split_journal_mirror(kernel_gap=True)
        for prefix in (b"|", b"The key fingerprint is:"):
            with self.subTest(split_generation_payload=prefix):
                self._assert_split_generation_printout(prefix)
        with self.subTest(case="Noble .3 split rows and kernel gap"):
            self._assert_noble_split_journal_mirror()
        with self.subTest(case="Noble .3 repeat summary for blank randomart rows"):
            self._assert_noble_repeat_summary()

        with self.subTest(case="Noble .3 late init echo and randomart journal suffix"):
            self._assert_noble_late_init_echo()

    def _assert_noble_late_init_echo(self):
        original = self._serial(version="26.2-0ubuntu1~24.04.3")
        payloads = [line.split(b": ", 1)[1] for line in original.splitlines()]
        host = self.expected["nodeName"].encode()
        journal = b"2026-10-26T12:00:01.100000+00:00 " + host + b" cloud-init[1198]: "
        echo = journal + payloads[0] + b"\r\n"
        suffix = b"".join(journal + row + b"\r\n" for row in payloads[6:])
        assert self._verify(original + echo) == self.fingerprint
        assert self._verify(original + echo + suffix) == self.fingerprint
        for changed in (
            echo.replace(host, b"foreign-observer"),
            echo.replace(b"cloud-init[1198]", b"cloud-init[1199]"),
            echo.replace(b"Up ", b"Up 1"),
            echo + echo,
            echo + suffix.replace(host, b"foreign-observer"),
            echo + b"".join(suffix.splitlines(keepends=True)[:-1]),
            echo + suffix + suffix,
        ):
            with pytest.raises(ValueError, match=r"generation|init producer"):
                self._verify(original + changed)

    def _assert_noble_split_journal_mirror(self):
        original = self._serial(version="26.2-0ubuntu1~24.04.3")
        payloads = [line.split(b": ", 1)[1] for line in original.splitlines()]
        host = self.expected["nodeName"].encode()
        stamp = b"2026-10-26T12:00:01.000000+00:00 "
        journal = stamp + host + b" cloud-init[1198]: "
        status = b"         Starting plymouth-quit.service - Terminate Plymouth Boot Screen...\r\r\n"

        def split(row, position):
            return row[:position] + status + row[position:] + b"\r\n"

        built = [journal + row + b"\r\n" for row in payloads]
        built[0] = split(journal + payloads[0], 18)
        built[6] = split(journal + payloads[6], len(stamp) + 2)
        kernel = stamp + host + b" kernel: Original boot device ready"
        unrelated = [kernel + b"\r\n"] * 111 + [status, split(kernel, len(kernel) - 3)]
        mirror = b"".join(built[:11] + unrelated + built[11:])
        assert self._verify(original + mirror) == self.fingerprint

        for changed in (
            mirror.replace(host + b" kernel:", b"foreign-observer kernel:", 1),
            mirror.replace(b"cloud-init[1198]", b"cloud-init[1199]", 1),
            mirror.replace(status, b"unknown console message\r\r\n", 1),
            mirror[: -len(built[-1])],
            mirror.replace(b"The key fingerprint is:", b"The wrong fingerprint is:", 1),
            mirror.replace(kernel + b"\r\n", (kernel + b"\r\n") * 20, 1),
        ):
            with pytest.raises(ValueError, match=r"generation|init banner boundary"):
                self._verify(original + changed)

    def _assert_noble_repeat_summary(self):
        wire = b"\0\0\0\x0bssh-ed25519\0\0\0\x20" + (188).to_bytes(32, "big")
        key = "192.0.2.7 ssh-ed25519 " + base64.b64encode(wire).decode()
        digest = hashlib.sha256(wire).digest()
        fingerprint = "SHA256:" + base64.b64encode(digest).decode().rstrip("=")
        public = Path(self.fixture) / "repeat-summary.pub"
        public.write_text(key.split(" ", 1)[1] + " root@fixture\n")
        display = subprocess.run(
            ["/usr/bin/ssh-keygen", "-lv", "-E", "sha256", "-f", "repeat-summary.pub"],
            cwd=self.fixture,
            env={**os.environ, "LANG": "C", "LC_ALL": "C"},
            capture_output=True,
            check=True,
            text=True,
        ).stdout.splitlines()
        assert fingerprint in display[0]
        generation = [*self.outputs[0][:6], *display[1:]]
        generation[4] = fingerprint + " root@fixture"
        original = self._serial(generation, version="26.2-0ubuntu1~24.04.3")
        payloads = [line.split(b": ", 1)[1] for line in original.splitlines()]
        blank = b"|                 |"
        offset = next(
            i for i in range(1, len(payloads)) if payloads[i : i + 3] == [blank] * 3
        )
        host = self.expected["nodeName"].encode()
        journal = b"2026-10-26T12:00:01.000000+00:00 " + host + b" cloud-init[1198]: "
        repeat = b"message repeated 2 times: [ " + blank + b"]"
        mirrored = [*payloads[: offset + 1], repeat, *payloads[offset + 3 :]]
        tail = b"2026-10-26T12:00:02.000000+00:00 " + host + b" kernel: boot ready\r\n"
        mirror = b"".join(journal + row + b"\r\n" for row in mirrored) + tail * 2
        assert self._verify(original + mirror, key=key) == fingerprint
        for changed in (
            repeat.replace(b"2 times", b"3 times"),
            repeat.replace(blank, b"|+                |"),
            b"message repeated 2 times: [ The key fingerprint is:]",
        ):
            with pytest.raises(ValueError, match="generation"):
                self._verify(original + mirror.replace(repeat, changed), key=key)
        foreign = mirror.replace(
            journal + repeat, journal.replace(b"1198", b"1199") + repeat
        )
        with pytest.raises(ValueError, match="generation"):
            self._verify(original + foreign, key=key)

    def _final_host_key_printout(self, host):
        console = b"<14>Oct 26 12:00:02 cloud-init: "
        separator = console + b"#" * 61
        key_types = (b"ecdsa-sha2-nistp256", b"ssh-ed25519", b"ssh-rsa")

        def wire_fields(*fields):
            return base64.b64encode(
                b"".join(len(field).to_bytes(4, "big") + field for field in fields)
            )

        keys = (
            wire_fields(key_types[0], b"nistp256", b"\x04" + b"\x01" * 64),
            self.key.split(" ")[2].encode(),
            wire_fields(key_types[2], b"\x03", b"\x7f" * 384),
        )
        fingerprints = [
            console
            + str(bits).encode()
            + b" SHA256:"
            + base64.b64encode(hashlib.sha256(base64.b64decode(key)).digest()).rstrip(
                b"="
            )
            + b" root@"
            + host
            + b" ("
            + candidate.ALGORITHMS[algorithm.decode()].encode()
            + b")"
            for algorithm, key, bits in zip(
                key_types, keys, (256, 256, 3072), strict=True
            )
        ]
        final_keys = [
            b" ".join((algorithm, key, b"root@" + host))
            for algorithm, key in zip(key_types, keys, strict=True)
        ]
        return [
            separator,
            console + candidate.BEGIN.encode(),
            *fingerprints,
            console + candidate.END.encode(),
            separator,
            b"-----BEGIN SSH HOST KEY KEYS-----",
            *final_keys,
            b"-----END SSH HOST KEY KEYS-----",
        ], final_keys

    def _companion_trailer(self):
        host = self.expected["nodeName"].encode()
        generation = [*self.outputs[0]]
        generation[4] = f"{self.fingerprint} root@{host.decode()}"
        original = self._serial(generation, version="26.2-0ubuntu1~24.04.3")
        rows, keys = self._final_host_key_printout(host)
        # The serial stream resumes mid-fingerprint row after a journal write.
        interrupted = b"2026-10-26T12:00:01.000000+00:00 " + host
        interrupted += b" sbkeysync9-observer (ED25519)"
        return original, [interrupted, *rows[4:]], keys

    def _assert_companion_matches_original_ed25519(self):
        """Replay the exact missing-opening shape and a longer valid suffix."""
        original, trailer, _ = self._companion_trailer()
        serial = original + b"\r\n".join([*trailer, b""])
        assert self._verify(serial) == self.fingerprint
        printout, _ = self._final_host_key_printout(self.expected["nodeName"].encode())
        serial = original + b"\r\n".join([*printout[3:], b""])
        assert self._verify(serial) == self.fingerprint

    def _assert_companion_refuses_incomplete_or_contradictory_evidence(self):
        """Reject partial, displaced and disagreeing original evidence."""
        original, rows, keys = self._companion_trailer()
        host = self.expected["nodeName"].encode()
        wire = self.keys[1].split(" ", 1)[1].encode()
        foreign_key = wire + b" root@" + host
        serial = b"\r\n".join([*rows, b""])
        for label, evidence in {
            "missing companion opening": serial.replace(rows[4] + b"\r\n", b""),
            "missing companion closing": serial.replace(rows[-1] + b"\r\n", b""),
            "unterminated companion closing": serial.removesuffix(b"\r\n"),
            "missing fingerprint closing": serial.replace(rows[2] + b"\r\n", b""),
            "missing fingerprint row": serial.replace(rows[1] + b"\r\n", b""),
            "foreign fingerprint envelope": serial.replace(
                rows[1], rows[1].replace(b"12:00:02", b"12:00:03")
            ),
            "malformed fingerprint": serial.replace(b"3072 SHA256:", b"3072 SHA256:?"),
            "hidden extra marker": serial
            + candidate.KEYS_BEGIN.replace("SSH", "S\x1b[0mSH").encode()
            + b"\r\n",
            "missing separator": serial.replace(rows[3] + b"\r\n", b""),
            "duplicate transcript": serial + serial,
            "missing algorithm": serial.replace(keys[0] + b"\r\n", b""),
            "duplicate key": serial.replace(keys[0], keys[1]),
            "foreign listed key": serial.replace(
                keys[1], keys[1].replace(host, b"foreign")
            ),
            "changed fingerprint host": serial.replace(
                rows[1], rows[1].replace(host, b"foreign")
            ),
            "changed surviving fingerprint": serial.replace(
                rows[1],
                re.sub(
                    rb"SHA256:[A-Za-z0-9+/]{43}", self.fingerprint.encode(), rows[1]
                ),
            ),
            "duplicate surviving fingerprint": serial.replace(
                rows[1] + b"\r\n", (rows[1] + b"\r\n") * 2
            ),
            "displaced surviving fingerprint": rows[1] + b"\r\n" + serial,
            "different ed25519 listing": serial.replace(keys[1], foreign_key),
            "malformed opening fingerprints": (
                candidate.BEGIN.encode() + b"\r\n" + serial
            ),
        }.items():
            with (
                self.subTest(label=label),
                pytest.raises(
                    ValueError,
                    match=r"host fingerprint|fingerprint envelope|companion Ed25519",
                ),
            ):
                self._verify(original + evidence)

        for label, evidence, key in (
            ("wrong wire", original + serial, self.keys[1]),
            ("missing generation", serial, self.key),
            (
                "foreign generation",
                original.replace(host, b"foreign") + serial,
                self.key,
            ),
            (
                "unqualified generation",
                original.replace(b"24.04.3", b"24.04.2") + serial,
                self.key,
            ),
            ("reordered generation", serial + original, self.key),
        ):
            with (
                self.subTest(label=label),
                pytest.raises(
                    ValueError, match=r"companion|generation fingerprint row"
                ),
            ):
                self._verify(evidence, key=key)

    def _assert_split_generation_printout(self, marker):
        original = self._serial(version="26.2-0ubuntu1~24.04.3")
        payloads = [line.split(b": ", 1)[1] for line in original.splitlines()[1:]]
        index = next(i for i, row in enumerate(payloads) if row.startswith(marker))
        host = self.expected["nodeName"].encode()
        prefix = b"2026-10-26T12:00:01.000000+00:00 " + host + b" cloud-init[1198]: "
        printout, final_keys = self._final_host_key_printout(host)
        printout[3:] = [row.replace(b"12:00:02", b"12:00:03") for row in printout[3:]]
        row = payloads[index]
        middle = b"\r\n".join(
            [prefix + row[:9] + printout[0], *printout[1:], row[9:], b""]
        )
        before = b"".join(prefix + row + b"\r\n" for row in payloads[:index])
        after = b"".join(prefix + row + b"\r\n" for row in payloads[index + 1 :])
        assert self._verify(original + before + middle + after) == self.fingerprint
        for changed in (
            middle.replace(prefix, prefix.replace(b"1198", b"1199"), 1),
            middle.replace(b"12:00:03", b"12:00:04"),
            middle.replace(b"12:00:03", b"12:00:01"),
            middle.replace(final_keys[1], final_keys[0]),
            middle.replace(b"\r\n" + row[9:], b"\r\n" + row[9:] + b" "),
        ):
            with (
                self.subTest(case=changed[:31]),
                pytest.raises(ValueError, match=r"generation|host fingerprint"),
            ):
                self._verify(original + before + changed + after)

    def _assert_exact_split_journal_mirror(self, *, kernel_gap=False):
        """Keep a displaced journal payload only with the original complete evidence."""
        version = "26.2-0ubuntu1~24.04.3" if kernel_gap else "26.2-0ubuntu1~24.04.2"
        original = self._serial(version=version)
        rows = original.splitlines()
        payloads = [line.split(b": ", 1)[1] for line in rows[1:]]
        host = self.expected["nodeName"].encode()
        prefix = b"2026-10-26T12:00:01.000000+00:00 " + host + b" "
        producer = b"cloud-init[1198]: "
        printout, final_keys = self._final_host_key_printout(host)
        interrupted = prefix + (b"kernel: Original boot " if kernel_gap else b"")
        continuation = [producer + payloads[1]]
        if kernel_gap:
            continuation = [b"device ready", prefix + continuation[0]]
        interleaved = b"\r\n".join(
            [interrupted + printout[0], *printout[1:], *continuation, b""]
        )
        socket_rows = (
            b"[\x1b[0;32m  OK  \x1b[0m] Listening on ssh.socket - OpenBSD Secure Shell server socket.\r\r\n",
            b"         Starting snapd.socket - Socket activation for snappy daemon...\r\r\n",
        )
        original = original.replace(rows[2], b"".join(socket_rows) + rows[2], 1)
        mirror = (
            prefix
            + producer
            + payloads[0]
            + b"\r\n"
            + interleaved
            + b"".join(prefix + producer + row + b"\r\n" for row in payloads[2:])
        )
        assert self._verify(original + mirror) == self.fingerprint
        if kernel_gap:
            adjacent = mirror.replace(b"device ready\r\n", b"", 1)
            assert self._verify(original + adjacent) == self.fingerprint

        checked_stamp = prefix + producer if kernel_gap else prefix
        for index, changed in enumerate(
            (
                interleaved.replace(host, b"foreign-observer", 1),
                interleaved.replace(b"cloud-init[1198]", b"cloud-init[1199]"),
                interleaved.replace(final_keys[1], final_keys[0]),
                interleaved.replace(
                    b"-----END SSH HOST KEY KEYS-----", b"missing footer"
                ),
                interleaved.replace(
                    checked_stamp,
                    checked_stamp.replace(b"12:00:01.000000", b"12:00:02.000000"),
                ),
            )
        ):
            with (
                self.subTest(change=index),
                pytest.raises(ValueError, match=r"generation|host fingerprint"),
            ):
                self._verify(original + mirror.replace(interleaved, changed, 1))

    def test_noble_final_printout_preserves_trust_after_late_randomart_collision(self):
        original = self._serial(version="26.2-0ubuntu1~24.04.3")
        payloads = [row.split(b": ", 1)[1] for row in original.splitlines()[1:]]
        host = self.expected["nodeName"].encode()
        stamp = b"2026-10-26T12:00:01.000000"
        envelope = b"+00:00 " + host + b" cloud-init[1198]: "
        mirror = [stamp + envelope + payload for payload in payloads]
        printout, keys = self._final_host_key_printout(host)
        printout[0] = stamp + printout[0]
        mirror_prefix = [*mirror[:6], *printout, envelope + payloads[6], *mirror[7:15]]
        collision = (
            stamp
            + envelope
            + b"|1]: Listening on iscsid.socket - Open-iSCSI iscsid Socket."
        )
        suffix = b"".join(row + b"\r\n" for row in [*mirror_prefix, collision])
        complete = b"".join(row + b"\r\n" for row in [*mirror_prefix, *mirror[15:]])
        assert self._verify(original + complete) == self.fingerprint
        assert self._verify(original + suffix) == self.fingerprint

        changed_original = original.replace(
            b"The key fingerprint is:", b"Changed original fingerprint:", 1
        )
        with pytest.raises(
            ValueError, match=r"generation|fingerprint|host-key|host key"
        ):
            self._verify(changed_original + suffix)
        with pytest.raises(
            ValueError, match=r"generation|fingerprint|host-key|host key"
        ):
            self._verify(original + suffix, key=self.keys[1])
        for altered in (
            suffix.replace(collision, b""),
            suffix.replace(b"iscsid.socket", b"sshd.socket"),
            suffix.replace(collision, collision.replace(b"1198", b"1199")),
            suffix.replace(mirror[4], mirror[4].replace(b"SHA256:", b"SHA512:")),
            suffix.replace(keys[1], keys[0]),
            suffix.replace(candidate.KEYS_END.encode(), b"missing public-key closer"),
            suffix + mirror[16] + b"\r\n",
            suffix + keys[1] + b"\r\n",
            suffix + self.fingerprint.encode() + b"\r\n",
        ):
            with pytest.raises(
                ValueError, match=r"generation|fingerprint|host-key|host key"
            ):
                self._verify(original + altered)

    def test_every_generation_row_and_init_banner_are_required(self):
        for index, _row in enumerate(self.outputs[0]):
            rows = self.outputs[0][:index] + self.outputs[0][index + 1 :]
            with (
                self.subTest(index=index),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_every_generation_row_and_init_banner_are_required"
                    ),
                ),
            ):
                self._verify(self._serial(rows))
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_every_generation_row_and_init_banner_are_required"
            ),
        ):
            self._verify(b"\n".join(self._serial().splitlines()[1:]) + b"\n")

    def test_duplicate_complete_or_dangling_generations_refuse(self):
        for rows in (
            self.outputs[0] * 2,
            self.outputs[0] + [self.outputs[0][0]],
            self.outputs[0] + self.outputs[1],
        ):
            with (
                self.subTest(rows=len(rows)),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_duplicate_complete_or_dangling_generations_refuse"
                    ),
                ),
            ):
                self._verify(self._serial(rows))

    def test_private_and_public_paths_are_exact(self):
        for index, text in (
            (1, "Your identification has been saved in /tmp/ssh_host_ed25519_key"),
            (1, "Your identification has been saved in /etc/ssh/ssh_host_rsa_key"),
            (2, "Your public key has been saved in /etc/ssh/ssh_host_ed25519_key"),
            (
                2,
                "Your public key has been saved in /etc/ssh/ssh_host_ed25519_key.pub; execute",
            ),
        ):
            rows = self.outputs[0].copy()
            rows[index] = text
            with (
                self.subTest(index=index, text=text),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex("test_private_and_public_paths_are_exact"),
                ),
            ):
                self._verify(self._serial(rows))

    def test_wrong_producer_or_missing_per_row_envelope_refuses(self):
        rows = self._serial().splitlines()
        for index, row in enumerate(rows):
            for changed in (
                row.replace(b"cloud-init[1198]", b"cloud-init[1199]"),
                row.replace(b"cloud-init[1198]", b"arbitrary-app[1198]"),
                row.split(b": ", 1)[1],
            ):
                altered = rows.copy()
                altered[index] = changed
                with (
                    self.subTest(index=index, changed=changed[:40]),
                    pytest.raises(
                        ValueError,
                        match=_refusal_regex(
                            "test_wrong_producer_or_missing_per_row_envelope_refuses"
                        ),
                    ),
                ):
                    self._verify(b"\n".join(altered) + b"\n")

    def test_unqualified_version_stage_and_duplicate_init_producer_refuse(self):
        for version in ("25.3", "24.3", "24.4;execute", "24.4\tspoof"):
            with (
                self.subTest(version=version),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_unqualified_version_stage_and_duplicate_init_producer_refuse"
                    ),
                ),
            ):
                self._verify(self._serial(version=version))
        for stage in ("init-local", "modules:config", "unknown"):
            with (
                self.subTest(stage=stage),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_unqualified_version_stage_and_duplicate_init_producer_refuse"
                    ),
                ),
            ):
                self._verify(self._serial(stage=stage))
        serial = self._serial()
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_unqualified_version_stage_and_duplicate_init_producer_refuse"
            ),
        ):
            self._verify(serial.splitlines()[0] + b"\n" + serial)

    def test_uptime_regression_and_nonfinite_envelopes_refuse(self):
        for replacement in (b"[    1.000000]", b"[         nan]", b"[         inf]"):
            serial = self._serial().replace(b"[   54.040000]", replacement)
            assert serial != self._serial()
            with (
                self.subTest(replacement=replacement),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_uptime_regression_and_nonfinite_envelopes_refuse"
                    ),
                ),
            ):
                self._verify(serial)

    def test_init_banner_requires_a_real_utc_calendar_and_weekday(self):
        for timestamp in (
            b"Mon, 32 Oct 2026 12:00:00 +0000",
            b"Mon, 26 Oct 2026 24:00:00 +0000",
            b"Tue, 26 Oct 2026 12:00:00 +0000",
            b"Mon, 26 Feb 2026 12:00:00 +0000",
        ):
            serial = self._serial().replace(
                b"Mon, 26 Oct 2026 12:00:00 +0000", timestamp
            )
            with (
                self.subTest(timestamp=timestamp),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_init_banner_requires_a_real_utc_calendar_and_weekday"
                    ),
                ),
            ):
                self._verify(serial)

    def test_malformed_24_4_generation_cannot_hide_behind_a_valid_final_section(self):
        for version in ("24.4;execute", "24.4\tspoof"):
            with (
                self.subTest(version=version),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_malformed_24_4_generation_cannot_hide_behind_a_valid_final_section"
                    ),
                ),
            ):
                self._verify(self._serial(version=version) + self._legacy())

    def test_unterminated_generation_frame_remains_incomplete(self):
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_unterminated_generation_frame_remains_incomplete"
            ),
        ):
            self._verify(self._serial().rstrip(b"\r\n"))

    def test_interleaved_application_output_and_control_injection_refuse(self):
        for injected in (b"arbitrary output\n", b"\x1b[31m", b"\x00", b"\t"):
            serial = self._serial().replace(
                b"The key fingerprint is:", injected + b"The key fingerprint is:"
            )
            with (
                self.subTest(injected=injected),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_interleaved_application_output_and_control_injection_refuse"
                    ),
                ),
            ):
                self._verify(serial)

    def test_generator_fingerprint_has_no_listing_bit_count_or_algorithm_suffix(self):
        for text in (
            "256 " + self.fingerprint + " root@fixture (ED25519)",
            self.fingerprint + " root@fixture (ED25519)",
            self.fingerprint + " root@fixture;execute",
            self.fingerprint + " root@$(execute)",
            self.fingerprint + " root@`execute`",
            self.fingerprint + " root@fixture extra",
        ):
            rows = self.outputs[0].copy()
            rows[4] = text
            with (
                self.subTest(text=text),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_generator_fingerprint_has_no_listing_bit_count_or_algorithm_suffix"
                    ),
                ),
            ):
                self._verify(self._serial(rows))

    def test_randomart_cannot_replace_fingerprint_or_wire_key(self):
        for index, text in (
            (4, self.fingerprints[1] + " root@fixture"),
            (6, "+---[RSA 256]----+"),
        ):
            rows = self.outputs[0].copy()
            rows[index] = text
            with (
                self.subTest(index=index),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_randomart_cannot_replace_fingerprint_or_wire_key"
                    ),
                ),
            ):
                self._verify(self._serial(rows))
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_randomart_cannot_replace_fingerprint_or_wire_key"
            ),
        ):
            self._verify(key=self.keys[1])

    def test_randomart_cells_dimensions_and_sha256_label_match_wire_digest(self):
        for index, text in (
            (7, "|xxxxxxxxxxxxxxxxx|"),
            (7, "|" + " " * 16 + "|"),
            (7, "|" + " " * 18 + "|"),
            (16, "+-----[MD5]------+"),
        ):
            rows = self.outputs[0].copy()
            rows[index] = text
            with (
                self.subTest(index=index),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_randomart_cells_dimensions_and_sha256_label_match_wire_digest"
                    ),
                ),
            ):
                self._verify(self._serial(rows))
        rows = self.outputs[0].copy()
        rows[7:16] = self.outputs[1][7:16]
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_randomart_cells_dimensions_and_sha256_label_match_wire_digest"
            ),
        ):
            self._verify(self._serial(rows))

    def test_valid_legacy_section_is_preserved_and_matching_generation_agrees(self):
        assert self._verify(self._legacy()) == self.fingerprint
        assert self._verify(self._serial() + self._legacy()) == self.fingerprint
        assert (
            self._verify(self._serial(version="25.3") + self._legacy())
            == self.fingerprint
        )
        self._assert_companion_matches_original_ed25519()

    def test_conflicting_qualified_generation_cannot_hide_behind_legacy_section(self):
        with pytest.raises(
            ValueError,
            match=_refusal_regex(
                "test_conflicting_qualified_generation_cannot_hide_behind_legacy_section"
            ),
        ):
            self._verify(self._serial(self.outputs[1]) + self._legacy())

    def test_incomplete_or_conflicting_final_sections_cannot_fall_back_to_keygen(self):
        for final in (
            self._legacy(self.fingerprints[1]),
            candidate.BEGIN.encode(),
            candidate.END.encode(),
            self._legacy() + self._legacy(),
        ):
            with (
                self.subTest(final=final[:45]),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_incomplete_or_conflicting_final_sections_cannot_fall_back_to_keygen"
                    ),
                ),
            ):
                self._verify(self._serial() + final)
        self._assert_companion_refuses_incomplete_or_contradictory_evidence()

    def test_freshness_boundary_and_original_ownership_remain_required(self):
        serial = self._serial()
        assert self._verify(serial, now=1300.0) == self.fingerprint
        for now in (1300.001, 999.0, float("nan"), float("inf")):
            with (
                self.subTest(now=now),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_freshness_boundary_and_original_ownership_remain_required"
                    ),
                ),
            ):
                self._verify(serial, now=now)
        for field, value in (
            ("instanceId", "54321"),
            ("ownershipSha256", "b" * 64),
            ("campaign", "foreign-campaign"),
            ("transport", "ssh-keyscan-only"),
            ("truncated", True),
            ("exitCode", 1),
            ("sha256", "0" * 64),
            ("retainedBytes", len(serial) - 1),
        ):
            with (
                self.subTest(field=field),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_freshness_boundary_and_original_ownership_remain_required"
                    ),
                ),
            ):
                self._verify(serial, receipt={**self._receipt(serial), field: value})

    def test_wire_algorithm_length_encoding_and_address_are_not_relaxed(self):
        fields = self.key.split()
        wire = base64.b64decode(fields[2], validate=True)
        for changed in (
            "192.0.2.8 " + " ".join(fields[1:]),
            fields[0] + " ssh-rsa " + fields[2],
            fields[0] + " ssh-ed25519 " + base64.b64encode(wire[:-1]).decode(),
            fields[0] + " ssh-ed25519 " + base64.b64encode(wire + b"x").decode(),
            self.key + " extra",
        ):
            with (
                self.subTest(changed=changed[:35]),
                pytest.raises(
                    ValueError,
                    match=_refusal_regex(
                        "test_wire_algorithm_length_encoding_and_address_are_not_relaxed"
                    ),
                ),
            ):
                self._verify(key=changed)

    def test_new_receipt_names_mapping_without_claiming_live_access(self):
        serial = self._serial()
        with tempfile.TemporaryDirectory() as directory:
            artifact = candidate.write_pin(
                directory,
                self.expected,
                self._receipt(serial),
                serial,
                self.key,
                now=1002.0,
            )
            receipt = json.loads((artifact / "receipt.private.json").read_text())
            assert receipt["version"] == "gcp-host-trust-consistency-v1"
            assert (
                receipt["evidenceFormat"] == "cloud-init-24.4-keygen-ed25519-sha256-v1"
            )
            assert not receipt["liveAccessVerified"]
            assert not receipt["replacesExistingPin"]
            assert not receipt["qualifiesRelease"]
            assert (artifact / "known-hosts.private").read_text() == self.key + "\n"
