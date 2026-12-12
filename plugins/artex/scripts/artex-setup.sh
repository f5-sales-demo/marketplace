#!/usr/bin/env bash
# ARTEX staging, build and start. HTTP steps live in artex_control.py.
#
# Usage: artex-setup.sh <stage|prepare|init|provider>
#
# Environment:
#   ARTEX_HOME         owned service directory (default: ~/.xcsh/artex)
#   ARTEX_SOURCE       directory or archive to stage (required by `stage`)
#   ARTEX_SOURCE_SHA256  expected archive digest (optional)
#   ARTEX_ENGINE       podman | docker (default: podman)
#   ARTEX_COMPOSE      compose argv prefix (default: "<engine> compose")
#   ARTEX_BIND_ADDR    host address the service publishes on (default: 127.0.0.1)
#   ARTEX_LLM_*        provider, model, base URL and API key for `provider`
set -euo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
ARTEX_HOME="${ARTEX_HOME:-$HOME/.xcsh/artex}"
SERVICE="$ARTEX_HOME/service"
STATE="$ARTEX_HOME/state"
CREDENTIALS="$ARTEX_HOME/credentials.json"
ENDPOINTS="$STATE/endpoints.json"
ENGINE="${ARTEX_ENGINE:-podman}"
BIND_ADDR="${ARTEX_BIND_ADDR:-127.0.0.1}"
# ARTEX's container ports; the published host ports come from the engine, never a guess.
API_CONTAINER_PORT=8787
PROXY_CONTAINER_PORT=8788

mkdir -p "$STATE"
chmod 700 "$ARTEX_HOME" "$STATE"

fail() {
  printf 'artex-setup: %s\n' "$*" >&2
  printf '%s\n' "$*" >"$STATE/last-error.txt"
  exit 1
}

note() { printf 'artex-setup: %s\n' "$*" >&2; }

# SHA-256 without assuming GNU coreutils (macOS ships shasum, not sha256sum).
digest_of() {
  python3 - "$1" <<'PYDIGEST'
import hashlib, sys
digest = hashlib.sha256()
with open(sys.argv[1], "rb") as handle:
    for chunk in iter(lambda: handle.read(1 << 20), b""):
        digest.update(chunk)
print(digest.hexdigest())
PYDIGEST
}

compose() {
  # ARTEX_COMPOSE is a prefix such as "podman compose"; it is split on spaces.
  read -r -a _compose <<<"${ARTEX_COMPOSE:-$ENGINE compose}"
  "${_compose[@]}" "$@"
}

record_source() {
  local kind="$1" path="$2" sha="${3:-}" commit=""
  if [ "$kind" = directory ] && [ -d "$path/.git" ]; then
    commit=$(git -C "$path" rev-parse HEAD 2>/dev/null || true)
  fi
  python3 - "$STATE/source.json" "$kind" "$path" "$sha" "$commit" <<'PY'
import json, sys
target, kind, path, sha, commit = sys.argv[1:6]
record = {"kind": kind, "path": path, "stagedAt": __import__("datetime").datetime.now(
    __import__("datetime").timezone.utc).isoformat()}
if sha:
    record["sha256"] = sha
if commit:
    record["commit"] = commit
with open(target, "w", encoding="utf-8") as handle:
    json.dump(record, handle, indent=2)
    handle.write("\n")
PY
}

