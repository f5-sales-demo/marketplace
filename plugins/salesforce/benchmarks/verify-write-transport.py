#!/usr/bin/env python3
"""Check real Salesforce CLI REST transport against a loopback-only fixture."""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

ORG = "00D000000000001AAA"
USER = "005000000000001AAA"
RECORD = "500000000000001AAA"
USERNAME = "fixture@example.test"
FRESH = "Tue, 01 Dec 2026 00:00:00 GMT"
STALE = "Mon, 30 Nov 2026 00:00:00 GMT"
BODY = '{"Subject":"","Count__c":0,"Flag__c":false,"Nullable__c":null}'
OBJECT_PATH = "/services/data/v59.0/sobjects/Case"


def require(condition: bool, message: str) -> None:
    """Fail a verification check regardless of Python optimization settings."""
    if not condition:
        raise RuntimeError(message)


def main() -> None:
    """Run the REST transport checks with an isolated synthetic org."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sf", type=Path, help="Path to the standalone Salesforce CLI")
    cli = parser.parse_args().sf.resolve(strict=True)
    writes: list[tuple[str, str, bytes, str | None]] = []

    class Fixture(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_: object) -> None:
            pass

        def reply(self, status: HTTPStatus, value: object = None) -> None:
            body = json.dumps(value).encode() if value is not None else b""
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            path = urlsplit(self.path).path.rstrip("/")
            if path == "/services/oauth2/userinfo":
                self.reply(HTTPStatus.OK, {"organization_id": ORG, "user_id": USER})
            elif path == f"/services/data/v51.0/sobjects/User/{USER}":
                self.reply(HTTPStatus.OK, {"Username": USERNAME})
            elif path == "/services/data":
                self.reply(
                    HTTPStatus.OK, [{"version": "59.0", "url": "/services/data/v59.0"}]
                )
            elif path == "/services/data/v59.0":
                self.reply(HTTPStatus.OK, {})
            elif path.endswith("/query"):
                self.reply(
                    HTTPStatus.OK,
                    {
                        "totalSize": 1,
                        "done": True,
                        "records": [
                            {
                                "Id": ORG,
                                "NamespacePrefix": None,
                                "IsSandbox": True,
                                "OrganizationType": "Developer Edition",
                                "TrialExpirationDate": None,
                            }
                        ],
                    },
                )
            else:
                self.reply(HTTPStatus.NOT_FOUND, [{"errorCode": "NOT_FOUND"}])

        def mutation(self, method: str) -> None:
            body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
            condition = self.headers.get("If-Unmodified-Since")
            writes.append((method, self.path, body, condition))
            if method == "POST" and self.path == OBJECT_PATH:
                self.reply(
                    HTTPStatus.CREATED, {"id": RECORD, "success": True, "errors": []}
                )
            elif method == "PATCH" and self.path == f"{OBJECT_PATH}/{RECORD}":
                self.reply(
                    HTTPStatus.NO_CONTENT
                    if condition == FRESH
                    else HTTPStatus.PRECONDITION_FAILED
                )
            else:
                self.reply(HTTPStatus.NOT_FOUND, [{"errorCode": "NOT_FOUND"}])

        def do_POST(self) -> None:
            self.mutation("POST")

        def do_PATCH(self) -> None:
            self.mutation("PATCH")

    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory(
                prefix="salesforce-write-transport-"
            ) as scratch:
                env = {
                    "HOME": scratch,
                    "PATH": os.environ.get("PATH", os.defpath),
                    "SF_DISABLE_TELEMETRY": "true",
                    "SF_HIDE_RELEASE_NOTES": "true",
                    "SF_LOG_LEVEL": "fatal",
                    "SF_USE_GENERIC_UNIX_KEYCHAIN": "true",
                }

                def run(
                    *args: str,
                    body: str | None = None,
                    extra_env: dict[str, str] | None = None,
                ) -> tuple[int, dict[str, Any]]:
                    process = subprocess.run(  # noqa: S603
                        [str(cli), *args, "--json"],
                        input=body if body is not None else "",
                        capture_output=True,
                        text=True,
                        cwd=scratch,
                        env={**env, **(extra_env or {})},
                        timeout=30,
                        check=False,
                    )
                    try:
                        return process.returncode, json.loads(process.stdout)
                    except json.JSONDecodeError as error:
                        message = (
                            f"Expected {args[:3]} JSON, got exit {process.returncode}"
                            f" and {len(process.stdout)} stdout bytes. Saw {len(writes)} REST writes."
                        )
                        raise RuntimeError(message) from error

                code, login = run(
                    "org",
                    "login",
                    "access-token",
                    "--instance-url",
                    f"http://127.0.0.1:{server.server_port}",
                    "--no-prompt",
                    extra_env={"SF_ACCESS_TOKEN": f"{ORG}!synthetic"},
                )
                require(
                    code == login.get("status") == 0,
                    f"Synthetic login failed: {login.get('name')}",
                )
                for method, status, condition in [
                    ("POST", HTTPStatus.CREATED, None),
                    ("PATCH", HTTPStatus.NO_CONTENT, FRESH),
                    ("PATCH", HTTPStatus.PRECONDITION_FAILED, STALE),
                ]:
                    path = (
                        OBJECT_PATH if method == "POST" else f"{OBJECT_PATH}/{RECORD}"
                    )
                    header = (
                        ["--header", f"If-Unmodified-Since: {condition}"]
                        if condition
                        else []
                    )
                    before = len(writes)
                    code, response = run(
                        "api",
                        "request",
                        "rest",
                        path,
                        "--method",
                        method,
                        "--target-org",
                        USERNAME,
                        "--header",
                        "Content-Type: application/json",
                        *header,
                        "--body",
                        "-",
                        body=BODY,
                    )
                    require(
                        writes[before:] == [(method, path, BODY.encode(), condition)],
                        f"{method} did not send one request with the expected body and headers",
                    )
                    result = response["result"]
                    require(
                        result["statusCode"] == status,
                        f"Unexpected HTTP status for {method}",
                    )
                    require(
                        code
                        == response["status"]
                        == int(status >= HTTPStatus.BAD_REQUEST),
                        f"Unexpected CLI status for {method}",
                    )
                    if status == HTTPStatus.CREATED:
                        require(
                            result["body"]["id"] == RECORD
                            and result["body"]["success"] is True,
                            "Create response did not confirm the record",
                        )
                    if status == HTTPStatus.NO_CONTENT:
                        require(
                            result["body"] == "", "Update response body was not empty"
                        )
                    sys.stdout.write(
                        f"{method} HTTP {status}: exact stdin, one dispatch, CLI status {code}\n"
                    )
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
