"""Host-key consistency mapping. No SSH, cloud calls, or existing pin replacement.

The caller must supply a serial receipt from independently verified original-VM
capture. This module checks that receipt's consistency; it cannot authenticate a
caller-invented receipt or establish live guest access.
"""

# The installed reader binds this standalone executable to one admitted source.
# pylint: disable=too-many-lines
import base64
import binascii
import datetime
import hashlib
import ipaddress
import json
import math
import os
import re
import stat
import sys
import time
import traceback
from collections.abc import Mapping
from pathlib import Path
from typing import cast
from uuid import uuid4

VERSION = "gcp-host-trust-consistency-v1"
UINT64_MAX = 18446744073709551615
FRESHNESS = 300
KNOWN_HOSTS_LINE_LIMIT = 32768
KNOWN_HOSTS_FIELDS = 3
ED25519_PUBLIC_BYTES = 32
ECDSA_POINT_BYTES = 65
ECDSA_UNCOMPRESSED_POINT = 4
SHA256_BYTES = 32
LIMIT = 4 * 1024 * 1024
ALGORITHMS = {
    "ssh-ed25519": "ED25519",
    "ssh-rsa": "RSA",
    "ecdsa-sha2-nistp256": "ECDSA",
}
ANSI = re.compile(rb"\x1b\[[0-?]*[ -/]*[@-~]")
BEGIN = "-----BEGIN SSH HOST KEY FINGERPRINTS-----"
END = "-----END SSH HOST KEY FINGERPRINTS-----"
KEYS_BEGIN = "-----BEGIN SSH HOST KEY KEYS-----"
KEYS_END = "-----END SSH HOST KEY KEYS-----"
HOST_KEY_SEPARATOR = "#" * 61
GENERATION_START = "Generating public/private ed25519 key pair."
GENERATION_ROWS = 17
GENERATION_RANDOMART_START = 6
GENERATION_MIRROR_PAIR = 2
GENERATION_FORMAT = "cloud-init-24.4-keygen-ed25519-sha256-v1"
NOBLE_SPLIT_JOURNAL_VERSION = "26.2-0ubuntu1~24.04.3"
NOBLE_CLOUD_INIT_VERSIONS = ("26.2-0ubuntu1~24.04.2", NOBLE_SPLIT_JOURNAL_VERSION)
NOBLE_JOURNAL_INTERLEAVED_ROW_LIMIT = 128
NOBLE_CONSOLE_LOGIN_MIRROR_ROW_LIMIT = 256
GENERATION_IDENTITY_MARKERS = (
    GENERATION_START,
    "ssh_host_ed25519_key",
    "[ED25519 256]",
)
NOBLE_GENERATION_FORMAT = "cloud-init-26.2-keygen-ed25519-sha256-v1"
NOBLE_GENERATION_MARKER = (
    r"(?:" + "|".join(map(re.escape, NOBLE_CLOUD_INIT_VERSIONS)) + r")(?=\s)"
)
SYSTEMD_COLORS = re.compile(r"\x1b\[[0-9;]*m")
SYSTEMD_STATUS = re.compile(
    r"(?:\[  OK  \] (?:Reached target|Started|Finished|Listening on) | {9}Starting )"
    r"(?:[A-Za-z0-9_.@:-]+\.(?:service|target|socket)(?: - [ -~]+(?:…[ -~]+)?| …[ -~]+)"
    r"|[A-Za-z0-9_.@:-]+…[A-Za-z0-9][ -~]*)\r\r"
)
LEGACY_FORMAT = "cloud-init-host-fingerprints-sha256-v1"
COMPANION_FORMAT = "cloud-init-host-public-keys-sha256-v1"
FINGERPRINT_CLAIM = re.compile(
    r"\b[0-9]{1,5}[ \t]SHA256:|SHA256:[^\r\n]{0,320} \([A-Za-z0-9-]{1,16}\)"
)
FINGERPRINT_ROW = re.compile(
    r"[1-9][0-9]{1,4} (?P<fingerprint>SHA256:[A-Za-z0-9+/]{43}) "
    r"(?P<comment>root@[A-Za-z0-9.-]{1,253}) \((?P<algorithm>ED25519|RSA|ECDSA)\)"
)
GENERATION_ENVELOPE = re.compile(
    r"\[ *(?P<uptime>[0-9]+(?:\.[0-9]+)?)\] cloud-init\["
    r"(?P<pid>[1-9][0-9]{0,9})\]: (?P<payload>[^\x00-\x1f\x7f]*)\r?"
)
JOURNAL_TIMESTAMP_PREFIX = (
    r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}"
)
JOURNAL_TIMESTAMP = rf"(?P<stamp>{JOURNAL_TIMESTAMP_PREFIX}\+00:00)"
NOBLE_JOURNAL_TIMESTAMP_FRAGMENT = re.compile(JOURNAL_TIMESTAMP_PREFIX)
NOBLE_RANDOMART_SOCKET_COLLISION = (
    "|1]: Listening on iscsid.socket - Open-iSCSI iscsid Socket."
)
JOURNAL_HEADER = JOURNAL_TIMESTAMP + r" (?P<hostname>[A-Za-z0-9.-]{1,253}) "
NOBLE_AUTHORIZED_KEYS_INTERRUPTION = re.compile(
    JOURNAL_TIMESTAMP
    + r"ci-info: \+{31}Authorized keys from /home/ubuntu/\.ssh/authorized_keys"
    + r" for user ubuntu\+{32}\r"
)
NOBLE_AUTHORIZED_KEYS_DIVIDER = re.compile(r"\+-{13}\+-{97}\+-{9}\+-{9}\+\r")
JOURNAL_PAYLOAD = r"(?P<payload>[^\x00-\x1f\x7f]*)\r?"
GENERATION_JOURNAL_ENVELOPE = re.compile(
    JOURNAL_HEADER + r"cloud-init\[(?P<pid>[1-9][0-9]{0,9})\]: " + JOURNAL_PAYLOAD
)
NOBLE_BOOT_JOURNAL_ENVELOPE = re.compile(
    JOURNAL_HEADER
    + r"(?:kernel|cloud-init\[(?P<pid>[1-9][0-9]{0,9})\]): "
    + JOURNAL_PAYLOAD
)
INLINE_SYSTEMD_STATUS = re.compile(r" {9}Starting |\[(?:\x1b\[[0-9;]*m)?  OK  ")
INIT_BANNER_CLAIM = re.compile(r"(?=.*Cloud-init v\.)(?=.*running 'init')")
INIT_BANNER = re.compile(
    r"Cloud-init v\. (?P<version>[A-Za-z0-9._+~-]+) running 'init' at "
    r"(?P<weekday>Mon|Tue|Wed|Thu|Fri|Sat|Sun), (?P<day>[0-9]{2}) "
    r"(?P<month>Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?P<year>[0-9]{4}) "
    r"(?P<hour>[0-9]{2}):(?P<minute>[0-9]{2}):(?P<second>[0-9]{2}) \+0000\. "
    r"Up (?P<uptime>[0-9]+(?:\.[0-9]+)?) seconds\."
)
NOBLE_GCE_COMPLETION = re.compile(
    r"Cloud-init v\. "
    + re.escape(NOBLE_SPLIT_JOURNAL_VERSION)
    + r" finished at (?P<stamp>(?P<weekday>Mon|Tue|Wed|Thu|Fri|Sat|Sun), "
    r"[0-9]{2} [A-Z][a-z]{2} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} \+0000)\. "
    r"Datasource DataSourceGCELocal\.  Up (?P<uptime>[0-9]+(?:\.[0-9]+)?) seconds"
)
RANDOMART_SYMBOLS = " .o+=*BOX@%&#/^SE"
EMPTY_RANDOMART_ROW = "|                 |"
NOBLE_JOURNAL_REPEAT_SUMMARY = re.compile(
    r"message repeated (?P<count>[1-9][0-9]?) times: \[ "
    + re.escape(EMPTY_RANDOMART_ROW)
    + r"\]"
)
SYSLOG_HEADER = re.compile(
    r"<14>(?P<month>Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) "
    r"(?P<day> [1-9]|[12][0-9]|3[01]) "
    r"(?P<clock>(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]) "
    r"cloud-init: (?P<payload>[^\x00-\x1f\x7f]*)\r?"
)
MONTH_DAYS = {
    "Jan": 31,
    "Feb": 29,
    "Mar": 31,
    "Apr": 30,
    "May": 31,
    "Jun": 30,
    "Jul": 31,
    "Aug": 31,
    "Sep": 30,
    "Oct": 31,
    "Nov": 30,
    "Dec": 31,
}


