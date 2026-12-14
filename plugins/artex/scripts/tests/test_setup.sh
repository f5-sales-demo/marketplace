#!/usr/bin/env bash
# Staging acceptance tests for plugins/artex/scripts/artex-setup.sh. Sourced by run-tests.sh.
set -euo pipefail

setup_script() { printf '%s/scripts/artex-setup.sh' "$PLUGIN_ROOT"; }

make_archive() {
  # make_archive <target> <root-name>  — a minimal, valid ARTEX source tree.
  python3 - "$1" "$2" <<'PY'
import os, sys, tarfile, tempfile

target, root = sys.argv[1], sys.argv[2]
with tempfile.TemporaryDirectory() as work:
    tree = os.path.join(work, root)
    os.makedirs(tree)
    open(os.path.join(tree, "go.mod"), "w").write("module artex\n")
    open(os.path.join(tree, "docker-compose.yml"), "w").write("services: {}\n")
    with tarfile.open(target, "w:gz") as archive:
        archive.add(tree, arcname=root)
PY
}

make_unsafe_archive() {
  # make_unsafe_archive <target> <kind>
  python3 - "$1" "$2" <<'PY'
import io, sys, tarfile

target, kind = sys.argv[1], sys.argv[2]
with tarfile.open(target, "w:gz") as archive:
    root = tarfile.TarInfo("ARTEX")
    root.type = tarfile.DIRTYPE
    archive.addfile(root)
    if kind == "traversal":
        member = tarfile.TarInfo("ARTEX/../../escape.txt")
        body = b"x"
        member.size = len(body)
        archive.addfile(member, io.BytesIO(body))
    elif kind == "absolute":
        member = tarfile.TarInfo("/absolute.txt")
        body = b"x"
        member.size = len(body)
        archive.addfile(member, io.BytesIO(body))
    elif kind == "symlink":
        member = tarfile.TarInfo("ARTEX/outside")
        member.type = tarfile.SYMTYPE
        member.linkname = "../../outside"
        archive.addfile(member)
    else:
        raise SystemExit(f"unknown kind {kind}")
PY
}

stage_fails() {
  # stage_fails <archive> <expected-fragment>
  local archive="$1" expected="$2" output
  local home
  home=$(mktemp -d)
  output=$(ARTEX_HOME="$home" ARTEX_SOURCE="$archive" bash "$(setup_script)" stage 2>&1) || true
  rm -rf "$home"
  printf '%s' "$output" | grep -q "$expected" || {
    echo "expected '$expected' in: $output"
    return 1
  }
  printf '%s' "$output" | grep -q 'unsafe archive\|escapes the root\|link escapes' || {
    echo "stage accepted $archive: $output"
    return 1
  }
}

test_setup_stages_a_safe_archive() {
  local home archive
  home=$(mktemp -d)
  archive="$home/source.tar.gz"
  make_archive "$archive" ARTEX-1a2b3c4
  ARTEX_HOME="$home/artex" ARTEX_SOURCE="$archive" bash "$(setup_script)" stage 2>/dev/null || {
    echo "stage failed"
    rm -rf "$home"
    return 1
  }
  [ -f "$home/artex/service/go.mod" ] || {
    echo "go.mod missing"; return 1
  }
  [ -f "$home/artex/service/docker-compose.yml" ] || {
    echo "compose missing"; return 1
  }
  grep -q '"sha256"' "$home/artex/state/source.json" || {
    echo "digest not recorded"; return 1
  }
  rm -rf "$home"
}

