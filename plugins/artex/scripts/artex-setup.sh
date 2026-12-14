#!/usr/bin/env bash
# ARTEX staging, build and start. HTTP steps live in artex_control.py.
#
# Usage: artex-setup.sh <stage|prepare|init|provider>
#
# Environment:
#   ARTEX_HOME         owned service directory (default: ~/.xcsh/artex)
#   ARTEX_SOURCE       directory or archive for scripted setup (otherwise prompted)
#   ARTEX_SOURCE_SHA256  expected archive digest (optional)
#   ARTEX_ENGINE       podman | docker (default: podman)
#   ARTEX_COMPOSE      compose argv prefix (default: "<engine> compose")
#   ARTEX_BIND_ADDR    host address the service publishes on (default: 127.0.0.1)
#   ARTEX_LLM_*        provider, model, base URL and API key for `provider`
#   ARTEX_KEY_PROMPT   ask for a masked model key in interactive setup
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

stage() {
  exec python3 "$HERE/artex_stage.py" "$ARTEX_HOME"
}

compose() {
  # ARTEX_COMPOSE is a prefix such as "podman compose"; it is split on spaces.
  read -r -a _compose <<<"${ARTEX_COMPOSE:-$ENGINE compose}"
  "${_compose[@]}" "$@"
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

container_of() {
  local container
  container=$(compose ps -q artex 2>/dev/null | head -1 || true)
  if [ -n "$container" ]; then
    printf '%s\n' "$container"
    return
  fi
  if [ "$ENGINE" = podman ]; then
    podman ps -a \
      --filter "label=com.docker.compose.project.working_dir=$SERVICE" \
      --filter 'label=com.docker.compose.service=artex' \
      --format '{{.ID}}' 2>/dev/null | head -1
  fi
}

compose_failure() {
  local action="$1" log="$STATE/compose.log"
  if grep -qiE 'short-name .* did not resolve|no unqualified-search registries' "$log"; then
    fail "container image name could not be resolved by $ENGINE; configure trusted registry aliases (private details: $log)"
  fi
  if grep -qiE 'address already in use|port is already allocated' "$log"; then
    fail "a service port is already in use (private details: $log)"
  fi
  fail "compose $action failed; inspect the private log at $log"
}

prepare() {
  [ -f "$SERVICE/docker-compose.yml" ] || fail "no staged service at $SERVICE; run the stage step first"
  cd "$SERVICE"
  write_env_file

  local container uplog
  container=$(container_of)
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
  compose build >"$uplog" 2>&1 || compose_failure build
  note "starting containers"
  local compose_status=0
  compose up -d >>"$uplog" 2>&1 || compose_status=$?

  container=$(container_of)
  [ -n "$container" ] || compose_failure start
  service_running "$container" || compose_failure start
  if [ "$compose_status" -ne 0 ]; then
    note "Compose reported a nonzero status; the ARTEX container is running, checking health"
  fi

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
      rm -f "$STATE/last-error.txt"
      note "ARTEX answered on http://127.0.0.1:$api_port (recording proxy $proxy_port)"
      return 0
    fi
    sleep 3
  done
  compose logs --tail 20 artex >>"$uplog" 2>&1 || true
  fail "ARTEX did not answer on http://127.0.0.1:$api_port/api/health within 240 s (private details: $uplog)"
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
