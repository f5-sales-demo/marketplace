"""Decode host command output used by Zoom setup."""

# ruff: noqa: INP001
from __future__ import annotations

import re
from typing import Any


def session_records(value: dict[str, Any]) -> list[dict[str, Any]]:
    """Decode the supported Herdr session-list response shapes."""
    result = value.get("result", value)
    if isinstance(result, list):
        sessions = result
    else:
        sessions = result.get("sessions", []) if isinstance(result, dict) else []
    return [item for item in sessions if isinstance(item, dict)]


def version_at_least(value: str, minimum: tuple[int, int, int]) -> bool:
    """Compare a three-component release version with a minimum."""
    version = re.fullmatch(r"([0-9]+)\.([0-9]+)\.([0-9]+)", value)
    return version is not None and tuple(map(int, version.groups())) >= minimum


def xorg_result(value: dict[str, Any]) -> dict[str, Any]:
    """Read the result object from a host command response."""
    result = value.get("result", value)
    return result if isinstance(result, dict) else {}