test_setup_stages_a_directory_without_runtime_state() {
  local home source
  home=$(mktemp -d)
  source="$home/ARTEX-src"
  mkdir -p "$source/data" "$source/keys" "$source/web"
  printf 'module artex\n' >"$source/go.mod"
  printf 'services: {}\n' >"$source/docker-compose.yml"
  printf 'POSTGRES_PASSWORD=local\n' >"$source/.env"
  printf 'runtime\n' >"$source/data/traffic.json"
  printf 'key\n' >"$source/keys/jwt.key"
  printf 'uncommitted\n' >"$source/web/notes.tmp"
  ARTEX_HOME="$home/artex" ARTEX_SOURCE="$source" bash "$(setup_script)" stage >/dev/null 2>&1 || {
    echo "directory stage failed"
    rm -rf "$home"
    return 1
  }
  [ -f "$home/artex/service/go.mod" ] || {
    echo "go.mod missing"; return 1
  }
  [ -f "$home/artex/service/web/notes.tmp" ] || {
    echo "source file missing"; return 1
  }
  for excluded in .env data keys; do
    [ ! -e "$home/artex/service/$excluded" ] || {
      echo "$excluded was copied from the source"
      return 1
    }
  done
  grep -q '"kind": "directory"' "$home/artex/state/source.json" || {
    echo "kind not recorded"; return 1
  }
  rm -rf "$home"
}

test_setup_keeps_an_existing_service() {
  local home archive marker
  home=$(mktemp -d)
  archive="$home/source.tar.gz"
  make_archive "$archive" ARTEX
  ARTEX_HOME="$home/artex" ARTEX_SOURCE="$archive" bash "$(setup_script)" stage >/dev/null 2>&1
  marker="$home/artex/service/.env"
  echo "POSTGRES_PASSWORD=keep-me" >"$marker"
  ARTEX_HOME="$home/artex" ARTEX_SOURCE="$archive" bash "$(setup_script)" stage >/dev/null 2>&1 || {
    echo "second stage failed"
    return 1
  }
  grep -q 'keep-me' "$marker" || {
    echo "existing service was replaced"; return 1
  }
  rm -rf "$home"
}

test_setup_refuses_a_digest_mismatch() {
  local home archive output
  home=$(mktemp -d)
  archive="$home/source.tar.gz"
  make_archive "$archive" ARTEX
  output=$(ARTEX_HOME="$home/artex" ARTEX_SOURCE="$archive" ARTEX_SOURCE_SHA256="$(printf 'a%.0s' {1..64})" \
    bash "$(setup_script)" stage 2>&1) || true
  printf '%s' "$output" | grep -q 'digest mismatch' || {
    echo "mismatched digest was accepted: $output"
    return 1
  }
  rm -rf "$home"
}

test_setup_rejects_traversal() {
  local home archive
  home=$(mktemp -d)
  archive="$home/bad.tar.gz"
  make_unsafe_archive "$archive" traversal
  stage_fails "$archive" "unsafe archive member" || return 1
  rm -rf "$home"
}

test_setup_rejects_absolute_members() {
  local home archive
  home=$(mktemp -d)
  archive="$home/bad.tar.gz"
  make_unsafe_archive "$archive" absolute
  stage_fails "$archive" "unsafe archive member" || return 1
  rm -rf "$home"
}

test_setup_rejects_escaping_links() {
  local home archive
  home=$(mktemp -d)
  archive="$home/bad.tar.gz"
  make_unsafe_archive "$archive" symlink
  stage_fails "$archive" "unsafe archive member type" || return 1
  rm -rf "$home"
}

test_setup_needs_no_gnu_only_tool() {
  local home archive stub output
  home=$(mktemp -d)
  archive="$home/source.tar.gz"
  make_archive "$archive" ARTEX
  # A host without GNU coreutils: sha256sum and unzip must not be used.
  stub="$home/bin"
  mkdir -p "$stub"
  for tool in sha256sum unzip; do
    printf '#!/bin/sh\nexit 127\n' >"$stub/$tool"
    chmod +x "$stub/$tool"
  done
  output=$(PATH="$stub:$PATH" ARTEX_HOME="$home/artex" ARTEX_SOURCE="$archive" \
    bash "$(setup_script)" stage 2>&1) || {
      echo "stage needed a GNU-only tool: $output"
      rm -rf "$home"
      return 1
    }
  [ -f "$home/artex/service/go.mod" ] || {
    echo "stage did not copy the source"; return 1
  }
  grep -q '"sha256"' "$home/artex/state/source.json" || {
    echo "digest not recorded"; return 1
  }
  rm -rf "$home"
}

