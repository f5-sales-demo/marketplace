#!/usr/bin/env python3
"""Compare startup and read latency under the same installed xcsh in owned Herdr tabs."""

import argparse
import json
import os
import shlex
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

PROMPTS = {
    "unrelated": "Why is the sky blue?",
    "typed": "Use sf_query to count zero matching Salesforce Opportunities.",
    "advanced": "Use sf_exec for a Salesforce data query as JSON.",
    "wide": "Use sf_query for a wide listing of Salesforce opportunities.",
}
BENCHMARK = Path(__file__).resolve().parent


def herdr(*args: str) -> dict[str, Any]:
    """Send input to the caller's Herdr server with explicit targets."""
    return json.loads(
        subprocess.check_output(  # noqa: S603 - fixed Herdr verbs and caller-bound targets
            ["herdr", *args],  # noqa: S607 - use the managed Herdr CLI in PATH
            text=True,
        )
    )["result"]


def send(pane: str, text: str) -> None:
    """Submit a command or prompt to an owned terminal."""
    subprocess.run(  # noqa: S603 - explicit owned pane and quoted command or literal prompt
        ["herdr", "pane", "run", pane, text],  # noqa: S607 - use the managed Herdr CLI in PATH
        check=True,
        stdout=subprocess.DEVNULL,
    )


def events(directory: Path, kind: str, occurrence: int) -> list[dict[str, Any]]:
    """Wait for a correlated event in this private journal."""
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        journal = directory / "events.jsonl"
        if journal.exists():
            records = [
                json.loads(line)
                for line in journal.read_text().splitlines(keepends=True)
                if line.endswith("\n")
            ]
            matches = [
                index for index, row in enumerate(records) if row["event"] == kind
            ]
            if len(matches) > occurrence:
                if len(matches) != occurrence + 1:
                    message = (
                        f"Unexpected {kind} event count for turn {occurrence + 1}."
                    )
                    raise RuntimeError(message)
                return records[: matches[-1] + 1]
        time.sleep(0.04)
    message = f"{kind} event {occurrence + 1} is missing."
    raise TimeoutError(message)


def launch(
    directory: Path, runtime: Path, plugin: Path, workspace: str, owned_tabs: list[str]
) -> str:
    """Bind the same fixture and a fresh profile to each XC shell."""
    directory.mkdir(mode=0o700)
    exe = directory / "sf"
    bun = shutil.which("bun")
    if bun is None:
        message = "Bun is required for the synthetic Salesforce CLI."
        raise RuntimeError(message)
    exe.write_text(
        "#!/bin/sh\n"
        'printf "%s\\n" "${1:-other}" >>"$SF_AUDIT_DIR/cli.log"\n'
        "/bin/sleep 0.025\n"
        "exec " + shlex.join([bun, str(BENCHMARK / "fixture-sf.ts")]) + ' "$@"\n'
    )
    exe.chmod(0o700)
    (directory / "cli.log").touch(mode=0o600)
    tab = herdr(
        "tab", "create", "--workspace", workspace, "--cwd", str(directory), "--no-focus"
    )
    owned_tabs.append(tab["tab"]["tab_id"])
    pane = tab["root_pane"]["pane_id"]
    # Restrict lookup to the task-owned fixture and the ordinary runtime utilities.
    environment = {
        "SF_AUDIT_DIR": str(directory),
        "SF_AUDIT_PLUGIN": str(plugin),
        "SF_PIPELINE_CONFIG": str(directory / "config.json"),
        "PI_CODING_AGENT_DIR": str(directory / "agent"),
        "PATH": f"{directory}:/opt/homebrew/bin:/usr/bin:/bin",
    }
    command = [
        "env",
        *[f"{key}={value}" for key, value in environment.items()],
        str(runtime),
    ]
    send(
        pane,
        shlex.join(
            [
                *command,
                "--model",
                "salesforce-audit/offline",
                "--no-extensions",
                "--no-skills",
                "--no-rules",
                "--no-memories",
                "--no-title",
                "--no-lsp",
                "--no-session",
                "--extension",
                str(BENCHMARK / "herdr-audit-provider.ts"),
            ]
        ),
    )
    events(directory, "ready", 0)
    return pane