def digest(data: bytes) -> str:
    """Hash exact retained bytes without normalizing their framing."""
    return hashlib.sha256(data).hexdigest()


def key_fields(line: str, address: str) -> tuple[list[str], str]:
    """Validate a canonical address and complete SSH wire-key encoding."""
    if (
        not isinstance(line, str)
        or len(line) > KNOWN_HOSTS_LINE_LIMIT
        or re.search(r"[\x00-\x1f\x7f]", line)
    ):
        msg = "Malformed known-hosts line"
        raise ValueError(msg)
    fields = line.split()
    if (
        len(fields) != KNOWN_HOSTS_FIELDS
        or line != " ".join(fields)
        or fields[0] != address
        or fields[1] not in ALGORITHMS
    ):
        msg = "Foreign address or unsupported host key"
        raise ValueError(msg)
    try:
        raw = base64.b64decode(fields[2], validate=True)
    except (ValueError, binascii.Error) as exc:
        msg = "Malformed encoded host key"
        raise ValueError(msg) from exc
    if base64.b64encode(raw).decode() != fields[2]:
        msg = "Noncanonical encoded host key"
        raise ValueError(msg)
    offset = 0

    def wire_string() -> bytes:
        nonlocal offset
        if offset + 4 > len(raw):
            msg = "Incomplete SSH wire key"
            raise ValueError(msg)
        size = int.from_bytes(raw[offset : offset + 4], "big")
        offset += 4
        if size < 1 or offset + size > len(raw):
            msg = "Invalid SSH wire key field"
            raise ValueError(msg)
        value = raw[offset : offset + size]
        offset += size
        return value

    if wire_string() != fields[1].encode():
        msg = "Host algorithm differs from wire key"
        raise ValueError(msg)
    if fields[1] == "ssh-ed25519":
        if len(wire_string()) != ED25519_PUBLIC_BYTES:
            msg = "Invalid Ed25519 key size"
            raise ValueError(msg)
    elif fields[1] == "ecdsa-sha2-nistp256":
        if wire_string() != b"nistp256":
            msg = "Wrong ECDSA curve"
            raise ValueError(msg)
        point = wire_string()
        if len(point) != ECDSA_POINT_BYTES or point[0] != ECDSA_UNCOMPRESSED_POINT:
            msg = "Invalid ECDSA point encoding"
            raise ValueError(msg)
    else:
        for number in (wire_string(), wire_string()):
            if number[0] & 0x80 or int.from_bytes(number, "big") == 0:
                msg = "Invalid RSA public integer"
                raise ValueError(msg)
            if len(number) > 1 and number[0] == 0 and not number[1] & 0x80:
                msg = "Noncanonical RSA public integer"
                raise ValueError(msg)
    if offset != len(raw):
        msg = "Trailing SSH wire key fields"
        raise ValueError(msg)
    fingerprint = "SHA256:" + base64.b64encode(
        hashlib.sha256(raw).digest()
    ).decode().rstrip("=")
    return fields, fingerprint


def normalize_syslog_section(text: str) -> str:
    """Normalize only cloud-init's documented user.info fingerprint section.

    The upstream helper uses logger -s -p user.info -t cloud-init. Serial output
    can therefore contain priority 14, a BSD timestamp and the cloud-init tag.
    This envelope is syntax, not independent proof of producer or capture time.
    Original-VM identity, raw bytes and freshness are verified by the caller.
    """
    lines = text.split("\n")
    start = next(index for index, line in enumerate(lines) if BEGIN in line)
    finish = next(index for index, line in enumerate(lines) if END in line)
    first = SYSLOG_HEADER.fullmatch(lines[start])
    if first is None or first["payload"] != BEGIN:
        return text
    if start >= finish:
        msg = "Unordered cloud-init fingerprint section"
        raise ValueError(msg)
    for index in range(start, finish + 1):
        row = SYSLOG_HEADER.fullmatch(lines[index])
        if row is None or int(row["day"]) > MONTH_DAYS[row["month"]]:
            msg = "Unsupported cloud-init fingerprint envelope"
            raise ValueError(msg)
        lines[index] = row["payload"] + ("\r" if lines[index].endswith("\r") else "")
    return "\n".join(lines)


def _randomart(digest_bytes: bytes) -> tuple[str, ...]:
    """OpenSSH V_9_9_P2 randomart for a SHA256 Ed25519 wire-key digest."""
    if len(digest_bytes) != SHA256_BYTES:
        msg = "SHA256 digest required for randomart"
        raise ValueError(msg)
    field = [[0] * 17 for _ in range(9)]
    x, y = 8, 4
    last = len(RANDOMART_SYMBOLS) - 1
    for original_byte in digest_bytes:
        byte = original_byte
        for _ in range(4):
            x = min(16, max(0, x + (1 if byte & 1 else -1)))
            y = min(8, max(0, y + (1 if byte & 2 else -1)))
            field[y][x] = min(last - 2, field[y][x] + 1)
            byte >>= 2
    field[4][8] = last - 1
    field[y][x] = last
    return (
        "+--[ED25519 256]--+",
        *(
            "|" + "".join(RANDOMART_SYMBOLS[cell] for cell in row) + "|"
            for row in field
        ),
        "+----[SHA256]-----+",
    )


def _generation_row(line: str) -> tuple[float, str, str]:
    row = GENERATION_ENVELOPE.fullmatch(line)
    if row is None:
        msg = "Complete cloud-init generation envelope required"
        raise ValueError(msg)
    uptime = float(row["uptime"])
    if not math.isfinite(uptime):
        msg = "Finite guest uptime required"
        raise ValueError(msg)
    return uptime, row["pid"], row["payload"]


def _generation_origin(rows: list[str], start: int) -> tuple[float, str, str]:
    """Validate the original supported init producer and clock."""
    banners = [i for i, row in enumerate(rows) if INIT_BANNER_CLAIM.match(row)]
    if len(banners) != 1 or banners[0] >= start:
        msg = "Unique preceding cloud-init init producer required"
        raise ValueError(msg)
    banner_time, producer, payload = _generation_row(rows[banners[0]])
    banner = INIT_BANNER.fullmatch(payload)
    if banner is None or (
        banner["version"] not in NOBLE_CLOUD_INIT_VERSIONS
        and not re.fullmatch(
            r"24\.4(?:-[A-Za-z0-9][A-Za-z0-9._+-]*)?", banner["version"]
        )
    ):
        msg = "Unqualified cloud-init generation version or init banner"
        raise ValueError(msg)
    stamp = datetime.datetime(
        int(banner["year"]),
        tuple(MONTH_DAYS).index(banner["month"]) + 1,
        int(banner["day"]),
        int(banner["hour"]),
        int(banner["minute"]),
        int(banner["second"]),
        tzinfo=datetime.UTC,
    )
    if ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")[stamp.weekday()] != banner[
        "weekday"
    ]:
        msg = "Inconsistent cloud-init init calendar"
        raise ValueError(msg)
    declared_uptime = float(banner["uptime"])
    if not math.isfinite(declared_uptime) or declared_uptime > banner_time:
        msg = "Inconsistent cloud-init init uptime"
        raise ValueError(msg)
    return banner_time, producer, banner["version"]


def _generation_frame(
    rows: list[str], start: int, producer: str, banner_time: float, version: str
) -> tuple[list[str], list[float], set[int]]:
    """Retain all generation rows with their original producer and ordered uptime."""
    block: list[str] = []
    times: list[float] = []
    indices: set[int] = set()
    previous = banner_time
    for index in range(start, len(rows) - 1):
        raw = rows[index]
        if version in NOBLE_CLOUD_INIT_VERSIONS and SYSTEMD_STATUS.fullmatch(
            SYSTEMD_COLORS.sub("", raw)
        ):
            continue
        uptime, pid, payload = _generation_row(raw)
        if pid != producer or uptime < previous:
            msg = "Changed cloud-init producer or regressed guest uptime"
            raise ValueError(msg)
        previous = uptime
        times.append(uptime)
        block.append(payload)
        indices.add(index)
        if len(block) == GENERATION_ROWS:
            return block, times, indices
    msg = "Truncated Ed25519 generation block"
    raise ValueError(msg)