test_control_writes_json_values() {
  ! grep -q '"updatedAt": datetime' "$PLUGIN_ROOT/scripts/artex_control.py" || {
    echo "the credential timestamp is a datetime, which json cannot serialise"
    return 1
  }
  grep -q 'isoformat()' "$PLUGIN_ROOT/scripts/artex_control.py" || {
    echo "the credential timestamp is not formatted"
    return 1
  }
}

test_setup_python_supports_old_interpreters() {
  ! grep -q "from datetime import UTC" "$PLUGIN_ROOT/scripts/artex_control.py" || {
    echo "artex_control.py needs Python 3.11+"
    return 1
  }
}

test_setup_requires_a_source() {
  local home output
  home=$(mktemp -d)
  output=$(ARTEX_HOME="$home" bash "$(setup_script)" stage 2>&1) || true
  printf '%s' "$output" | grep -q 'source path was not provided' || {
    echo "a missing source was accepted: $output"
    rm -rf "$home"
    return 1
  }
  rm -rf "$home"
}

test_setup_script_is_executable_and_syntax_clean() {
  bash -n "$(setup_script)" || return 1
  python3 -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' "$PLUGIN_ROOT/scripts/artex_control.py" || return 1
}

test_control_admin_password_selection() {
  python3 "$PLUGIN_ROOT/scripts/tests/test_admin_password.py"
}

test_setup_source_prompt_and_atomic_stage() {
  python3 "$PLUGIN_ROOT/scripts/tests/test_stage.py"
}

test_setup_terminal_masks_key_and_accepts_paste() {
  python3 "$PLUGIN_ROOT/scripts/tests/test_terminal.py"
}

test_setup_failure_keeps_compose_output_private() {
  local home output
  home=$(mktemp -d)
  mkdir -p "$home/service" "$home/bin"
  printf 'module artex\n' >"$home/service/go.mod"
  printf 'services: {}\n' >"$home/service/docker-compose.yml"
  printf 'POSTGRES_PASSWORD=fixture-only\n' >"$home/service/.env"
  cat >"$home/bin/compose-stub" <<'STUB'
#!/bin/sh
case "$1" in
config) exit 0 ;;
ps) printf 'fixture-container\n'; exit 0 ;;
build) printf 'fixture-only-private-output\n' >&2; exit 1 ;;
*) exit 1 ;;
esac
STUB
  chmod +x "$home/bin/compose-stub"
  cat >"$home/bin/podman" <<'STUB'
#!/bin/sh
if [ "$1" = inspect ]; then printf 'true\n'; exit 0; fi
exit 1
STUB
  chmod +x "$home/bin/podman"
  output=$(PATH="$home/bin:$PATH" ARTEX_HOME="$home" ARTEX_COMPOSE="$home/bin/compose-stub" bash "$(setup_script)" prepare 2>&1) || true
  if ! printf '%s' "$output" | grep -q 'compose build failed; inspect the private log'; then
    echo "missing safe failure category: $output"
    rm -rf "$home"
    return 1
  fi
  if printf '%s' "$output" | grep -q 'fixture-only-private-output'; then
    echo "private compose output reached the setup terminal"
    rm -rf "$home"
    return 1
  fi
  grep -q 'fixture-only-private-output' "$home/state/compose.log" || {
    echo "private log did not preserve failure details"
    rm -rf "$home"
    return 1
  }
  rm -rf "$home"
}

test_setup_accepts_running_podman_compose_service_after_nonzero_exit() {
  local home output
  home=$(mktemp -d)
  mkdir -p "$home/service" "$home/bin"
  printf 'module artex\n' >"$home/service/go.mod"
  printf 'services: {}\n' >"$home/service/docker-compose.yml"
  printf 'POSTGRES_PASSWORD=fixture-only\n' >"$home/service/.env"
  cat >"$home/bin/compose-stub" <<'STUB'
#!/bin/sh
case "$1" in
config) exit 0 ;;
ps) exit 2 ;;
build) exit 0 ;;
up) printf 'provider returned nonzero after start\n' >&2; exit 1 ;;
*) exit 1 ;;
esac
STUB
  cat >"$home/bin/podman" <<'STUB'
