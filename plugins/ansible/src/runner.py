"""Run a trusted local Ansible project and return a bounded event summary."""

# Standalone entry point launched by the extension.
# ruff: noqa: INP001

from __future__ import annotations

import json
import os
import signal
import sys
import tempfile
from importlib.metadata import version
from pathlib import Path
from typing import TYPE_CHECKING, Any

import ansible
import ansible_runner
from ansible.cli.doc import main as ansible_doc

if TYPE_CHECKING:
    from types import FrameType

MAX_FAILED_TASKS = 30


def _run_playbook(action: str, playbook: str, inventory: str) -> dict[str, object]:
    canceled = False
    failures: list[dict[str, str]] = []
    omitted_failures = 0
    recap = {}
    matched_hosts = 0
    plays = 0
    unmatched_plays = 0
    token = os.environ.get("XCSH_API_TOKEN", "")

    def cancel(_signum: int, _frame: FrameType | None) -> None:
        nonlocal canceled
        canceled = True

    def label(value: object) -> str:
        text = str(value or "")
        if token:
            text = text.replace(token, "[redacted]")
        return "".join(char for char in text if char.isprintable())[:240]

    def collect(event: dict[str, Any]) -> bool:
        nonlocal matched_hosts, omitted_failures, plays, unmatched_plays
        event_type = event.get("event")
        data = event.get("event_data", {})
        if event_type == "playbook_on_play_start":
            plays += 1
        if event_type == "playbook_on_no_hosts_matched":
            unmatched_plays += 1
        if event_type == "playbook_on_stats":
            matched_hosts = len(data.get("processed", {}))
            for key in (
                "ok",
                "changed",
                "failures",
                "dark",
                "skipped",
                "rescued",
                "ignored",
            ):
                recap["unreachable" if key == "dark" else key] = sum(
                    data.get(key, {}).values()
                )
        if event_type in ("runner_on_failed", "runner_on_unreachable") and not data.get(
            "ignore_errors"
        ):
            if len(failures) < MAX_FAILED_TASKS:
                failures.append(
                    {"task": label(data.get("task")), "host": label(data.get("host"))}
                )
            else:
                omitted_failures += 1
        # Event payloads can include task output. Runner must not persist them.
        return False

    signal.signal(signal.SIGTERM, cancel)
    signal.signal(signal.SIGINT, cancel)
    flags = {"validate": "--syntax-check", "check": "--check", "run": ""}
    with tempfile.TemporaryDirectory(prefix="xcsh-ansible-") as directory:
        result = ansible_runner.run(
            private_data_dir=directory,
            project_dir=str(Path.cwd()),
            playbook=playbook,
            inventory=inventory,
            cmdline=flags[action],
            quiet=True,
            envvars={"ANSIBLE_NOCOLOR": "1", "ANSIBLE_DISPLAY_ARGS_TO_STDOUT": "false"},
            event_handler=collect,
            cancel_callback=lambda: canceled,
            suppress_env_files=True,
            suppress_output_file=True,
        )
    status = "passed"
    if canceled or result.canceled:
        status = "canceled"
    elif result.timed_out:
        status = "timed out"
    elif result.rc != 0:
        if failures:
            status = "task failed"
        elif action == "validate":
            status = "validation failed"
        else:
            status = "startup failed"
    elif action != "validate" and matched_hosts == 0 and plays == unmatched_plays:
        status = "no matching hosts"

    return {
        "status": status,
        "exitCode": result.rc,
        "matchedHosts": matched_hosts,
        "recap": recap,
        "failedTasks": failures,
        "omittedFailures": omitted_failures,
    }


def _main() -> None:
    # Ansible checks the mode of inherited stdio before running a CLI.
    for fd in (0, 1, 2):
        os.set_blocking(fd, True)
    action, *args = sys.argv[1:]
    if action == "doc":
        ansible_doc(["ansible-doc", "--type", "module", "--json", args[0]])
        return
    if action == "status":
        report = {
            "Python": sys.executable,
            "Python version": sys.version.split()[0],
            "Ansible Core": ansible.__version__,
            "Ansible Runner": version("ansible-runner"),
        }
    else:
        report = _run_playbook(action, *args)
    sys.stdout.write(json.dumps(report) + "\n")


if __name__ == "__main__":
    _main()