def _host_key_listing(
    rows: list[str], start: int, hostname: str
) -> tuple[dict[str, str], int]:
    """Require one canonical public key per default cloud-init host algorithm."""
    finish = start + len(ALGORITHMS) + 1
    msg = "Incomplete or changed host fingerprint companion listing"
    if (
        finish + 1 >= len(rows)
        or rows[start].removesuffix("\r") != KEYS_BEGIN
        or rows[finish].removesuffix("\r") != KEYS_END
    ):
        raise ValueError(msg)
    fingerprints: dict[str, str] = {}
    for line in rows[start + 1 : finish]:
        fields = line.removesuffix("\r").split(" ")
        if (
            len(fields) != KNOWN_HOSTS_FIELDS
            or fields[2] != f"root@{hostname}"
            or fields[0] not in ALGORITHMS
        ):
            raise ValueError(msg)
        algorithm = ALGORITHMS[fields[0]]
        if algorithm in fingerprints:
            raise ValueError(msg)
        _, fingerprints[algorithm] = key_fields(
            f"{hostname} {fields[0]} {fields[1]}", hostname
        )
    return fingerprints, finish + 1


def _check_noble_printout_timestamps(rows: list[str], hostname: str) -> None:
    """Check ordered syslog rows within one second, including at midnight."""
    message = "Incomplete or changed host-key sections in mirrored generation"
    previous = first = None
    for index, row in enumerate(rows):
        header = SYSLOG_HEADER.fullmatch(row)
        if header is None or int(header["day"]) > MONTH_DAYS[header["month"]]:
            raise ValueError(message)
        month = tuple(MONTH_DAYS).index(header["month"]) + 1
        # Syslog omits the year. A leap year preserves every possible date.
        year = 2001 if first and first.month == len(MONTH_DAYS) and month == 1 else 2000
        hour, minute, second = map(int, header["clock"].split(":"))
        stamp = datetime.datetime(
            year, month, int(header["day"]), hour, minute, second, tzinfo=datetime.UTC
        )
        if first is None:
            first = stamp
        if (previous is not None and stamp < previous) or (
            stamp - first > datetime.timedelta(seconds=1)
        ):
            raise ValueError(message)
        previous = stamp
        if index == len(rows) - 1 and header["payload"] != HOST_KEY_SEPARATOR:
            raise ValueError(message)
        if index in range(2, 2 + len(ALGORITHMS)):
            fingerprint = FINGERPRINT_ROW.fullmatch(header["payload"])
            if fingerprint is None or fingerprint["comment"] != f"root@{hostname}":
                raise ValueError(message)


def _split_noble_mirror(
    rows: list[str],
    start: int,
    hostname: str,
    *,
    reattach: bool = True,
    validate_printout_timestamps: bool = False,
) -> int:
    """Validate the final host-key printout and locate the next serial row."""
    keys_start = start + len(ALGORITHMS) + 4
    prefix, priority, separator = rows[start].partition("<14>")
    header = SYSLOG_HEADER.fullmatch(priority + separator)
    message = "Incomplete or changed host-key sections in mirrored generation"
    if (
        keys_start >= len(rows)
        or header is None
        or header["payload"] != HOST_KEY_SEPARATOR
    ):
        raise ValueError(message)
    if validate_printout_timestamps:
        _check_noble_printout_timestamps(
            [priority + separator, *rows[start + 1 : keys_start]], hostname
        )
    elif rows[keys_start - 1] != priority + separator:
        raise ValueError(message)
    fingerprints, following = _host_key_listing(rows, keys_start, hostname)
    if reattach and following + GENERATION_ROWS > len(rows):
        raise ValueError(message)
    reported = _legacy_fingerprints("\n".join(rows[start + 1 : keys_start - 1]))
    if reported != fingerprints:
        raise ValueError(message)
    if reattach:
        rows[following] = prefix + rows[following]
    return following


def _noble_boot_journal_row(
    rows: list[str], index: int
) -> tuple[re.Match[str] | None, int]:
    """Recover a journal line split by one complete console status."""
    raw = rows[index]
    if row := NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(raw):
        return row, index + 1
    if index + 1 >= len(rows):
        return None, index + 1
    for start in INLINE_SYSTEMD_STATUS.finditer(raw):
        position = start.start()
        status = SYSTEMD_COLORS.sub("", raw[position:])
        if (
            position
            and SYSTEMD_STATUS.fullmatch(status)
            and not any(marker in status for marker in GENERATION_IDENTITY_MARKERS)
            and not INIT_BANNER_CLAIM.match(status)
        ):
            row = NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(
                raw[:position] + rows[index + 1]
            )
            if row is not None:
                return row, index + 2
    return None, index + 1


def _noble_console_login_frame_end(
    rows: list[str], index: int, hostname: str
) -> int | None:
    """Locate the end of a same-host kernel row interrupted by the ttyS0 login."""
    if index + 3 >= len(rows) or not rows[index].endswith("\r\r"):
        return None
    prompt = hostname + " login: "
    if (
        rows[index + 2] != "\r"
        or not rows[index + 3].startswith(prompt)
        or not re.fullmatch(
            rf"Ubuntu 24\.04\.[0-9]+ LTS {re.escape(hostname)}"
            r"\.c\.[a-z][a-z0-9-]{4,28}[a-z0-9]\.internal ttyS0\r",
            rows[index + 1],
        )
    ):
        return None
    continuation = rows[index + 3].removeprefix(prompt)
    if not continuation.endswith("\r") or len(continuation) == 1:
        return None
    restored = rows[index][:-2] + continuation
    journal = NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(restored)
    if journal is None or journal["hostname"] != hostname or journal["pid"] is not None:
        return None
    return index + 4


def _noble_authorized_keys_row(
    rows: list[str], index: int, expected_payload: str
) -> tuple[re.Match[str] | None, int] | None:
    """Join the original randomart row across the supported console printouts."""
    if not expected_payload.startswith("|") or index + 1 >= len(rows):
        return None
    heading = NOBLE_AUTHORIZED_KEYS_INTERRUPTION.fullmatch(rows[index])
    if heading is not None:
        prefix = heading["stamp"]
    else:
        prefix, marker, divider = rows[index].partition("ci-info: ")
        if not marker or NOBLE_AUTHORIZED_KEYS_DIVIDER.fullmatch(divider) is None:
            return None
    row = GENERATION_JOURNAL_ENVELOPE.fullmatch(prefix + rows[index + 1])
    if row is not None and row["payload"] != expected_payload:
        row = None
    return row, index + 2


def _noble_mirror_journal_row(
    rows: list[str],
    index: int,
    hostname: str,
    expected_payload: str,
    *,
    starts_randomart: bool,
) -> tuple[re.Match[str] | None, int, bool]:
    """Read one mirrored row, retaining whether it carries the final printout."""
    authorized = _noble_authorized_keys_row(rows, index, expected_payload)
    if authorized is not None:
        return *authorized, False
    prefix, separator, _ = rows[index].partition("<14>")
    if (
        separator
        and starts_randomart
        and NOBLE_JOURNAL_TIMESTAMP_FRAGMENT.fullmatch(prefix)
    ):
        following = _split_noble_mirror(
            rows, index, hostname, reattach=False, validate_printout_timestamps=True
        )
        restored = GENERATION_JOURNAL_ENVELOPE.fullmatch(prefix + rows[following])
        return restored, following + 1, True
    journal = NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(prefix) if separator else None
    if journal is None or journal["hostname"] != hostname:
        return *_noble_boot_journal_row(rows, index), False
    if journal["pid"] is None:
        following = _split_noble_mirror(rows, index, hostname, reattach=False)
        suffix = rows[following]
        if NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(suffix) is None:
            journal = NOBLE_BOOT_JOURNAL_ENVELOPE.fullmatch(prefix + suffix)
            following += 1
        return journal, following, False
    fragment = journal["payload"]
    if (
        fragment
        and len(fragment) < len(expected_payload)
        and expected_payload.startswith(fragment)
    ):
        following = _split_noble_mirror(
            rows, index, hostname, reattach=False, validate_printout_timestamps=True
        )
        return (
            GENERATION_JOURNAL_ENVELOPE.fullmatch(prefix + rows[following]),
            following + 1,
            False,
        )
    return *_noble_boot_journal_row(rows, index), False


def _checked_mirror_timestamp(
    row: re.Match[str] | None,
    hostname: str,
    producer: str,
    payload: str,
    previous: datetime.datetime | None,
) -> datetime.datetime:
    """Bind one mirror row to the kernel producer, payload, and prior timestamp."""
    if (
        row is None
        or row["hostname"] != hostname
        or row["pid"] != producer
        or row["payload"] != payload
    ):
        msg = "Foreign or changed mirrored cloud-init generation evidence"
        raise ValueError(msg)
    stamp = datetime.datetime.fromisoformat(row["stamp"])
    if previous is not None and stamp < previous:
        msg = "Regressed mirrored cloud-init generation timestamp"
        raise ValueError(msg)
    return stamp