#!/bin/sh
case "$1" in
ps) printf 'fixture-container\n' ;;
inspect) printf 'true\n' ;;
port)
  case "$3" in
  8787/tcp) printf '127.0.0.1:18787\n' ;;
  8788/tcp) printf '127.0.0.1:18788\n' ;;
  esac ;;
*) exit 1 ;;
esac
STUB
  printf '#!/bin/sh\nexit 0\n' >"$home/bin/curl"
  chmod +x "$home/bin/compose-stub" "$home/bin/podman" "$home/bin/curl"
  output=$(PATH="$home/bin:$PATH" ARTEX_HOME="$home" ARTEX_COMPOSE="$home/bin/compose-stub" \
    bash "$(setup_script)" prepare 2>&1) || {
      echo "running Podman service was refused: $output"
      rm -rf "$home"
      return 1
    }
  printf '%s' "$output" | grep -q 'the ARTEX container is running, checking health' || {
    echo "nonzero Compose status was not explained"
    rm -rf "$home"
    return 1
  }
  python3 - "$home/state/endpoints.json" <<'PY' || {
import json,sys
record=json.load(open(sys.argv[1]))
assert record["api"]=="http://127.0.0.1:18787"
assert record["proxy"]=="http://127.0.0.1:18788"
PY
    echo "published ports were not recorded"
    rm -rf "$home"
    return 1
  }
  rm -rf "$home"
}

test_control_redacts_credential_values_from_errors() {
  local home output
  home=$(mktemp -d)
  output=$(ARTEX_LLM_API_KEY=fixture-private python3 - "$PLUGIN_ROOT/scripts/artex_control.py" "$home" <<'PY' 2>&1
import importlib.util
import sys
from pathlib import Path

source, home = sys.argv[1:3]
sys.argv = [source, "test", home]
sys.path.insert(0, str(Path(source).parent))
spec = importlib.util.spec_from_file_location("artex_control_test", source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.fail("provider refused fixture-private")
PY
  ) || true
  if printf '%s' "$output" | grep -q 'fixture-private'; then
    echo "credential reached terminal output"
    rm -rf "$home"
    return 1
  fi
  if grep -q 'fixture-private' "$home/state/last-error.txt"; then
    echo "credential reached stored error"
    rm -rf "$home"
    return 1
  fi
  printf '%s' "$output" | grep -q '\[redacted\]' || {
    echo "redaction marker missing"
    rm -rf "$home"
    return 1
  }
  rm -rf "$home"
}

test_control_prompts_for_a_private_model_key() {
  local home output
  home=$(mktemp -d)
  output=$(ARTEX_KEY_PROMPT=1 ARTEX_LLM_API_KEY=existing-key python3 - "$PLUGIN_ROOT/scripts/artex_control.py" "$home" <<'PY' 2>&1
import importlib.util
import json
import os
import sys
from pathlib import Path

source, home = sys.argv[1:3]
sys.argv = [source, "provider", home]
sys.path.insert(0, str(Path(source).parent))
spec = importlib.util.spec_from_file_location("artex_control_test", source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.stored_password = lambda: "fixture-admin"
module.endpoints = lambda: ("http://127.0.0.1:8787", "http://127.0.0.1:8788")
module.login = lambda _base, _password: "fixture-token"
module.read_terminal_line = lambda _prompt, mask: "fixture-new-key" if mask else ""
used = []
def request(_base, path, payload=None, **_kwargs):
    if path == "/api/llm":
        used.append(payload["api_key"])
        return {}
    return {"ok": True, "latency_ms": 1}
module.request = request
module.configure_provider()
handoff = Path(home) / "state" / "pending-model-key.json"
assert used == ["fixture-new-key"]
assert handoff.stat().st_mode & 0o777 == 0o600
assert json.loads(handoff.read_text())["key"] == "fixture-new-key"
print("key handoff private")
PY
  ) || {
    echo "masked model key setup failed"
    rm -rf "$home"
    return 1
  }
  if printf '%s' "$output" | grep -q 'fixture-new-key'; then
    echo "model key reached setup output"
    rm -rf "$home"
    return 1
  fi
  printf '%s' "$output" | grep -q 'key handoff private' || {
    echo "private handoff check failed"
    rm -rf "$home"
    return 1
  }
  rm -rf "$home"
}
