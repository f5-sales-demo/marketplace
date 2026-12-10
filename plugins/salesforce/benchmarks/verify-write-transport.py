#!/usr/bin/env python3
"""Check real Salesforce CLI REST transport against a loopback-only fixture."""

import argparse
import json
import os
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ORG = "00D000000000001AAA"
USER = "005000000000001AAA"
RECORD = "500000000000001AAA"
USERNAME = "fixture@example.test"
FRESH = "Tue, 01 Dec 2026 00:00:00 GMT"
STALE = "Mon, 30 Nov 2026 00:00:00 GMT"
BODY = '{"Subject":"","Count__c":0,"Flag__c":false,"Nullable__c":null}'
OBJECT_PATH = "/services/data/v59.0/sobjects/Case"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sf", type=Path, help="Path to the standalone Salesforce CLI")
    cli = parser.parse_args().sf.resolve(strict=True)
    writes = []

    class Fixture(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def reply(self, status, value=None):
            body = json.dumps(value).encode() if value is not None else b""
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = urlsplit(self.path).path.rstrip("/")
            if path == "/services/oauth2/userinfo":
                self.reply(200, {"organization_id": ORG, "user_id": USER})
            elif path == f"/services/data/v51.0/sobjects/User/{USER}":
                self.reply(200, {"Username": USERNAME})
            elif path == "/services/data":
                self.reply(200, [{"version": "59.0", "url": "/services/data/v59.0"}])
            elif path == "/services/data/v59.0":
                self.reply(200, {})
            elif path.endswith("/query"):
                self.reply(200, {
                    "totalSize": 1, "done": True, "records": [{
                        "Id": ORG, "NamespacePrefix": None, "IsSandbox": True,
                        "OrganizationType": "Developer Edition", "TrialExpirationDate": None,
                    }],
                })
            else:
                self.reply(404, [{"errorCode": "NOT_FOUND"}])

        def mutation(self, method):
            body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
            condition = self.headers.get("If-Unmodified-Since")
            writes.append((method, self.path, body, condition))
            if method == "POST" and self.path == OBJECT_PATH:
                self.reply(201, {"id": RECORD, "success": True, "errors": []})
            elif method == "PATCH" and self.path == f"{OBJECT_PATH}/{RECORD}":
                self.reply(204 if condition == FRESH else 412)
            else:
                self.reply(404, [{"errorCode": "NOT_FOUND"}])

        def do_POST(self):
            self.mutation("POST")

        def do_PATCH(self):
            self.mutation("PATCH")

    with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory(prefix="salesforce-write-transport-") as scratch:
                env = {
                    "HOME": scratch,
                    "PATH": os.environ.get("PATH", os.defpath),
                    "SF_DISABLE_TELEMETRY": "true",
                    "SF_HIDE_RELEASE_NOTES": "true",
                    "SF_LOG_LEVEL": "fatal",
                    "SF_USE_GENERIC_UNIX_KEYCHAIN": "true",
                }

                def run(*args, body=None, extra_env=None):
                    process = subprocess.run(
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
                        raise AssertionError(
                            f"Expected {args[:3]} JSON, got exit {process.returncode}"
                            f" and {len(process.stdout)} stdout bytes. Saw {len(writes)} REST writes."
                        ) from error

                code, login = run(
                    "org", "login", "access-token", "--instance-url",
                    f"http://127.0.0.1:{server.server_port}", "--no-prompt",
                    extra_env={"SF_ACCESS_TOKEN": f"{ORG}!synthetic"},
                )
                assert code == login.get("status") == 0, login.get("name")
                for method, status, condition in [
                    ("POST", 201, None), ("PATCH", 204, FRESH), ("PATCH", 412, STALE)
                ]:
                    path = OBJECT_PATH if method == "POST" else f"{OBJECT_PATH}/{RECORD}"
                    header = ["--header", f"If-Unmodified-Since: {condition}"] if condition else []
                    before = len(writes)
                    code, response = run(
                        "api", "request", "rest", path, "--method", method,
                        "--target-org", USERNAME, "--header", "Content-Type: application/json",
                        *header, "--body", "-", body=BODY,
                    )
                    assert writes[before:] == [(method, path, BODY.encode(), condition)]
                    assert response["result"]["statusCode"] == status
                    assert code == int(status >= 400)
                    if status == 201:
                        assert response["result"]["body"]["id"] == RECORD
                        assert response["result"]["body"]["success"] is True
                    if status == 204:
                        assert response["result"]["body"] == ""
                    print(f"{method} HTTP {status}: exact stdin, one dispatch, CLI status {response['status']}")
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