def _checked_mirrored_generation_row(
    row: re.Match[str] | None,
    block: list[str],
    position: int,
    hostname: str,
    producer: str,
    previous: datetime.datetime | None,
) -> tuple[datetime.datetime, int]:
    """Check one mirror row, including summaries of repeated blank rows."""
    if (
        row is None
        or (repeat := NOBLE_JOURNAL_REPEAT_SUMMARY.fullmatch(row["payload"])) is None
    ):
        return _checked_mirror_timestamp(
            row, hostname, producer, block[position], previous
        ), 0
    copies = int(repeat["count"])
    if not position or block[position - 1 : position + copies] != [
        EMPTY_RANDOMART_ROW
    ] * (copies + 1):
        msg = "Changed mirrored cloud-init generation repeat summary"
        raise ValueError(msg)
    return _checked_mirror_timestamp(
        row, hostname, producer, row["payload"], previous
    ), copies - 1


def _reject_later_noble_key_claims(rows: list[str], producer: str) -> None:
    """Refuse any further key evidence after the displaced journal display."""
    text = ANSI.sub(b"", "\n".join(rows).encode()).decode()
    if (
        any(
            marker in text
            for marker in ("SSH HOST KEY", "SHA256:", *GENERATION_IDENTITY_MARKERS)
        )
        or re.search(r"\b(?:ssh|ecdsa-sha2)-[a-z0-9-]+[ \t]+[A-Za-z0-9+/=]", text)
        or any(
            line.startswith(("|", "+----[SHA256]"))
            or (
                (row := GENERATION_JOURNAL_ENVELOPE.fullmatch(line))
                and row["pid"] == producer
            )
            for line in text.split("\n")
        )
    ):
        msg = "Additional host key evidence after interrupted mirrored generation"
        raise ValueError(msg)


def _split_journal_mirror_indices(
    rows: list[str],
    mirror: int,
    banner_echo: list[int],
    hostname: str,
    producer: str,
    init_payload: str,
    block: list[str],
) -> set[int]:
    """Join the complete .3 mirror across bounded console and kernel output."""
    removed: set[int] = set()
    previous = None
    if banner_echo:
        index = banner_echo[0]
        if GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[index]) is None:
            index -= 1
        row, following = _noble_boot_journal_row(rows, index)
        if following != banner_echo[0] + 1:
            msg = "Changed mirrored cloud-init init banner boundary"
            raise ValueError(msg)
        previous = _checked_mirror_timestamp(
            row, hostname, producer, init_payload, None
        )
        removed.update(range(index, following))
    end = min(
        len(rows), mirror + GENERATION_ROWS + NOBLE_CONSOLE_LOGIN_MIRROR_ROW_LIMIT
    )
    index = mirror
    repeats_left = 0
    login_end = None
    matched_host_key_printout = False
    for position, expected_payload in enumerate(block):
        if repeats_left:
            repeats_left -= 1
            continue
        while index < end:
            if (
                login_end is None
                and index + 4 <= end
                and (login_end := _noble_console_login_frame_end(rows, index, hostname))
                is not None
            ):
                index = login_end
                continue
            row, following, printout = _noble_mirror_journal_row(
                rows,
                index,
                hostname,
                expected_payload,
                starts_randomart=position == GENERATION_RANDOMART_START,
            )
            if following > end:
                msg = "Incomplete bounded mirrored cloud-init generation evidence"
                raise ValueError(msg)
            if (
                matched_host_key_printout
                and position == GENERATION_ROWS - 2
                and expected_payload.startswith("|")
                and row is not None
                and row["payload"] == NOBLE_RANDOMART_SOCKET_COLLISION
            ):
                if (
                    login_end is None
                    and following
                    > mirror + GENERATION_ROWS + NOBLE_JOURNAL_INTERLEAVED_ROW_LIMIT
                ):
                    msg = "Incomplete bounded mirrored cloud-init generation evidence"
                    raise ValueError(msg)
                # The canonical generation and final printout are complete.
                # This collision affects only the matched echo's display.
                _checked_mirror_timestamp(
                    row, hostname, producer, NOBLE_RANDOMART_SOCKET_COLLISION, previous
                )
                _reject_later_noble_key_claims(rows[following:], producer)
                return removed | {index}
            if SYSTEMD_STATUS.fullmatch(SYSTEMD_COLORS.sub("", rows[index])) or (
                row is not None and row["hostname"] == hostname and row["pid"] is None
            ):
                index = following
                continue
            previous, repeats_left = _checked_mirrored_generation_row(
                row, block, position, hostname, producer, previous
            )
            if printout:
                # Keep the final fingerprint and key printout in the serial
                # stream. Remove the two pieces of its verified journal row.
                removed.update((index, following - 1))
                matched_host_key_printout = True
            else:
                removed.update(range(index, following))
            index = following
            break
        else:
            msg = "Incomplete bounded mirrored cloud-init generation evidence"
            raise ValueError(msg)
    if (
        login_end is None
        and index > mirror + GENERATION_ROWS + NOBLE_JOURNAL_INTERLEAVED_ROW_LIMIT
    ):
        msg = "Incomplete bounded mirrored cloud-init generation evidence"
        raise ValueError(msg)
    return removed


def _late_journal_echo_indices(
    rows: list[str],
    echo: int,
    hostname: str,
    producer: str,
    init_payload: str,
    randomart: list[str],
) -> set[int]:
    """Match an init-only echo or one complete echoed randomart section."""
    end = min(len(rows), echo + NOBLE_JOURNAL_INTERLEAVED_ROW_LIMIT)
    starts = [
        index
        for index in range(echo + 1, end)
        if (row := GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[index])) is not None
        and row["payload"] == randomart[0]
    ]
    if not starts:
        _checked_mirror_timestamp(
            GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[echo]),
            hostname,
            producer,
            init_payload,
            None,
        )
        return {echo}
    if len(starts) != 1:
        msg = "Ambiguous mirrored cloud-init generation suffix"
        raise ValueError(msg)
    return _split_journal_mirror_indices(
        rows, starts[0], [echo], hostname, producer, init_payload, randomart
    )


def _without_noble_late_init_echo(
    rows: list[str], hostname: str, generation: int
) -> list[str]:
    """Check the complete original generation before consuming any journal echo."""
    banners = [index for index, row in enumerate(rows) if INIT_BANNER_CLAIM.match(row)]
    if (
        len(banners) != GENERATION_MIRROR_PAIR
        or not banners[0] < generation < banners[1]
    ):
        return rows
    echo = banners[1]
    if GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[echo]) is None:
        return rows
    uptime, producer, payload = _generation_row(rows[banners[0]])
    banner = INIT_BANNER.fullmatch(payload)
    if banner is None or banner["version"] != NOBLE_SPLIT_JOURNAL_VERSION:
        return rows
    block, _, frame = _generation_frame(
        rows, generation, producer, uptime, NOBLE_SPLIT_JOURNAL_VERSION
    )
    if max(frame) >= echo:
        msg = "Overlapping original generation and mirrored cloud-init init evidence"
        raise ValueError(msg)
    removed = _late_journal_echo_indices(
        rows, echo, hostname, producer, payload, block[5:]
    )
    return [row for index, row in enumerate(rows) if index not in removed]


def _noble_completion_split(
    rows: list[str], opening: int, hostname: str
) -> tuple[list[str], str, float] | None:
    """Recover the opening journal row interrupted by the Noble GCE completion."""
    prefix, bracket, tail = rows[opening - 1].partition("[")
    console = bracket + tail
    if not prefix or not console.endswith("\r") or not rows[opening].endswith("\r"):
        return None
    row = GENERATION_ENVELOPE.fullmatch(console)
    restored = prefix + rows[opening]
    mirror = GENERATION_JOURNAL_ENVELOPE.fullmatch(restored)
    if row is None or mirror is None:
        return None
    banner = NOBLE_GCE_COMPLETION.fullmatch(row["payload"])
    if (
        banner is None
        or mirror["hostname"] != hostname
        or mirror["payload"] != GENERATION_START
        or row["pid"] == mirror["pid"]
    ):
        return None
    try:
        finished = datetime.datetime.strptime(
            banner["stamp"], "%a, %d %b %Y %H:%M:%S %z"
        )
        logged = datetime.datetime.fromisoformat(mirror["stamp"])
    except ValueError:
        return None
    uptime = float(row["uptime"])
    if (
        not math.isfinite(uptime)
        or not 0 <= float(banner["uptime"]) <= uptime
        or finished < logged.replace(microsecond=0)
        or ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")[finished.weekday()]
        != banner["weekday"]
    ):
        return None
    recovered = list(rows)
    recovered[opening - 1], recovered[opening] = console, restored
    return recovered, row["pid"], uptime


