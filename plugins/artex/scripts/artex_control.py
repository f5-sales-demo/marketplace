#!/usr/bin/env python3
# ruff: noqa: PTH101, PTH103, PTH105, PTH111, PTH112, PTH118, PTH120, PTH123, S310, S603, T201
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
from typing import NoReturn

from artex_terminal import read_terminal_line

ARGC_HOME = 2
ARGC_ENDPOINTS = 3
ARGC_COMPOSE = 4
PASSWORD_LENGTH = 28
MIN_PASSWORD_LENGTH = 12

HOME = (
    sys.argv[ARGC_HOME]
    if len(sys.argv) > ARGC_HOME
    else os.path.expanduser("~/.xcsh/artex")
)
ENDPOINTS = (
    sys.argv[ARGC_ENDPOINTS]
    if len(sys.argv) > ARGC_ENDPOINTS
    else os.path.join(HOME, "state", "endpoints.json")
)
COMPOSE = (
    sys.argv[ARGC_COMPOSE] if len(sys.argv) > ARGC_COMPOSE else "podman compose"
).split()
STATE = os.path.join(HOME, "state")
CREDENTIALS = os.path.join(HOME, "credentials.json")
SERVICE = os.path.join(HOME, "service")
DEFAULT_URL = "http://127.0.0.1:8787"
DEFAULT_PROXY = "http://127.0.0.1:8788"
PROVIDER = os.environ.get("ARTEX_LLM_PROVIDER", "openai")
MODEL = os.environ.get("ARTEX_LLM_MODEL", "abliterated-model-large-v2")
BASE_URL = os.environ.get("ARTEX_LLM_BASE_URL", "https://api.abliteration.ai/v1")
SETUP_TOKEN = re.compile(r"Setup token for the /setup page: ([0-9a-f]{16,})")


def fail(message: str, sensitive: tuple[str, ...] = ()) -> NoReturn:
    """Record the last setup error, then exit non-zero."""
    secrets_to_hide = list(sensitive) + [
        os.environ.get(name, "")
        for name in (
            "ARTEX_LLM_API_KEY",
            "ARTEX_ADMIN_PASSWORD",
            "ARTEX_PASSWORD",
            "ARTEX_TOKEN",
        )
    ]
    saved = credentials().get("password")
    if isinstance(saved, str):
        secrets_to_hide.append(saved)
    for secret in secrets_to_hide:
        if secret:
            message = message.replace(secret, "[redacted]")
    os.makedirs(STATE, mode=0o700, exist_ok=True)
    with open(os.path.join(STATE, "last-error.txt"), "w", encoding="utf-8") as handle:
        handle.write(f"{message}\n")
    print(f"artex_control: {message}", file=sys.stderr)
    raise SystemExit(1)


def note(message: str) -> None:
    """Report progress on stderr, where the setup step's output is visible."""
    print(f"artex_control: {message}", file=sys.stderr)


def read_json(path: str) -> dict:
    """Read a JSON object, treating a missing or malformed file as empty."""
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def write_json(path: str, payload: dict, mode: int = 0o600) -> None:
    """Write a private JSON file by rename, so a partial write is never visible."""
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    temporary = f"{path}.{os.getpid()}.tmp"
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2)
        handle.write("\n")
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def endpoints() -> tuple[str, str]:
    """Return the recorded API and recording-proxy endpoints."""
    record = read_json(ENDPOINTS)
    return record.get("api", DEFAULT_URL), record.get("proxy", DEFAULT_PROXY)


def credentials() -> dict:
    """Return the credential ARTEX setup stored, if any."""
    return read_json(CREDENTIALS)


def request(
    base: str,
    path: str,
    payload: dict | None = None,
    token: str | None = None,
    timeout: int = 120,
) -> dict:
    """Call ARTEX, turning HTTP and transport failures into one message."""
    data = json.dumps(payload).encode() if payload is not None else None
    call = urllib.request.Request(
        f"{base}{path}", data=data, method="POST" if data else "GET"
    )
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
        message = f"{path} returned HTTP {error.code}: {detail}"
        raise RuntimeError(message) from error
    except urllib.error.URLError as error:
        message = f"{path} is unreachable at {base}: {error.reason}"
        raise RuntimeError(message) from error


def login(base: str, password: str) -> str:
    """Log in and return the bearer token."""
    body = request(base, "/api/auth/login", {"username": "ARTEX", "password": password})
    token = body.get("token")
    if not isinstance(token, str) or not token:
        message = "ARTEX login returned no token"
        raise RuntimeError(message)
    return token


def stored_password() -> str | None:
    """Return the exported password, else the one setup stored."""
    password = os.environ.get("ARTEX_ADMIN_PASSWORD")
    if password:
        return password
    value = credentials().get("password")
    return value if isinstance(value, str) and value else None


def generate_password() -> str:
    """Generate a random admin password for the first run."""
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(PASSWORD_LENGTH))


