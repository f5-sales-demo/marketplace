#!/usr/bin/env bash
set -euo pipefail

SOURCE_ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORKFLOW="$SOURCE_ROOT/.github/workflows/validate-plugins.yml"
INSTALLER="$SOURCE_ROOT/scripts/install-ci-bun.sh"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

pass() {
  echo "PASS: $1"
}

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

if grep -Fq 'bun_version=1.5.0' "$INSTALLER"; then
  pass "plugin CI uses current Bun 1.5.0"
else
  fail "plugin CI must use current Bun 1.5.0"
fi

if grep -Fq 'run: ./scripts/install-ci-bun.sh' "$WORKFLOW" &&
  ! grep -Fq 'oven-sh/setup-bun' "$WORKFLOW"; then
  pass "plugin CI uses the repository-owned Bun installer"
else
  fail "plugin CI must avoid setup-bun's shared runner-home installation"
fi

if [ -x "$INSTALLER" ] &&
  grep -Fq 'RUNNER_TEMP' "$INSTALLER" &&
  grep -Fq 'a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e' \
    "$INSTALLER" &&
  grep -Fq '24f0230bcb70747cf48920197a22ba4e057d67636381a3a764b6a77f7062f159' \
    "$INSTALLER"; then
  pass "Bun installer binds the verified artifact to runner temp"
else
  fail "Bun installer must be executable and verify the pinned artifact in runner temp"
fi

if grep -Fq 'node_gyp_version=13.0.2' "$INSTALLER" &&
  grep -Fq 'add --global --exact "node-gyp@${node_gyp_version}"' "$INSTALLER" &&
  grep -Fq 'node_gyp_actual=' "$INSTALLER"; then
  pass "Bun installer provides a pinned node-gyp outside the persistent runner home"
else
  fail "Bun installer must install and verify pinned node-gyp in runner temp"
fi

missing_locks=()
for plugin_dir in "$SOURCE_ROOT"/plugins/*; do
  if find "$plugin_dir" -name '*.test.ts' -not -path '*/node_modules/*' -print -quit | grep -q . &&
    [ ! -f "$plugin_dir/bun.lock" ]; then
    missing_locks+=("${plugin_dir##*/}")
  fi
done
if [ "${#missing_locks[@]}" -eq 0 ]; then
  pass "every Bun-tested plugin has a frozen lockfile"
else
  fail "Bun-tested plugins are missing lockfiles: ${missing_locks[*]}"
fi

new_fixture() {
  local name="$1"
  local root="$WORK/$name"
  mkdir -p \
    "$root/scripts" \
    "$root/plugins/demo/scripts/tests" \
    "$root/plugins/demo/test" \
    "$root/bin" \
    "$root/tools" \
    "$root/state" "$root/runtime" "$root/scripts/agent-validation-runtime"
  cp "$SOURCE_ROOT/scripts/run-plugin-tests.sh" "$root/scripts/run-plugin-tests.sh"
  cp "$SOURCE_ROOT/scripts/check-plugin-runtime-dependencies.sh" \
    "$root/scripts/check-plugin-runtime-dependencies.sh"
  for plugin in aws azure gcloud platform github gitlab salesforce terraform; do
    mkdir -p "$root/plugins/$plugin/.xcsh-plugin"
    cp "$SOURCE_ROOT/plugins/$plugin/.xcsh-plugin/plugin.json" "$root/plugins/$plugin/.xcsh-plugin/plugin.json"
    cp "$SOURCE_ROOT/plugins/$plugin/package.json" "$root/plugins/$plugin/package.json"
    cp "$SOURCE_ROOT/plugins/$plugin/bun.lock" "$root/plugins/$plugin/bun.lock"
  done
  touch "$root/scripts/agent-validation-runtime/bun.lock"
  printf '%s\n' '{"name":"@f5-sales-demo/xcsh","version":"99.0.0"}' >"$root/runtime/package.json"
  printf '#!/bin/sh\nexit 0\n' >"$root/plugins/demo/scripts/tests/run-tests.sh"
  printf 'test("demo", () => {});\n' >"$root/plugins/demo/test/demo.test.ts"
  printf '#!/bin/sh\nset -eu\nprintf "%%s|%%s\\n" "$*" "${PUPPETEER_SKIP_DOWNLOAD:-}" >>"$TEST_STATE/calls"\nif [ "${1:-}" = install ]; then exit "${INSTALL_EXIT:-0}"; fi\nif [ "${1:-}" = test ]; then touch "$TEST_STATE/test-ran"; fi\n' >"$root/bin/bun"
  chmod +x "$root/bin/bun" "$root/plugins/demo/scripts/tests/run-tests.sh"
  for tool in bash basename dirname find git grep jq ln mkdir mktemp mv readlink rm sort; do
    ln -s "$(command -v "$tool")" "$root/tools/$tool"
  done
  printf '%s\n' "$root"
}