def _contiguous_noble_mirror_indices(
    rows: list[str],
    mirror: int,
    banner_echo: list[int],
    hostname: str,
    producer: str,
    payloads: list[str],
) -> set[int]:
    """Require the contiguous journal copy used by the earlier supported image."""
    tail = mirror + 1
    if GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[tail]) is None:
        tail = _split_noble_mirror(rows, tail, hostname)
    indices = [*banner_echo, mirror, *range(tail, tail + GENERATION_ROWS - 1)]
    previous: datetime.datetime | None = None
    for index, payload in zip(indices, payloads, strict=True):
        previous = _checked_mirror_timestamp(
            GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[index]),
            hostname,
            producer,
            payload,
            previous,
        )
    return set(indices)


def _preceding_noble_ecdsa_art_tail(
    rows: list[str], original: int, hostname: str, uptime: float, producer: str
) -> list[str]:
    """Verify the preceding ECDSA randomart and return its visible tail."""
    msg = "Incomplete or changed overwritten cloud-init generation evidence"
    ecdsa_start = "Generating public/private ecdsa key pair."
    starts = [
        index
        for index in range(
            max(0, original - NOBLE_JOURNAL_INTERLEAVED_ROW_LIMIT), original
        )
        if (kernel := GENERATION_ENVELOPE.fullmatch(rows[index])) is not None
        and kernel["pid"] == producer
        and kernel["payload"] == ecdsa_start
    ]
    if len(starts) != 1:
        raise ValueError(msg)
    ecdsa, _, indices = _generation_frame(
        rows, starts[0], producer, uptime, NOBLE_SPLIT_JOURNAL_VERSION
    )
    fingerprint = re.fullmatch(
        r"SHA256:([A-Za-z0-9+/]{43}) " + re.escape(f"root@{hostname}"), ecdsa[4]
    )
    if (
        max(indices) + 1 != original
        or ecdsa[GENERATION_RANDOMART_START] != "+---[ECDSA 256]---+"
        or fingerprint is None
    ):
        raise ValueError(msg)
    digest_bytes = base64.b64decode(fingerprint[1] + "=", validate=True)
    if tuple(ecdsa[GENERATION_RANDOMART_START + 1 :]) != _randomart(digest_bytes)[1:]:
        raise ValueError(msg)

    return ecdsa[GENERATION_RANDOMART_START + 2 :]


def _noble_ipv6_overwritten_init_rows(
    rows: list[str],
    original: int,
    mirror: int,
    echo: int,
    hostname: str,
    init: tuple[float, str, str],
) -> set[int]:
    """Require the exact console overwrite and a repeat of the preceding ECDSA art."""
    uptime, producer, init_payload = init
    border = "+" * 19
    overwritten = (
        init_payload.rsplit(" Up ", 1)[0]
        + f"init[{producer}]: ci-info: {border}Route IPv6 info{border}"
    )
    row = GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[echo])
    if row is None or row["payload"] != overwritten:
        return set()
    previous = _checked_mirror_timestamp(row, hostname, producer, overwritten, None)

    msg = "Incomplete or changed overwritten cloud-init generation evidence"
    tail = _preceding_noble_ecdsa_art_tail(rows, original, hostname, uptime, producer)
    # The two console writes overwrite the banner suffix and the first art row.
    # The next row retains the network table prefix and the second art row.
    if mirror - echo != len(tail) + 1:
        raise ValueError(msg)
    tail[0] = (
        "ci-info: +-------+-------------+---------+-----------+--"
        f"cloud-init[{producer}]: {tail[0]}"
    )
    for index, payload in zip(range(echo + 1, mirror), tail, strict=True):
        previous = _checked_mirror_timestamp(
            GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[index]),
            hostname,
            producer,
            payload,
            previous,
        )
    _checked_mirror_timestamp(
        GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[mirror]),
        hostname,
        producer,
        GENERATION_START,
        previous,
    )
    return set(range(echo, mirror))


def _without_noble_generation_mirror(rows: list[str], hostname: str) -> list[str]:
    """Validate Noble journal echoes before removing them from the serial stream."""
    starts = [index for index, row in enumerate(rows) if GENERATION_START in row]
    if len(starts) == 1:
        return _without_noble_late_init_echo(rows, hostname, starts[0])
    if len(starts) != GENERATION_MIRROR_PAIR:
        return rows
    original, mirror = starts
    split = None
    if GENERATION_JOURNAL_ENVELOPE.fullmatch(rows[mirror]) is None:
        split = _noble_completion_split(rows, mirror, hostname)
        if split is None:
            return rows
    banners = [i for i, row in enumerate(rows) if INIT_BANNER_CLAIM.match(row)]
    banner_echo = banners[1:]
    if (
        len(banners) not in (1, GENERATION_MIRROR_PAIR)
        or not banners[0] < original < mirror
        or (banner_echo and not original < banner_echo[0] < mirror)
        or mirror + GENERATION_ROWS >= len(rows)
    ):
        msg = "Incomplete or unordered mirrored cloud-init generation evidence"
        raise ValueError(msg)
    uptime, producer, init_payload = _generation_row(rows[banners[0]])
    banner = INIT_BANNER.fullmatch(init_payload)
    if banner is None or banner["version"] not in NOBLE_CLOUD_INIT_VERSIONS:
        msg = "Unqualified mirrored cloud-init generation producer"
        raise ValueError(msg)
    block, times, indices = _generation_frame(
        rows, original, producer, uptime, banner["version"]
    )
    if split is not None:
        rows, finisher, completion_uptime = split
        if (
            banner["version"] != NOBLE_SPLIT_JOURNAL_VERSION
            or finisher == producer
            or completion_uptime < times[-1]
            or max(indices) >= mirror - 1
        ):
            msg = "Foreign or unordered Noble completion in mirrored generation"
            raise ValueError(msg)
    if max(indices) >= (banner_echo[0] if banner_echo else mirror):
        msg = "Overlapping original and mirrored cloud-init generation evidence"
        raise ValueError(msg)
    if banner["version"] == NOBLE_SPLIT_JOURNAL_VERSION:
        overwritten = (
            _noble_ipv6_overwritten_init_rows(
                rows,
                original,
                mirror,
                banner_echo[0],
                hostname,
                (uptime, producer, init_payload),
            )
            if banner_echo and split is None
            else set()
        )
        removed = overwritten | _split_journal_mirror_indices(
            rows,
            mirror,
            [] if overwritten else banner_echo,
            hostname,
            producer,
            init_payload,
            block,
        )
    else:
        removed = _contiguous_noble_mirror_indices(
            rows,
            mirror,
            banner_echo,
            hostname,
            producer,
            [init_payload, *block] if banner_echo else block,
        )
    return [row for index, row in enumerate(rows) if index not in removed]


