#!/usr/bin/env bash
# run-plugin-tests.sh — run every plugin's test suite.
#
# Each plugin ships `scripts/tests/run-tests.sh` (shell acceptance) and, where it has a
# TypeScript engine, `*.test.ts` files run by bun. Nothing ran either in CI until #874, so a
# plugin could merge with its own guards failing — including the workbook-spec guard, whose
# entire job is to fail the build.
#
# Every plugin must pass. There is no exemption list: the five plugins that were red when
# this script landed are fixed (#873), and an allowlist would silently exempt the next
# plugin someone adds, which is the same failure this exists to close.
set -uo pipefail

REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$REPO_ROOT" || exit 2

# A missing runtime must not read as a pass: the per-plugin suites skip themselves when bun
# is absent, which in CI would be a silent no-op gate.
export REQUIRE_BUN=1
# xcsh depends on Puppeteer for browser-backed tools, but plugin unit tests do not use a
# browser. Installing a plugin lock must never download platform browsers or depend on a
# developer's partially populated Puppeteer cache.
export PUPPETEER_SKIP_DOWNLOAD=true

command -v bun >/dev/null 2>&1 || {
  echo "FATAL: bun is required to run the plugin test suites" >&2
  exit 2
}

# Keep the plugin dependency graphs frozen. Use the same current xcsh host for
# declarations, registration, and plugin tests, including coordinated source changes.
TEST_DEPS="$(mktemp -d)" || exit 1
RM_BIN="$(command -v rm)"
HOST_LINKS=()
SANITIZED_BIN=""
cleanup() {
  local status=$? i linked restore_failed=false
  for i in "${!HOST_LINKS[@]}"; do
    linked="${HOST_LINKS[$i]}"
    if [[ -L "$linked" && "$(readlink "$linked")" == "$XCSH_TEST_RUNTIME_ROOT" ]]; then
      "$RM_BIN" -f "$linked"
    fi
    if [[ -e "$TEST_DEPS/host-$i" || -L "$TEST_DEPS/host-$i" ]]; then
      if [[ -e "$linked" || -L "$linked" ]] || ! mv "$TEST_DEPS/host-$i" "$linked"; then
        printf 'Could not restore test host dependency at %s. Original retained in %s.\n' "$linked" "$TEST_DEPS" >&2
        restore_failed=true
      fi
    fi
  done
  [[ -z "$SANITIZED_BIN" ]] || "$RM_BIN" -rf "$SANITIZED_BIN"
  if $restore_failed; then
    exit 1
  fi
  "$RM_BIN" -rf "$TEST_DEPS"
  exit "$status"
}
trap cleanup EXIT

if [[ -z "${XCSH_TEST_RUNTIME_ROOT:-}" ]]; then
  mkdir "$TEST_DEPS/runtime" || exit 1
  jq -n '{private: true, dependencies: {"@f5-sales-demo/xcsh": "latest"}}' >"$TEST_DEPS/runtime/package.json" || exit 1
  (cd "$TEST_DEPS/runtime" && bun install --ignore-scripts) || exit 1
  XCSH_TEST_RUNTIME_ROOT="$TEST_DEPS/runtime/node_modules/@f5-sales-demo/xcsh"
fi
XCSH_TEST_RUNTIME_ROOT="$(cd "$XCSH_TEST_RUNTIME_ROOT" && pwd -P)" || exit 1
export XCSH_TEST_RUNTIME_ROOT
version="$(jq -er 'select(.name == "@f5-sales-demo/xcsh") | .version' "$XCSH_TEST_RUNTIME_ROOT/package.json")" || exit 1
printf 'Plugin validation host version %s (source %s)\n' "$version" "${XCSH_TEST_RUNTIME_COMMIT:-published release}"

bind_test_host() {
  local directory="$1/node_modules/@f5-sales-demo" linked index
  mkdir -p "$directory" || return 1
  linked="$directory/xcsh"
  index="${#HOST_LINKS[@]}"
  if [[ -e "$linked" || -L "$linked" ]]; then
    mv "$linked" "$TEST_DEPS/host-$index" || return 1
  fi
  HOST_LINKS+=("$linked")
  ln -s "$XCSH_TEST_RUNTIME_ROOT" "$linked"
}