# Resolve the single root directory an archive carries and refuse unsafe members.
inspect_archive() {
  python3 - "$1" <<'PY'
import os, sys, tarfile, zipfile

path = sys.argv[1]
max_members = 20000
max_bytes = 2 * 1024**3

if zipfile.is_zipfile(path):
    with zipfile.ZipFile(path) as archive:
        members = archive.infolist()
        if len(members) > max_members:
            raise SystemExit(f"archive has {len(members)} members (limit {max_members})")
        total = sum(member.file_size for member in members)
        if total > max_bytes:
            raise SystemExit(f"archive expands to {total} bytes (limit {max_bytes})")
        roots = set()
        for member in members:
            name = member.filename
            if name.startswith("/") or ".." in name.split("/"):
                raise SystemExit(f"archive member escapes the root: {name}")
            if name.split("/")[0]:
                roots.add(name.split("/")[0])
else:
    with tarfile.open(path) as archive:
        members = archive.getmembers()
        if len(members) > max_members:
            raise SystemExit(f"archive has {len(members)} members (limit {max_members})")
        total = sum(member.size for member in members)
        if total > max_bytes:
            raise SystemExit(f"archive expands to {total} bytes (limit {max_bytes})")
        roots = set()
        for member in members:
            name = member.name
            if name.startswith("/") or ".." in name.split("/"):
                raise SystemExit(f"archive member escapes the root: {name}")
            if name.split("/")[0]:
                roots.add(name.split("/")[0])
            if member.issym() or member.islnk():
                target = member.linkname
                if target.startswith("/"):
                    raise SystemExit(f"archive link is absolute: {name} -> {target}")
                resolved = os.path.normpath(os.path.join(os.path.dirname(name), target))
                if resolved.startswith(".."):
                    raise SystemExit(f"archive link escapes the root: {name} -> {target}")

if len(roots) != 1:
    raise SystemExit(f"archive must contain exactly one root directory, found {sorted(roots)}")
print(next(iter(roots)))
PY
}

extract_archive() {
  local source="$1" target="$2"
  if [[ "$source" == *.zip ]]; then
    python3 -m zipfile -e "$source" "$target"
  else
    tar -xf "$source" -C "$target" --no-same-owner
  fi
}

stage() {
  local source="${ARTEX_SOURCE:-}"
  [ -n "$source" ] || fail "ARTEX_SOURCE is not set; run /plugin setup artex so discovery can name the source"
  source="${source/#\~/$HOME}"
  [ -e "$source" ] || fail "ARTEX_SOURCE points at $source, which does not exist"

  if [ -f "$SERVICE/go.mod" ] && [ -f "$SERVICE/docker-compose.yml" ]; then
    note "service already staged at $SERVICE; keeping it (and its data and .env)"
    record_source existing "$SERVICE" ""
    return 0
  fi

  local tmp
  tmp=$(mktemp -d "$ARTEX_HOME/stage.XXXXXX")
  trap 'rm -rf "${tmp:-}"' EXIT

  if [ -d "$source" ]; then
    [ -f "$source/go.mod" ] && [ -f "$source/docker-compose.yml" ] ||
      fail "$source is not an ARTEX directory (go.mod and docker-compose.yml are required)"
    tar -C "$source" \
      --exclude=.git --exclude=data --exclude=keys --exclude=.env --exclude=node_modules \
      --exclude=.admin-password.tmp -cf - . | tar -C "$tmp" -xf -
    mkdir -p "$SERVICE"
    cp -a "$tmp/." "$SERVICE/"
    record_source directory "$source"
  else
    case "$source" in
    *.tar.gz | *.tgz | *.tar | *.zip) ;;
    *) fail "$source is neither an ARTEX directory nor a supported archive (.tar.gz, .tgz, .tar, .zip)" ;;
    esac
    if [ -n "${ARTEX_SOURCE_SHA256:-}" ]; then
      local actual
      actual=$(digest_of "$source")
      [ "$actual" = "$ARTEX_SOURCE_SHA256" ] ||
        fail "archive digest mismatch: expected $ARTEX_SOURCE_SHA256, found $actual"
    fi
    local root
    root=$(inspect_archive "$source") || fail "unsafe archive: $source"
    extract_archive "$source" "$tmp"
    [ -f "$tmp/$root/go.mod" ] && [ -f "$tmp/$root/docker-compose.yml" ] ||
      fail "the archive root $root is not an ARTEX directory (go.mod and docker-compose.yml are required)"
    mkdir -p "$SERVICE"
    cp -a "$tmp/$root/." "$SERVICE/"
    record_source archive "$source" "${ARTEX_SOURCE_SHA256:-$(digest_of "$source")}"
  fi
  rm -rf "$tmp"
  trap - EXIT
  note "staged ARTEX source into $SERVICE"
}

# The host ports the compose file publishes, read from the normalized configuration.
published_ports() {
  compose config 2>/dev/null | python3 -c 'import re, sys
text = sys.stdin.read()
values = sorted({int(value) for value in re.findall(r"^\s+published:\s*\"?([0-9]+)\"?", text, re.M)})
print("\n".join(str(value) for value in values))'
}