def _keygen_block(
    raw_text: str, *, hostname: str | None = None, require_host_comment: bool = False
) -> tuple[str, tuple[str, ...], dict[str, object]]:
    """Parse documented generation evidence without claiming wire-key trust.

    Keep raw producer framing through validation. A fingerprint and its
    randomart are related representations, not independent authentication.
    Only verify_pin joins them to an independently captured original wire key.
    """
    if not isinstance(raw_text, str) or not 0 < len(raw_text) <= LIMIT:
        msg = "Bounded original generation text required"
        raise ValueError(msg)
    rows = raw_text.split("\n")
    if hostname is not None:
        rows = _without_noble_generation_mirror(rows, hostname)
    starts = [index for index, row in enumerate(rows) if GENERATION_START in row]
    if len(starts) != 1:
        msg = "Unique complete Ed25519 generation block required"
        raise ValueError(msg)
    start = starts[0]
    if start + GENERATION_ROWS >= len(rows):
        msg = "Truncated Ed25519 generation block"
        raise ValueError(msg)
    banner_time, producer, version = _generation_origin(rows, start)
    block, times, indices = _generation_frame(
        rows, start, producer, banner_time, version
    )
    required = {
        0: GENERATION_START,
        1: "Your identification has been saved in /etc/ssh/ssh_host_ed25519_key",
        2: "Your public key has been saved in /etc/ssh/ssh_host_ed25519_key.pub",
        3: "The key fingerprint is:",
        5: "The key's randomart image is:",
    }
    if any(block[index] != value for index, value in required.items()):
        msg = "Incomplete generation output or foreign host-key paths"
        raise ValueError(msg)
    if any(
        any(marker in row for marker in GENERATION_IDENTITY_MARKERS)
        for index, row in enumerate(rows)
        if index not in indices
    ):
        msg = "Duplicate or dangling Ed25519 generation evidence"
        raise ValueError(msg)
    fingerprint_row = re.fullmatch(
        r"(?P<fingerprint>SHA256:[A-Za-z0-9+/]{43}) "
        r"[A-Za-z0-9._-]{1,64}@[A-Za-z0-9._-]{1,253}",
        block[4],
    )
    if fingerprint_row is None or (
        require_host_comment
        and block[4] != f"{fingerprint_row['fingerprint']} root@{hostname}"
    ):
        msg = "Malformed generation fingerprint row"
        raise ValueError(msg)
    fingerprint = fingerprint_row["fingerprint"]
    fingerprint_digest = base64.b64decode(fingerprint[7:] + "=", validate=True)
    if base64.b64encode(fingerprint_digest).decode().rstrip("=") != fingerprint[7:]:
        msg = "Noncanonical generation fingerprint"
        raise ValueError(msg)
    randomart = tuple(block[GENERATION_RANDOMART_START:])
    if randomart != _randomart(fingerprint_digest):
        msg = "Malformed or mismatched SHA256 Ed25519 randomart"
        raise ValueError(msg)
    return (
        fingerprint,
        randomart,
        {
            "evidenceFormat": (
                NOBLE_GENERATION_FORMAT
                if version in NOBLE_CLOUD_INIT_VERSIONS
                else GENERATION_FORMAT
            ),
            "cloudInitVersion": version,
            "cloudInitProducerPid": producer,
            "generationStartedAtGuestUptime": times[0],
            "generationFinishedAtGuestUptime": times[-1],
            "wireKeyMatched": False,
        },
    )


def _legacy_fingerprints(text: str) -> dict[str, str]:
    # Preserve the legacy final-section mapping and its documented envelopes.
    text = re.sub(r"(?m)^(?:\[\s*[0-9.]+\]\s+)?cloud-init\[[0-9]+\]:\s*", "", text)
    if text.count(BEGIN) != 1 or text.count(END) != 1:
        msg = "Unique host fingerprint section required"
        raise ValueError(msg)
    text = normalize_syslog_section(text)
    section = re.search(
        r"(?m)^" + re.escape(BEGIN) + r"\r?\n(.*?)^" + re.escape(END) + r"\r?$",
        text,
        re.DOTALL,
    )
    if not section:
        msg = "Unframed host fingerprint section"
        raise ValueError(msg)
    fingerprints = {}
    for line in section[1].splitlines():
        if not line.strip():
            continue
        row = re.fullmatch(
            r"\s*[1-9][0-9]{1,4}\s+(SHA256:[A-Za-z0-9+/]{43})\s+[^\x00-\x1f]{1,255}\s+\((ED25519|RSA|ECDSA)\)\s*",
            line,
        )
        if not row:
            msg = "Malformed host fingerprint row"
            raise ValueError(msg)
        if row[2] in fingerprints:
            msg = "Missing, changed or ambiguous host fingerprint"
            raise ValueError(msg)
        fingerprints[row[2]] = row[1]
    return fingerprints


def _standalone_key_listing_end(raw_text: str, normalized_text: str) -> bool:
    """Recognize the bare Noble console closer without any surviving key claims."""
    prefix, closer, _ = raw_text.partition(f"\n{KEYS_END}\r\n")
    if not closer or GENERATION_START not in prefix:
        return False
    rest = normalized_text.replace(KEYS_END, "", 1)
    return (
        "SSH HOST KEY" not in rest
        and HOST_KEY_SEPARATOR not in rest
        and FINGERPRINT_CLAIM.search(rest) is None
        and re.search(r"\b(?:ssh|ecdsa-sha2)-[a-z0-9-]+[ \t]+[A-Za-z0-9+/=]", rest)
        is None
    )


def _companion_fingerprints(
    raw_text: str, normalized_text: str, hostname: str
) -> dict[str, str]:
    """Validate the Noble console trailer with a missing opening fingerprint marker."""
    msg = "Incomplete or changed host fingerprint companion trailer"
    if any(
        normalized_text.count(marker) != 1 for marker in (END, KEYS_BEGIN, KEYS_END)
    ):
        raise ValueError(msg)
    rows = raw_text.split("\n")
    normalized_rows = normalized_text.split("\n")
    finish = next(index for index, row in enumerate(normalized_rows) if END in row)
    closing = SYSLOG_HEADER.fullmatch(rows[finish])
    if (
        closing is None
        or closing["payload"] != END
        or int(closing["day"]) > MONTH_DAYS[closing["month"]]
        or finish + 2 >= len(rows)
    ):
        raise ValueError(msg)
    prefix = rows[finish][: closing.start("payload")]
    if rows[finish + 1].removesuffix("\r") != prefix + HOST_KEY_SEPARATOR:
        raise ValueError(msg)

    claims = [
        index
        for index, row in enumerate(normalized_rows)
        if FINGERPRINT_CLAIM.search(row)
    ]
    first = finish - len(claims)
    if (
        not 1 <= len(claims) <= len(ALGORITHMS)
        or claims != list(range(first, finish))
        or normalized_rows[first - 1].startswith(prefix)
        or not any(GENERATION_START in row for row in rows[:first])
    ):
        raise ValueError(msg)
    listed, _ = _host_key_listing(rows, finish + 2, hostname)
    suffix = list(listed)[-len(claims) :]
    for index, algorithm in zip(claims, suffix, strict=True):
        row = rows[index]
        reported = FINGERPRINT_ROW.fullmatch(row[len(prefix) :].removesuffix("\r"))
        if (
            not row.startswith(prefix)
            or reported is None
            or reported["comment"] != f"root@{hostname}"
            or reported["algorithm"] != algorithm
            or listed[algorithm] != reported["fingerprint"]
        ):
            raise ValueError(msg)
    return listed


def _finite_timestamp(value: object) -> int | float:
    """Reject nonnumeric, nonfinite and unrepresentable capture clocks."""
    msg = "Finite capture timestamps required"
    if type(value) not in (float, int):
        raise ValueError(msg)
    number = cast("int | float", value)
    try:
        finite = math.isfinite(number)
    except OverflowError as exc:
        raise ValueError(msg) from exc
    if not finite:
        raise ValueError(msg)
    return number


def _original_context_address(
    expected: Mapping[str, object], receipt: Mapping[str, object]
) -> str:
    """Require matching original identities and a canonical IPv4 target."""
    if not isinstance(expected, dict) or not isinstance(receipt, dict):
        msg = "Original capture context required"
        raise TypeError(msg)
    for field in ("campaign", "nodeName"):
        value = expected.get(field)
        if not isinstance(value, str) or not re.fullmatch(
            r"[a-z][a-z0-9-]{2,100}", value
        ):
            msg = "Malformed original context"
            raise ValueError(msg)
    instance_id = expected.get("instanceId")
    if (
        not isinstance(instance_id, str)
        or not re.fullmatch(r"[1-9][0-9]{0,19}", instance_id)
        or int(instance_id) > UINT64_MAX
    ):
        msg = "Original numeric VM identity required"
        raise ValueError(msg)
    if not re.fullmatch(r"[0-9a-f]{64}", str(expected.get("ownershipSha256", ""))):
        msg = "Original ownership digest required"
        raise ValueError(msg)
    for field in ("campaign", "nodeName", "instanceId", "ownershipSha256"):
        if receipt.get(field) != expected[field]:
            msg = "Foreign or replaced original capture"
            raise ValueError(msg)
    address = expected.get("address")
    try:
        canonical_address = str(ipaddress.IPv4Address(address))
    except (ValueError, TypeError) as exc:
        msg = "Original IPv4 address required"
        raise ValueError(msg) from exc
    if canonical_address != address:
        msg = "Original IPv4 address required"
        raise ValueError(msg)
    if receipt.get("transport") != "gcp-original-bound-serial-port-1":
        msg = "Unsupported trust source"
        raise ValueError(msg)
    return canonical_address