INSTALL_FAILURE=$(new_fixture install-failure)
printf '{"lockfileVersion":2}\n' >"$INSTALL_FAILURE/plugins/demo/bun.lock"
if PATH="$INSTALL_FAILURE/bin:$INSTALL_FAILURE/tools" \
  XCSH_TEST_RUNTIME_ROOT="$INSTALL_FAILURE/runtime" TEST_STATE="$INSTALL_FAILURE/state" INSTALL_EXIT=9 \
  bash "$INSTALL_FAILURE/scripts/run-plugin-tests.sh" >/dev/null 2>&1; then
  fail "an install failure must fail the runner"
fi
if [ -e "$INSTALL_FAILURE/state/test-ran" ]; then
  fail "bun tests must not run after an install failure"
else
  pass "an install failure stops before bun tests"
fi
if grep -Eq 'install( --force)? --frozen-lockfile( --ignore-scripts)?\|(true|1)' "$INSTALL_FAILURE/state/calls"; then
  pass "dependency installs disable browser downloads"
else
  fail "dependency installs must set PUPPETEER_SKIP_DOWNLOAD=true"
fi

MISSING_LOCK=$(new_fixture missing-lock)
if PATH="$MISSING_LOCK/bin:$MISSING_LOCK/tools" XCSH_TEST_RUNTIME_ROOT="$MISSING_LOCK/runtime" TEST_STATE="$MISSING_LOCK/state" \
  bash "$MISSING_LOCK/scripts/run-plugin-tests.sh" >"$MISSING_LOCK/state/failure.log" 2>&1; then
  fail "a Bun-tested plugin without a lockfile must fail the runner"
fi
if ! grep -Fq 'FATAL: demo has Bun tests but no bun.lock' "$MISSING_LOCK/state/failure.log"; then
  fail "a missing lockfile must fail at the actual lock precondition"
fi
if [ -e "$MISSING_LOCK/state/calls" ]; then
  fail "a missing lockfile must stop before dependency installation"
fi
if [ -e "$MISSING_LOCK/state/test-ran" ]; then
  fail "bun tests must not run without a lockfile"
else
  pass "a missing lockfile stops before bun tests"
fi

# Exercise the runner's actual final lane without repeating unrelated plugin suites.
# A failing hermetic check must not fall through to the success message.
sed -n '/^# Keep the chosen host linked/,$p' \
  "$SOURCE_ROOT/scripts/run-plugin-tests.sh" >"$WORK/minimum-tail.sh"
test -s "$WORK/minimum-tail.sh" || fail "hermetic lane is missing"
mkdir -p "$WORK/minimum-bin"
printf '#!/bin/sh\nexit 7\n' >"$WORK/minimum-bin/bash"
chmod +x "$WORK/minimum-bin/bash"
if PATH="$WORK/minimum-bin:$PATH" "$(command -v bash)" "$WORK/minimum-tail.sh" >"$WORK/minimum.log" 2>&1; then
  fail "a hermetic failure must fail the runner"
fi
if grep -Fq 'All plugin suites passed.' "$WORK/minimum.log"; then
  fail "a hermetic failure must not print success"
fi
pass "a hermetic failure stops the runner before success"

# Exercise the actual exit trap with the same restricted PATH as the plugin suites.
sed -n '/^# Keep the plugin dependency graphs frozen\./,/^trap cleanup EXIT/p' \
  "$SOURCE_ROOT/scripts/run-plugin-tests.sh" >"$WORK/cleanup-driver.sh"
cat >>"$WORK/cleanup-driver.sh" <<'EOF'
linked="$CLEANUP_FIXTURE/xcsh"
mkdir "$linked" "$XCSH_TEST_RUNTIME_ROOT"
printf '%s\n' frozen-install > "$linked/identity"
mv "$linked" "$TEST_DEPS/host-0"
ln -s "$XCSH_TEST_RUNTIME_ROOT" "$linked"
HOST_LINKS+=("$linked")
SANITIZED_BIN=$(mktemp -d)
printf '%s\n' "$TEST_DEPS" "$SANITIZED_BIN" > "$CLEANUP_FIXTURE/temporary-paths"
export PATH="$SANITIZED_BIN"
exit 7
EOF
mkdir "$WORK/cleanup-fixture"
status=0
TMPDIR="$WORK/cleanup-fixture" CLEANUP_FIXTURE="$WORK/cleanup-fixture" \
  XCSH_TEST_RUNTIME_ROOT="$WORK/cleanup-fixture/host" \
  bash "$WORK/cleanup-driver.sh" >"$WORK/cleanup.log" 2>&1 || status=$?
if [ "$status" -ne 7 ] || [ -L "$WORK/cleanup-fixture/xcsh" ] ||
  ! grep -Fxq frozen-install "$WORK/cleanup-fixture/xcsh/identity"; then
  cat "$WORK/cleanup.log" >&2
  fail "exit under the hermetic PATH must restore the original SDK and preserve the failure status"
fi
while IFS= read -r temp_path; do
  [ ! -e "$temp_path" ] || fail "test runner left a scratch directory"
done <"$WORK/cleanup-fixture/temporary-paths"
pass "exit under the hermetic PATH restores the original SDK and removes scratch"