port_of() {
  local container="$1" inside="$2"
  if [ "$ENGINE" = docker ]; then
    docker port "$container" "$inside/tcp" 2>/dev/null | head -1 | awk -F: '{print $NF}'
  else
    podman port "$container" "$inside/tcp" 2>/dev/null | head -1 | awk -F: '{print $NF}'
  fi
}

write_env_file() {
  [ -f "$SERVICE/.env" ] && return 0
  local password
  password=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)
  (
    umask 077
    cat >"$SERVICE/.env" <<EOF
POSTGRES_USER=artex
POSTGRES_PASSWORD=$password
POSTGRES_DB=artex
ARTEX_BIND_ADDR=$BIND_ADDR
EOF
  )
  chmod 600 "$SERVICE/.env"
  note "wrote $SERVICE/.env with a generated PostgreSQL password"
}

port_in_use() {
  local port="$1"
  (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && exec 3>&- && return 0
  return 1
}

# A stopped container still appears in `compose ps -q`, so ask the engine whether
# ours is actually running before deciding the published ports are free.
service_running() {
  local container="$1" state
  [ -n "$container" ] || return 1
  if [ "$ENGINE" = docker ]; then
    state=$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)
  else
    state=$(podman inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)
  fi
  [ "$state" = true ]
}

prepare() {
  [ -f "$SERVICE/docker-compose.yml" ] || fail "no staged service at $SERVICE; run the stage step first"
  cd "$SERVICE"
  write_env_file

  local container uplog
  container=$(compose ps -q artex 2>/dev/null | head -1 || true)
  if ! service_running "$container"; then
    local ports
    ports=$(published_ports)
    [ -n "$ports" ] || ports=$(printf '%s\n%s\n' "$API_CONTAINER_PORT" "$PROXY_CONTAINER_PORT")
    while IFS= read -r port; do
      [ -n "$port" ] || continue
      if port_in_use "$port"; then
        fail "port $port is already in use by another process; stop it or publish ARTEX elsewhere"
      fi
    done <<<"$ports"
  fi

  note "building with $ENGINE compose"
  uplog="$STATE/compose.log"
  compose build >"$uplog" 2>&1 || {
    tail -5 "$uplog" >&2
    fail "compose build failed: $(tail -1 "$uplog")"
  }
  note "starting containers"
  compose up -d >>"$uplog" 2>&1 || {
    tail -5 "$uplog" >&2
    fail "$(grep -m1 -iE 'address already in use|port is already allocated' "$uplog" || tail -1 "$uplog")"
  }

  container=$(compose ps -q artex 2>/dev/null | head -1 || true)
  [ -n "$container" ] || fail "the artex container did not start"

  local api_port proxy_port deadline
  api_port=$(port_of "$container" "$API_CONTAINER_PORT")
  proxy_port=$(port_of "$container" "$PROXY_CONTAINER_PORT")
  [ -n "$api_port" ] || fail "could not resolve the published API port"
  [ -n "$proxy_port" ] || fail "could not resolve the published recording-proxy port"

  python3 - "$ENDPOINTS" "$api_port" "$proxy_port" "$container" <<'PY'
import json, sys
target, api, proxy, container = sys.argv[1:5]
with open(target, "w", encoding="utf-8") as handle:
    json.dump({"api": f"http://127.0.0.1:{api}", "proxy": f"http://127.0.0.1:{proxy}",
               "container": container}, handle, indent=2)
    handle.write("\n")
PY

  deadline=$((SECONDS + 240))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if curl -fsS --max-time 3 "http://127.0.0.1:$api_port/api/health" >/dev/null 2>&1; then
      note "ARTEX answered on http://127.0.0.1:$api_port (recording proxy $proxy_port)"
      return 0
    fi
    sleep 3
  done
  compose logs --tail 20 artex >&2 || true
  fail "ARTEX did not answer on http://127.0.0.1:$api_port/api/health within 240 s: $(compose logs --tail 3 artex 2>&1 | tail -1)"
}

case "${1:-}" in
stage) stage ;;
prepare) prepare ;;
init | provider)
  exec python3 "$HERE/artex_control.py" "$1" "$ARTEX_HOME" "$ENDPOINTS" "${ARTEX_COMPOSE:-$ENGINE compose}"
  ;;
*)
  fail "usage: $0 <stage|prepare|init|provider>"
  ;;
esac
