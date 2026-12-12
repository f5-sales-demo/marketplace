#!/usr/bin/env python3
"""ARTEX first-run authentication and provider configuration.

Usage: artex_control.py <init|provider> <home> <endpoints.json> <compose prefix>

Secrets stay out of argv: the admin password is generated here and written to
<home>/credentials.json (0600), and the provider key arrives in ARTEX_LLM_API_KEY.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import string
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

HOME = sys.argv[2] if len(sys.argv) > 2 else os.path.expanduser("~/.xcsh/artex")
ENDPOINTS = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HOME, "state", "endpoints.json")
COMPOSE = (sys.argv[4] if len(sys.argv) > 4 else "podman compose").split()
STATE = os.path.join(HOME, "state")
CREDENTIALS = os.path.join(HOME, "credentials.json")
DEFAULT_URL = "http://127.0.0.1:8787"
DEFAULT_PROXY = "http://127.0.0.1:8788"
PROVIDER = os.environ.get("ARTEX_LLM_PROVIDER", "openai")
MODEL = os.environ.get("ARTEX_LLM_MODEL", "abliterated-model-large-v2")
BASE_URL = os.environ.get("ARTEX_LLM_BASE_URL", "https://api.abliteration.ai/v1")


def fail(message: str) -> None:
    os.makedirs(STATE, mode=0o700, exist_ok=True)
    with open(os.path.join(STATE, "last-error.txt"), "w", encoding="utf-8") as handle:
        handle.write(f"{message}\n")
    print(f"artex_control: {message}", file=sys.stderr)
    raise SystemExit(1)


def note(message: str) -> None:
    print(f"artex_control: {message}", file=sys.stderr)


def read_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def write_json(path: str, payload: dict, mode: int = 0o600) -> None:
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    temporary = f"{path}.{os.getpid()}.tmp"
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2)
        handle.write("\n")
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def endpoints() -> tuple[str, str]:
    record = read_json(ENDPOINTS)
    return record.get("api", DEFAULT_URL), record.get("proxy", DEFAULT_PROXY)


def credentials() -> dict:
    return read_json(CREDENTIALS)


def request(base: str, path: str, payload: dict | None = None, token: str | None = None, timeout: int = 120) -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    call = urllib.request.Request(f"{base}{path}", data=data, method="POST" if data else "GET")
    if data is not None:
        call.add_header("content-type", "application/json")
    if token:
        call.add_header("authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(call, timeout=timeout) as response:
            body = response.read() or b"{}"
            return json.loads(body)
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"{path} returned HTTP {error.code}: {detail}") from error
    except urllib.error.URLError as error:
        raise RuntimeError(f"{path} is unreachable at {base}: {error.reason}") from error


def login(base: str, password: str) -> str:
    body = request(base, "/api/auth/login", {"username": "ARTEX", "password": password})
    token = body.get("token")
    if not isinstance(token, str) or not token:
        raise RuntimeError("ARTEX login returned no token")
    return token


def stored_password() -> str | None:
    password = os.environ.get("ARTEX_ADMIN_PASSWORD")
    if password:
        return password
    value = credentials().get("password")
    return value if isinstance(value, str) and value else None


def generate_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(28))


def setup_token() -> str:
    service = os.path.join(HOME, "service")
    result = subprocess.run(
        [*COMPOSE, "logs", "artex"], cwd=service if os.path.isdir(service) else None,
        capture_output=True, text=True, timeout=120, check=False,
    )
    text = (result.stdout or "") + (result.stderr or "")
    matches = re.findall(r"Setup token for the /setup page: ([0-9a-f]{16,})", text)
    if not matches:
        raise RuntimeError(
            "the one-time setup token is not in the service log yet; the instance may already be initialised"
        )
    return matches[-1]


def initialise() -> None:
    base, proxy = endpoints()
    try:
        status = request(base, "/api/auth/status")
    except RuntimeError as error:
        fail(str(error))
    if status.get("initialized") is True:
        password = stored_password()
        if not password:
            fail(
                f"ARTEX at {base} is initialised but no credential is stored at {CREDENTIALS}; "
                "set ARTEX_ADMIN_PASSWORD for this run"
            )
        try:
            login(base, password)
        except RuntimeError as error:
            fail(f"the stored ARTEX credential was refused: {error}")
        if not credentials().get("password"):
            write_json(CREDENTIALS, {"version": 1, "url": base, "proxy": proxy, "password": password,
                                      "updatedAt": datetime.now(timezone.utc).isoformat()})
        note(f"ARTEX at {base} is already initialised and the credential works")
        return

    try:
        token = setup_token()
    except (RuntimeError, subprocess.SubprocessError) as error:
        fail(str(error))
    password = generate_password()
    try:
        request(base, "/api/auth/init", {"password": password, "setup_token": token})
        login(base, password)
    except RuntimeError as error:
        fail(f"first-run initialisation failed: {error}")
    write_json(
        CREDENTIALS,
        {"version": 1, "url": base, "proxy": proxy, "password": password,
         "updatedAt": datetime.now(timezone.utc).isoformat()},
    )
    note(f"set the ARTEX admin password and stored it at {CREDENTIALS} (0600)")


def configure_provider() -> None:
    base, _proxy = endpoints()
    password = stored_password()
    if not password:
        fail(f"no ARTEX credential at {CREDENTIALS}; run /plugin setup artex first")
    key = os.environ.get("ARTEX_LLM_API_KEY", "").strip()
    if not key:
        fail(
            "no Abliteration credential was resolved from the xcsh credential store; "
            "select the native abliteration provider in xcsh, then run /plugin setup artex again"
        )
    try:
        token = login(base, password)
        request(base, "/api/llm", {"provider": PROVIDER, "model": MODEL, "base_url": BASE_URL, "api_key": key},
                token=token)
        result = request(base, "/api/llm/test",
                         {"provider": PROVIDER, "model": MODEL, "base_url": BASE_URL}, token=token, timeout=180)
    except RuntimeError as error:
        fail(f"provider configuration failed: {error}")
    if result.get("ok") is not True:
        detail = result.get("error") or result.get("reply") or "the model request failed"
        fail(f"the harmless model request failed: {detail}")
    latency = result.get("latency_ms")
    note(f"configured {PROVIDER} / {MODEL} at {BASE_URL}; harmless request ok ({latency} ms)")


def main() -> None:
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "init":
        initialise()
    elif action == "provider":
        configure_provider()
    else:
        fail("usage: artex_control.py <init|provider> <home> <endpoints.json> <compose prefix>")


if __name__ == "__main__":
    main()