def _original_serial_text(
    receipt: Mapping[str, object], serial: bytes, now: float
) -> str:
    """Validate complete bounded original serial bytes and their fixed freshness."""
    if (
        not isinstance(receipt.get("exitCode"), int)
        or isinstance(receipt.get("exitCode"), bool)
        or receipt["exitCode"] != 0
        or receipt.get("truncated") is not False
    ):
        msg = "Incomplete serial capture"
        raise ValueError(msg)
    now = _finite_timestamp(now)
    start = _finite_timestamp(receipt.get("startedAtEpoch"))
    finish = _finite_timestamp(receipt.get("finishedAtEpoch"))
    if not start <= finish <= now or not 0 <= now - start <= FRESHNESS:
        msg = "Stale, future or unordered serial capture"
        raise ValueError(msg)
    if not isinstance(serial, bytes) or not 0 < len(serial) <= LIMIT:
        msg = "Bounded original serial bytes required"
        raise ValueError(msg)
    if (
        not isinstance(receipt.get("retainedBytes"), int)
        or isinstance(receipt.get("retainedBytes"), bool)
        or receipt["retainedBytes"] != len(serial)
        or receipt.get("sha256") != digest(serial)
    ):
        msg = "Serial size or hash mismatch"
        raise ValueError(msg)
    try:
        raw_text = serial.decode("utf-8", errors="strict")
    except UnicodeError as exc:
        msg = "Malformed serial encoding"
        raise ValueError(msg) from exc
    if "\x00" in raw_text:
        msg = "Malformed serial framing"
        raise ValueError(msg)
    return raw_text


def _verified_pin(
    expected: Mapping[str, object],
    receipt: Mapping[str, object],
    serial: bytes,
    key_line: str,
    *,
    now: float,
) -> tuple[str, dict[str, object]]:
    address = _original_context_address(expected, receipt)
    raw_text = _original_serial_text(receipt, serial, now)
    fields, fingerprint = key_fields(key_line, address)
    legacy_text = ANSI.sub(b"", serial).decode("utf-8")
    hostname = str(expected["nodeName"])
    standalone_end = KEYS_END in legacy_text and _standalone_key_listing_end(
        raw_text, legacy_text
    )
    if (
        not standalone_end
        and BEGIN not in legacy_text
        and (KEYS_BEGIN in legacy_text or KEYS_END in legacy_text)
    ):
        listed = _companion_fingerprints(raw_text, legacy_text, hostname)
        generated, _, generation = _keygen_block(
            raw_text, hostname=hostname, require_host_comment=True
        )
        if (
            generation["cloudInitVersion"] != NOBLE_SPLIT_JOURNAL_VERSION
            or fields[1] != "ssh-ed25519"
            or generated != fingerprint
            or listed["ED25519"] != fingerprint
        ):
            msg = "Missing, changed or ambiguous companion Ed25519 host key"
            raise ValueError(msg)
        return fingerprint, {
            "evidenceFormat": COMPANION_FORMAT,
            "corroboratingGeneration": generation,
            "wireKeyMatched": True,
        }
    if BEGIN in legacy_text or END in legacy_text:
        # A fingerprint opening marker makes that section authoritative.
        final = _legacy_fingerprints(legacy_text)
        if final.get(ALGORITHMS[fields[1]]) != fingerprint:
            msg = "Missing, changed or ambiguous host fingerprint"
            raise ValueError(msg)
        metadata = {"evidenceFormat": LEGACY_FORMAT, "wireKeyMatched": True}
        qualified_banner = re.search(
            r"Cloud-init v\. (?:24\.4(?![0-9.])|" + NOBLE_GENERATION_MARKER + ")",
            raw_text,
        )
        ed25519_output = any(
            marker in raw_text
            for marker in (
                GENERATION_START,
                "ssh_host_ed25519_key",
                "[ED25519 256]",
            )
        )
        if qualified_banner and ed25519_output:
            generated, _, generation = _keygen_block(raw_text, hostname=hostname)
            if final.get("ED25519") != generated:
                msg = "Conflicting qualified generation and final fingerprints"
                raise ValueError(msg)
            metadata["corroboratingGeneration"] = generation
    else:
        generated, _, metadata = _keygen_block(
            raw_text, hostname=hostname, require_host_comment=standalone_end
        )
        if (
            fields[1] != "ssh-ed25519"
            or generated != fingerprint
            or (
                standalone_end
                and metadata["cloudInitVersion"] != NOBLE_SPLIT_JOURNAL_VERSION
            )
        ):
            msg = "Missing, changed or ambiguous original Ed25519 wire key"
            raise ValueError(msg)
        metadata["wireKeyMatched"] = True
    return fingerprint, metadata


def verify_pin(
    expected: Mapping[str, object],
    receipt: Mapping[str, object],
    serial: bytes,
    key_line: str,
    *,
    now: float,
) -> str:
    """Verify consistency of supplied serial evidence and an untrusted wire key."""
    return _verified_pin(expected, receipt, serial, key_line, now=now)[0]


def write_pin(
    root: str | Path,
    expected: Mapping[str, object],
    receipt: Mapping[str, object],
    serial: bytes,
    key_line: str,
    *,
    now: float,
) -> Path:
    """Write a new private consistency artifact without replacing saved pins."""
    fingerprint, metadata = _verified_pin(expected, receipt, serial, key_line, now=now)
    root = Path(root)
    if root.is_symlink() or not root.is_dir() or root.stat().st_uid != os.getuid():
        msg = "Owned artifact directory required"
        raise ValueError(msg)
    artifact = root / ("host-pin-" + str(uuid4()))
    artifact.mkdir(mode=0o700)
    result = {
        "version": VERSION,
        "campaign": expected["campaign"],
        "nodeName": expected["nodeName"],
        "originalInstanceId": expected["instanceId"],
        "address": expected["address"],
        "ownershipSha256": expected["ownershipSha256"],
        "serialSha256": digest(serial),
        "serialReceiptSha256": digest(json.dumps(receipt, sort_keys=True).encode()),
        "fingerprint": fingerprint,
        "validatedAtEpoch": now,
        "freshnessSeconds": FRESHNESS,
        "liveAccessVerified": False,
        "replacesExistingPin": False,
        "qualifiesRelease": False,
        **metadata,
    }
    for name, data in (
        ("known-hosts.private", (key_line + "\n").encode()),
        ("receipt.private.json", (json.dumps(result, indent=2) + "\n").encode()),
    ):
        descriptor = os.open(
            artifact / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600
        )
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    return artifact


CLI_ASCII_MIN = 32
CLI_ASCII_DELETE = 127
CLI_DIRECTORY_MODE = 0o700
CLI_FILE_MODE = 0o400
CLI_FILE_FIELDS = {"dev", "ino", "uid", "nlink", "mode", "size", "mtimeNs", "ctimeNs"}
CLI_PARENT_FIELDS = {"dev", "ino", "uid", "mode"}
CLI_REQUEST_LIMIT = 65536
CLI_ARGUMENT_COUNT = 4
CLI_OPERATION_MS = 7200000
CLI_FINAL_MS = 300000


def _cli_identity(value: os.stat_result) -> dict[str, str]:
    """Retain exact original decimal metadata through a descriptor read."""
    return {
        "dev": str(value.st_dev),
        "ino": str(value.st_ino),
        "uid": str(value.st_uid),
        "nlink": str(value.st_nlink),
        "mode": str(value.st_mode),
        "size": str(value.st_size),
        "mtimeNs": str(value.st_mtime_ns),
        "ctimeNs": str(value.st_ctime_ns),
    }


def _cli_canonical(value: object) -> Path:
    """Refuse aliases and controls; this never selects an SSH target."""
    if not isinstance(value, str) or any(
        ord(char) < CLI_ASCII_MIN or ord(char) == CLI_ASCII_DELETE for char in value
    ):
        msg = "Canonical original parser input required"
        raise ValueError(msg)
    path = Path(value)
    if not path.is_absolute() or path.resolve(strict=True) != path:
        msg = "Canonical original parser input required"
        raise ValueError(msg)
    return path


def _cli_root(path: Path) -> dict[str, str]:
    """Require the same owned private directory for request and evidence."""
    value = path.lstat()
    if (
        not stat.S_ISDIR(value.st_mode)
        or value.st_uid != os.getuid()
        or value.st_mode & 0o777 != CLI_DIRECTORY_MODE
    ):
        msg = "Original private parser directory required"
        raise ValueError(msg)
    identity = _cli_identity(value)
    return {key: identity[key] for key in CLI_PARENT_FIELDS}