def measure(
    directory: Path, pane: str, scenario: str, index: int, previous_processes: int
) -> tuple[dict[str, Any], int]:
    """Count model rounds, tool results and CLI launches from separate sources."""
    send(pane, f"{PROMPTS[scenario]} AUDIT_{scenario}")
    rows = events(directory, "end", index)
    starts = [offset for offset, row in enumerate(rows) if row["event"] == "start"]
    if len(starts) != index + 1:
        message = f"Turn start count does not match case {scenario}."
        raise RuntimeError(message)
    turn = rows[starts[-1] :]
    models = [row for row in turn if row["event"] == "model"]
    results = [row for row in turn if row["event"] == "tool"]
    if len(results) != int(scenario != "unrelated") or any(
        row["failed"] for row in results
    ):
        message = f"Unexpected tool outcome for {scenario}."
        raise RuntimeError(message)
    first_useful = (
        results[0] if results else next(row for row in turn if row["event"] == "answer")
    )
    start = turn[0]["at"]
    end = turn[-1]
    return {
        "startup": models[0]["at"] - start,
        "useful": first_useful["at"] - start,
        "total": end["at"] - start,
        "rounds": len(models),
        "tools": [(row["name"], row["digest"]) for row in results],
        "processes": end["processes"] - previous_processes,
        "width": models[0]["width"],
        "height": models[0]["height"],
    }, end["processes"]


def main() -> None:
    """Print aggregate statistics and remove the synthetic journals and owned tabs."""
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("runtime", "baseline", "candidate"):
        parser.add_argument(name, type=lambda value: Path(value).resolve(strict=True))
    parser.add_argument("--repeat", type=int, choices=range(1, 11), default=10)
    args = parser.parse_args()
    if os.environ.get("HERDR_ENV") != "1":
        message = "Run from a shell in the intended Herdr session."
        raise RuntimeError(message)
    workspace = herdr("pane", "current", "--current")["pane"]["workspace_id"]
    with tempfile.TemporaryDirectory(prefix="salesforce-herdr-audit-") as temporary:
        owned_tabs: list[str] = []
        try:
            directories = {
                name: Path(temporary) / name for name in ("baseline", "candidate")
            }
            panes = {
                name: launch(
                    directory, args.runtime, getattr(args, name), workspace, owned_tabs
                )
                for name, directory in directories.items()
            }
            counts = dict.fromkeys(panes, 0)
            comparisons: dict[str, list] = {scenario: [] for scenario in PROMPTS}
            for repeat in range(args.repeat):
                for offset, scenario in enumerate(PROMPTS):
                    index = repeat * len(PROMPTS) + offset
                    pair = {}
                    for side in (
                        panes if (repeat + offset) % 2 == 0 else reversed(panes)
                    ):
                        pair[side], counts[side] = measure(
                            directories[side],
                            panes[side],
                            scenario,
                            index,
                            counts[side],
                        )
                    baseline, candidate = pair["baseline"], pair["candidate"]
                    for key in ("tools", "rounds", "width", "height"):
                        if baseline[key] != candidate[key]:
                            message = (
                                f"Baseline and candidate {key} differ for {scenario}."
                            )
                            raise RuntimeError(message)
                    comparisons[scenario].append(pair)
            for scenario, pairs in comparisons.items():
                for side in panes:
                    rows = [pair[side] for pair in pairs]
                    sys.stdout.write(
                        json.dumps(
                            {
                                "case": scenario,
                                "side": side,
                                "pairs": len(rows),
                                "viewport": [rows[0]["width"], rows[0]["height"]],
                                "cli_processes": sorted(
                                    {row["processes"] for row in rows}
                                ),
                                "model_rounds": rows[0]["rounds"],
                                "tool_calls": len(rows[0]["tools"]),
                                "timing_ms_median_max": {
                                    key: [
                                        round(
                                            statistics.median(row[key] for row in rows),
                                            1,
                                        ),
                                        round(max(row[key] for row in rows), 1),
                                    ]
                                    for key in ("startup", "useful", "total")
                                },
                            }
                        )
                        + "\n"
                    )
        finally:
            for tab in reversed(owned_tabs):
                herdr("tab", "close", tab)


if __name__ == "__main__":
    main()