def choose_admin_password(interactive: bool) -> str:
    """Offer one generated password in a terminal, or accept a confirmed custom one."""
    explicit = os.environ.get("ARTEX_ADMIN_PASSWORD", "")
    if explicit:
        if len(explicit) < MIN_PASSWORD_LENGTH:
            fail(
                f"ARTEX_ADMIN_PASSWORD must be at least {MIN_PASSWORD_LENGTH} characters"
            )
        return explicit
    suggestion = generate_password()
    if not interactive:
        return suggestion
    first_prompt = True
    while True:
        prompt = (
            f"Suggested ARTEX admin password (shown once): {suggestion}\n"
            "Press Enter to use it, or type a custom password (input masked): "
            if first_prompt
            else "Press Enter to use the suggested password shown above, or type a custom password (input masked): "
        )
        first_prompt = False
        try:
            entered = read_terminal_line(prompt, mask=True)
        except (EOFError, KeyboardInterrupt, RuntimeError):
            fail("admin password entry cancelled")
        if not entered:
            return suggestion
        if len(entered) < MIN_PASSWORD_LENGTH:
            note(
                f"a custom admin password needs at least {MIN_PASSWORD_LENGTH} characters"
            )
            continue
        try:
            repeated = read_terminal_line(
                "Confirm custom ARTEX admin password (input masked): ", mask=True
            )
        except (EOFError, KeyboardInterrupt, RuntimeError):
            fail("admin password confirmation cancelled")
        if repeated == entered:
            return entered
        note("the two admin password entries did not match; try again")


def setup_token() -> str:
    """Read the one-time setup token from the staged service log."""
    result = subprocess.run(
        [*COMPOSE, "logs", "artex"],
        cwd=SERVICE if os.path.isdir(SERVICE) else None,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    text = (result.stdout or "") + (result.stderr or "")
    matches = SETUP_TOKEN.findall(text)
    if not matches:
        message = (
            "the one-time setup token is not in the service log yet; "
            "the instance may already be initialised"
        )
        raise RuntimeError(message)
    return matches[-1]


def initialise() -> None:
    """Set the admin password once, or prove the stored credential still works."""
    base, proxy = endpoints()
    try:
        status = request(base, "/api/auth/status")
    except RuntimeError as error:
        fail(str(error))
    if status.get("initialized") is True:
        password = stored_password()
        if not password:
            message = (
                f"ARTEX at {base} is initialised but no credential is stored at "
                f"{CREDENTIALS}; set ARTEX_ADMIN_PASSWORD for this run"
            )
            fail(message)
        try:
            login(base, password)
        except RuntimeError as error:
            fail(f"the stored ARTEX credential was refused: {error}")
        if not credentials().get("password"):
            timestamp = datetime.now(timezone.utc).isoformat()  # noqa: UP017 - Python 3.9 has no datetime.UTC
            write_json(
                CREDENTIALS,
                {
                    "version": 1,
                    "url": base,
                    "proxy": proxy,
                    "password": password,
                    "updatedAt": timestamp,
                },
            )
        note(f"ARTEX at {base} is already initialised and the credential works")
        return

    try:
        token = setup_token()
    except (RuntimeError, subprocess.SubprocessError) as error:
        fail(str(error))
    password = choose_admin_password(sys.stdin.isatty())
    try:
        request(base, "/api/auth/init", {"password": password, "setup_token": token})
        login(base, password)
    except RuntimeError as error:
        fail(f"first-run initialisation failed: {error}", (password,))
    timestamp = datetime.now(timezone.utc).isoformat()  # noqa: UP017 - Python 3.9 has no datetime.UTC
    write_json(
        CREDENTIALS,
        {
            "version": 1,
            "url": base,
            "proxy": proxy,
            "password": password,
            "updatedAt": timestamp,
        },
    )
    note(f"set the ARTEX admin password and stored it at {CREDENTIALS} (0600)")


def configure_provider() -> None:
    """Configure ARTEX's OpenAI-compatible transport and prove it with a request."""
    base, _proxy = endpoints()
    password = stored_password()
    if not password:
        fail(f"no ARTEX credential at {CREDENTIALS}; run /plugin setup artex first")
    key = os.environ.get("ARTEX_LLM_API_KEY", "").strip()
    prompted = False
    if os.environ.get("ARTEX_KEY_PROMPT") == "1" or (not key and sys.stdin.isatty()):
        while True:
            try:
                entered = read_terminal_line(
                    "ARTEX model API key (input masked; Enter reuses saved key): ",
                    mask=True,
                ).strip()
            except (EOFError, KeyboardInterrupt, RuntimeError):
                fail("model key entry cancelled")
            if entered:
                key = entered
                prompted = True
                break
            if key:
                break
            note("a model API key is required; enter one to continue")
    if not key:
        message = (
            "no model API key was supplied; use interactive setup or configure "
            "the native abliteration provider in xcsh"
        )
        fail(message)
    try:
        token = login(base, password)
        request(
            base,
            "/api/llm",
            {
                "provider": PROVIDER,
                "model": MODEL,
                "base_url": BASE_URL,
                "api_key": key,
            },
            token=token,
        )
        result = request(
            base,
            "/api/llm/test",
            {"provider": PROVIDER, "model": MODEL, "base_url": BASE_URL},
            token=token,
            timeout=180,
        )
    except RuntimeError as error:
        fail(f"provider configuration failed: {error}", (key,))
    if result.get("ok") is not True:
        detail = (
            result.get("error") or result.get("reply") or "the model request failed"
        )
        fail(f"the harmless model request failed: {detail}", (key,))
    if prompted:
        write_json(
            os.path.join(STATE, "pending-model-key.json"),
            {"key": key, "createdAt": datetime.now(timezone.utc).isoformat()},  # noqa: UP017 - Python 3.9
        )
    latency = result.get("latency_ms")
    note(
        f"configured {PROVIDER} / {MODEL} at {BASE_URL}; harmless request ok ({latency} ms)"
    )


def main() -> None:
    """Dispatch the init and provider steps."""
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "init":
        initialise()
    elif action == "provider":
        configure_provider()
    else:
        message = (
            "usage: artex_control.py <init|provider> <home> <endpoints.json> "
            "<compose prefix>"
        )
        fail(message)


if __name__ == "__main__":
    main()