def _cli_read(path: Path, maximum: int) -> bytes:
    """Read an owned immutable single-link file without following a path alias."""
    before = path.lstat()
    if (
        not stat.S_ISREG(before.st_mode)
        or before.st_uid != os.getuid()
        or before.st_nlink != 1
        or before.st_mode & 0o777 != CLI_FILE_MODE
        or not 0 < before.st_size <= maximum
    ):
        msg = "Original bounded private parser file required"
        raise ValueError(msg)
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        if _cli_identity(os.fstat(descriptor)) != _cli_identity(before):
            msg = "Original parser descriptor changed"
            raise ValueError(msg)
        with os.fdopen(descriptor, "rb", closefd=False) as stream:
            raw = stream.read(maximum + 1)
        if len(raw) != before.st_size or _cli_identity(
            os.fstat(descriptor)
        ) != _cli_identity(before):
            msg = "Original parser input changed during read"
            raise ValueError(msg)
    finally:
        os.close(descriptor)
    if _cli_identity(path.lstat()) != _cli_identity(before):
        msg = "Original parser path changed during read"
        raise ValueError(msg)
    return raw


def _cli_object(raw: bytes) -> dict[str, object]:
    """Decode one UTF-8 object with unique fields at every nesting level."""

    def pairs(rows: list[tuple[str, object]]) -> dict[str, object]:
        result: dict[str, object] = {}
        for name, value in rows:
            if name in result:
                msg = "Duplicate parser request field"
                raise ValueError(msg)
            result[name] = value
        return result

    value = json.loads(raw.decode("utf-8", errors="strict"), object_pairs_hook=pairs)
    if not isinstance(value, dict):
        msg = "Original parser request object required"
        raise TypeError(msg)
    return value


def _cli_bound_file(value: object, root: Path, role: str) -> bytes:
    """Validate the server-owned file binding; consistency alone is not provenance."""
    if not isinstance(value, dict) or set(value) != {
        "path",
        "sha256",
        "expectedIdentity",
        "expectedParentIdentity",
    }:
        msg = "Original parser input binding required"
        raise ValueError(msg)
    path = _cli_canonical(value["path"])
    if (
        path != root / (role + ".private.bin")
        or not isinstance(value["sha256"], str)
        or not re.fullmatch(r"[a-f0-9]{64}", value["sha256"])
    ):
        msg = "Original parser role or digest differs"
        raise ValueError(msg)
    for name, fields in (
        ("expectedIdentity", CLI_FILE_FIELDS),
        ("expectedParentIdentity", CLI_PARENT_FIELDS),
    ):
        expected = value[name]
        if (
            not isinstance(expected, dict)
            or set(expected) != fields
            or any(
                not isinstance(item, str)
                or not re.fullmatch(r"(?:0|[1-9][0-9]*)", item)
                for item in expected.values()
            )
        ):
            msg = "Exact original parser metadata required"
            raise ValueError(msg)
    parent = _cli_root(root)
    if (
        _cli_identity(path.lstat()) != value["expectedIdentity"]
        or parent != value["expectedParentIdentity"]
    ):
        msg = "Original parser file or parent identity differs"
        raise ValueError(msg)
    raw = _cli_read(path, LIMIT if role == "serial" else KNOWN_HOSTS_LINE_LIMIT)
    if (
        digest(raw) != value["sha256"]
        or _cli_identity(path.lstat()) != value["expectedIdentity"]
        or _cli_root(root) != parent
    ):
        msg = "Original parser input bytes or identity changed"
        raise ValueError(msg)
    return raw


def _cli_budget(value: object) -> dict[str, int]:
    """Preserve the fixed original operation and optional existing final window."""
    fields = {"originalStartMs", "originalDeadlineMs"}
    if not isinstance(value, dict) or set(value) not in (
        fields,
        fields | {"finalStartedMs", "finalDeadlineMs"},
    ):
        msg = "Original parser operation budget required"
        raise ValueError(msg)
    if any(
        not isinstance(item, int) or isinstance(item, bool) for item in value.values()
    ):
        msg = "Exact original parser clock fields required"
        raise ValueError(msg)
    budget = cast("dict[str, int]", value)
    if (
        budget["originalStartMs"] < 0
        or budget["originalDeadlineMs"] - budget["originalStartMs"] != CLI_OPERATION_MS
    ):
        msg = "Original parser operation budget differs"
        raise ValueError(msg)
    if "finalDeadlineMs" in budget and (
        budget["finalStartedMs"] < budget["originalStartMs"]
        or budget["finalDeadlineMs"] - budget["finalStartedMs"] != CLI_FINAL_MS
    ):
        msg = "Original parser final window differs"
        raise ValueError(msg)
    current = time.monotonic_ns() // 1000000
    start = budget.get("finalStartedMs", budget["originalStartMs"])
    deadline = budget.get("finalDeadlineMs", budget["originalDeadlineMs"])
    if not start <= current < deadline:
        msg = "Original parser budget exhausted or unavailable"
        raise ValueError(msg)
    return budget


def run_owned_request(arguments: list[str]) -> dict[str, object]:
    """Parse owned material; the compiled consumer must verify GCP provenance."""
    if (
        len(arguments) != CLI_ARGUMENT_COUNT
        or arguments[0] != "--request"
        or arguments[2] != "--sha256"
        or not re.fullmatch(r"[a-f0-9]{64}", arguments[3])
    ):
        msg = "Exact original parser arguments required"
        raise ValueError(msg)
    path = _cli_canonical(arguments[1])
    root = path.parent
    parent = _cli_root(root)
    raw = _cli_read(path, CLI_REQUEST_LIMIT)
    if digest(raw) != arguments[3]:
        msg = "Original parser request hash differs"
        raise ValueError(msg)
    request = _cli_object(raw)
    if (
        set(request)
        != {"schemaVersion", "kind", "inputs", "expected", "receipt", "budget"}
        or not isinstance(request["schemaVersion"], int)
        or isinstance(request["schemaVersion"], bool)
        or request["schemaVersion"] != 1
        or request["kind"] != "original-gcp-observer-trust-parser-request"
    ):
        msg = "Original parser request schema required"
        raise ValueError(msg)
    budget = _cli_budget(request["budget"])
    inputs = request["inputs"]
    if not isinstance(inputs, dict) or set(inputs) != {"serial", "wire"}:
        msg = "Exact original parser evidence inputs required"
        raise ValueError(msg)
    serial = _cli_bound_file(inputs["serial"], root, "serial")
    wire = _cli_bound_file(inputs["wire"], root, "wire")
    text = wire.decode("utf-8", errors="strict")
    if not text.endswith("\n") or text.count("\n") != 1:
        msg = "One complete original parser wire key required"
        raise ValueError(msg)
    expected, receipt = request["expected"], request["receipt"]
    if not isinstance(expected, dict) or not isinstance(receipt, dict):
        msg = "Original parser context and receipt required"
        raise TypeError(msg)
    fingerprint = verify_pin(expected, receipt, serial, text[:-1], now=time.time())
    _cli_budget(request["budget"])
    if (
        _cli_root(root) != parent
        or _cli_read(path, CLI_REQUEST_LIMIT) != raw
        or _cli_bound_file(inputs["serial"], root, "serial") != serial
        or _cli_bound_file(inputs["wire"], root, "wire") != wire
    ):
        msg = "Original parser inputs changed before completion"
        raise ValueError(msg)
    return {
        "schemaVersion": 1,
        "kind": "original-gcp-observer-trust-parser-result",
        "version": VERSION,
        "fingerprint": fingerprint,
        "serialSha256": digest(serial),
        "wireSha256": digest(wire),
        "consistencyVerified": True,
        "gcpSourceAuthenticated": False,
        "liveAccessVerified": False,
        **budget,
    }


def main() -> None:
    """Emit one bounded consistency result and retain failures on private stderr."""
    try:
        result = run_owned_request(sys.argv[1:])
    except Exception as error:
        traceback.print_exc(file=sys.stderr)
        sys.stdout.write(
            json.dumps(
                {
                    "schemaVersion": 1,
                    "kind": "original-gcp-observer-trust-parser-failure",
                    "errorType": type(error).__name__,
                    "consistencyVerified": False,
                    "gcpSourceAuthenticated": False,
                    "liveAccessVerified": False,
                }
            )
            + "\n"
        )
        raise SystemExit(1) from error
    sys.stdout.write(json.dumps(result) + "\n")


if __name__ == "__main__":
    main()