for lock in scripts/agent-validation-runtime/bun.lock plugins/*/bun.lock; do
  directory="${lock%/*}"
  (cd "$directory" && bun install --frozen-lockfile --ignore-scripts) || exit 1
  if jq -e '[.dependencies, .devDependencies, .peerDependencies] | any(.["@f5-sales-demo/xcsh"] != null)' "$directory/package.json" >/dev/null; then
    bind_test_host "$directory" || exit 1
  fi
done

XCSH_VALIDATION_PACKAGE="$XCSH_TEST_RUNTIME_ROOT/package.json" bun scripts/validate-agent-permissions.ts || exit 1
# Inventory discovery is isolated because registrations populate process-wide caches.
bun test tests/chrome-integration.test.ts tests/presentation-tracker.test.ts tests/presentation-ownership.test.ts tests/installed-salesforce-verifier.test.ts tests/native-capture-contract.test.ts tests/marketplace-qualification.test.ts tests/marketplace-observer.test.ts tests/salesforce-lifecycle-qualification.test.ts tests/salesforce-fixture-outcomes.test.ts || exit 1
python3 tests/test_native_capture_tools.py || exit 1
(
  set -e
  cp docs/marketplace-presentation-todo.md "$TEST_DEPS/presentation-tracker.md"
  XCSH_TEST_PRESENTATION_TRACKER="$TEST_DEPS/presentation-tracker.md" TRACKER_ACTION=update \
    bun test scripts/presentation-inventory.test.ts
  bun test scripts/salesforce-campaign-observer.test.ts scripts/observed-lifecycle-component.test.ts scripts/observe-marketplace-lifecycle.test.ts
  cd scripts/agent-validation-runtime
  bun test .
) || exit 1

bun test tests/integration-lifecycle.test.ts tests/firecrawl-status.test.ts tests/ghostty-probe.test.ts tests/zoom-presentation.test.ts tests/terraform-lifecycle.test.ts || {
  echo "FATAL: marketplace integration lifecycle tests failed" >&2
  exit 1
}

# The gate never calls a real cloud CLI.
#
# The runner ships aws, az, gcloud and gh, so the integration cases — the ones deliberately
# gated on a binary being present — would otherwise fire live commands against whatever
# credentials and network the runner happens to have. There is nothing to learn from that
# here: CI has no cloud account, so those tests assert only that an unauthenticated CLI
# answers, while importing every hang and rate limit the network can offer.
#
# Removing the binaries from PATH makes each of them skip, visibly. They still run for real
# on a developer machine, which is where a CLI and credentials actually exist.
#
# Exclusion is per BINARY, not per directory. Dropping whole directories looked simpler and
# broke the runner immediately: `gh` lives in /usr/bin there, so the whole of /usr/bin went,
# taking dirname, basename and everything else with it. On a Mac the CLIs sit in
# /opt/homebrew/bin next to bun, so the flaw was invisible locally.
CLI_NAMES=(aws az gcloud gh glab sf)
SANITIZED_BIN="$(mktemp -d)"

IFS=':' read -r -a _path_entries <<<"$PATH"
for _entry in "${_path_entries[@]}"; do
  [ -d "$_entry" ] || continue
  _links=()
  for _exe in "$_entry"/*; do
    [ -f "$_exe" ] && [ -x "$_exe" ] || continue
    _name="${_exe##*/}"
    for _cli in "${CLI_NAMES[@]}"; do
      [ "$_name" = "$_cli" ] && continue 2
    done
    # First one wins, which preserves the precedence the original PATH had.
    [ -e "$SANITIZED_BIN/$_name" ] || _links+=("$_exe")
  done
  # Creating one process per executable made this setup take minutes on developer
  # workstations with large PATH directories. ln accepts multiple sources when the final
  # argument is a directory, so preserve the same links with one process per PATH entry.
  if [ "${#_links[@]}" -gt 0 ]; then
    ln -s "${_links[@]}" "$SANITIZED_BIN" || {
      echo "FATAL: could not construct the sanitised plugin-test PATH" >&2
      exit 2
    }
  fi
done
export PATH="$SANITIZED_BIN"

# Fail loudly rather than run a gate that is quietly not what it claims to be.
for _cli in "${CLI_NAMES[@]}"; do
  if command -v "$_cli" >/dev/null 2>&1; then
    printf 'FATAL: %s is still on PATH at %s after sanitising\n' "$_cli" "$(command -v "$_cli")" >&2
    exit 2
  fi
done
for _needed in bun jq git bash dirname basename; do
  command -v "$_needed" >/dev/null 2>&1 || {
    printf 'FATAL: sanitising PATH lost %s\n' "$_needed" >&2
    exit 2
  }
done

failed=()

for suite in plugins/*/scripts/tests/run-tests.sh; do
  [ -f "$suite" ] || continue
  plugin="$(basename "$(dirname "$(dirname "$(dirname "$suite")")")")"
  printf '\n==> %s\n' "$plugin"

  ok=0
  bash "$suite" || ok=1

  # Only run bun tests where the plugin actually has some.
  if find "plugins/$plugin" -name '*.test.ts' -not -path '*/node_modules/*' -print -quit | grep -q .; then
    # Every Bun-tested plugin must declare an exact reproducible dependency graph. Without
    # a lockfile, imports can resolve from workstation leftovers and hide a broken checkout.
    if [ ! -f "plugins/$plugin/bun.lock" ]; then
      printf 'FATAL: %s has Bun tests but no bun.lock\n' "$plugin" >&2
      exit 1
    fi

    (cd "plugins/$plugin" && bun test .) || ok=1
  fi

  [ "$ok" -ne 0 ] && failed+=("$plugin")
done

if [ "${#failed[@]}" -gt 0 ]; then
  printf '\nFAILED: %s\n' "${failed[*]}" >&2
  exit 1
fi

# Keep the chosen host linked while the cloud-CLI stubs exercise the same tests.
bash scripts/check-tests-are-hermetic.sh || exit 1

printf '\nAll plugin suites passed.\n'
