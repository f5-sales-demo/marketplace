#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT=$(cd "$(dirname "$0")/.." && pwd)
CHECK="$REPO_ROOT/scripts/check-plugin-runtime-dependencies.sh"
RUNNER="$REPO_ROOT/scripts/run-plugin-tests.sh"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

pass() {
  echo "PASS: $1"
}

fail() {
  echo "FAIL: $1" >&2
  exit 1
}

copy_runtime_state() {
  local destination="$1"
  mkdir -p "$destination/plugins"
  for plugin in aws azure gcloud platform github gitlab salesforce; do
    mkdir -p "$destination/plugins/$plugin/.xcsh-plugin"
    cp "$REPO_ROOT/plugins/$plugin/.xcsh-plugin/plugin.json" "$destination/plugins/$plugin/.xcsh-plugin/plugin.json"
    cp "$REPO_ROOT/plugins/$plugin/package.json" "$destination/plugins/$plugin/package.json"
    cp "$REPO_ROOT/plugins/$plugin/bun.lock" "$destination/plugins/$plugin/bun.lock"
  done
}

GOOD="$WORK/good"
copy_runtime_state "$GOOD"
if REPO_ROOT="$GOOD" bash "$CHECK" >/dev/null; then
  pass "current runtime manifests and locks pass"
else
  fail "current runtime manifests and locks must pass"
fi

LATEST="$WORK/latest-development"
copy_runtime_state "$LATEST"
jq '.devDependencies["@f5-sales-demo/xcsh"] = "23.9.3"' \
  "$LATEST/plugins/aws/package.json" >"$LATEST/package.tmp"
mv "$LATEST/package.tmp" "$LATEST/plugins/aws/package.json"
sed 's/@f5-sales-demo\/xcsh@23\.5\.1/@f5-sales-demo\/xcsh@23.9.3/g; s/@f5-sales-demo\/pi-utils@23\.5\.1/@f5-sales-demo\/pi-utils@23.9.3/g' \
  "$LATEST/plugins/aws/bun.lock" >"$LATEST/lock.tmp"
mv "$LATEST/lock.tmp" "$LATEST/plugins/aws/bun.lock"
if REPO_ROOT="$LATEST" bash "$CHECK" >/dev/null; then
  pass "latest development pin is independent of minimum peer"
else
  fail "latest development pin must pass with original minimum peer"
fi

STALE="$WORK/stale-development"
copy_runtime_state "$STALE"
jq '.devDependencies["@f5-sales-demo/xcsh"] = "23.9.2"' \
  "$STALE/plugins/aws/package.json" >"$STALE/package.tmp"
mv "$STALE/package.tmp" "$STALE/plugins/aws/package.json"
if REPO_ROOT="$STALE" bash "$CHECK" >/dev/null 2>&1; then
  fail "an unqualified intermediate development pin must fail"
else
  pass "unqualified intermediate development pin fails"
fi

CONFIGURATION="$WORK/salesforce-configuration-runtime"
copy_runtime_state "$CONFIGURATION"
jq '.minimumRuntimeVersion = "25.2.0"' \
  "$CONFIGURATION/plugins/salesforce/.xcsh-plugin/plugin.json" >"$CONFIGURATION/plugin.tmp"
mv "$CONFIGURATION/plugin.tmp" "$CONFIGURATION/plugins/salesforce/.xcsh-plugin/plugin.json"
jq '.devDependencies["@f5-sales-demo/xcsh"] = "25.2.0"
    | .devDependencies["@f5-sales-demo/pi-utils"] = "25.2.0"
    | .peerDependencies["@f5-sales-demo/xcsh"] = ">=25.2.0"
    | .peerDependencies["@f5-sales-demo/pi-utils"] = ">=25.2.0"' \
  "$CONFIGURATION/plugins/salesforce/package.json" >"$CONFIGURATION/package.tmp"
mv "$CONFIGURATION/package.tmp" "$CONFIGURATION/plugins/salesforce/package.json"
sed 's/@f5-sales-demo\/xcsh@23\.8\.0/@f5-sales-demo\/xcsh@25.2.0/g; s/@f5-sales-demo\/pi-utils@23\.8\.0/@f5-sales-demo\/pi-utils@25.2.0/g; s/@anthropic-ai\/sdk@0\.124\.0/@anthropic-ai\/sdk@1.14.0/g; s/@agentclientprotocol\/sdk@1\.4\.0/@agentclientprotocol\/sdk@2.6.0/g; s/@google\/genai@2\.21\.0/@google\/genai@3.3.0/g' \
  "$CONFIGURATION/plugins/salesforce/bun.lock" >"$CONFIGURATION/lock.tmp"
mv "$CONFIGURATION/lock.tmp" "$CONFIGURATION/plugins/salesforce/bun.lock"
if REPO_ROOT="$CONFIGURATION" bash "$CHECK" >/dev/null; then
  pass "Salesforce reviewed configuration runtime is isolated from retained plugin graphs"
else
  fail "Salesforce reviewed configuration runtime must pass without upgrading other plugins"
fi
sed 's/@agentclientprotocol\/sdk@2\.6\.0/@agentclientprotocol\/sdk@1.4.0/g' \
  "$CONFIGURATION/plugins/salesforce/bun.lock" >"$CONFIGURATION/lock.tmp"
mv "$CONFIGURATION/lock.tmp" "$CONFIGURATION/plugins/salesforce/bun.lock"
if REPO_ROOT="$CONFIGURATION" bash "$CHECK" >/dev/null 2>&1; then
  fail "Salesforce new runtime with stale ACP dependencies must fail"
else
  pass "Salesforce new runtime rejects a stale dependency graph"
fi

BAD_MANIFEST="$WORK/bad-manifest"
copy_runtime_state "$BAD_MANIFEST"
jq '.peerDependencies["@f5-sales-demo/xcsh"] = ">=1.0.0"' \
  "$BAD_MANIFEST/plugins/aws/package.json" >"$BAD_MANIFEST/package.json.tmp"
mv "$BAD_MANIFEST/package.json.tmp" "$BAD_MANIFEST/plugins/aws/package.json"
if REPO_ROOT="$BAD_MANIFEST" bash "$CHECK" >/dev/null 2>&1; then
  fail "a broad xcsh peer range must fail"
else
  pass "a broad xcsh peer range fails"
fi

OLD_PRESENTATION_API="$WORK/old-github-advisory-api"
copy_runtime_state "$OLD_PRESENTATION_API"
jq '.peerDependencies["@f5-sales-demo/xcsh"] = ">=23.3.3"' \
  "$OLD_PRESENTATION_API/plugins/github/package.json" >"$OLD_PRESENTATION_API/package.json.tmp"
mv "$OLD_PRESENTATION_API/package.json.tmp" "$OLD_PRESENTATION_API/plugins/github/package.json"
if REPO_ROOT="$OLD_PRESENTATION_API" bash "$CHECK" >/dev/null 2>&1; then
  fail "a GitHub peer range predating the presentation API must fail"
else
  pass "a GitHub peer range predating the presentation API fails"
fi

BAD_MINIMUM="$WORK/bad-minimum"
copy_runtime_state "$BAD_MINIMUM"
jq '.minimumRuntimeVersion = "99.0.0"' "$BAD_MINIMUM/plugins/salesforce/.xcsh-plugin/plugin.json" >"$BAD_MINIMUM/plugin.tmp"
mv "$BAD_MINIMUM/plugin.tmp" "$BAD_MINIMUM/plugins/salesforce/.xcsh-plugin/plugin.json"
if REPO_ROOT="$BAD_MINIMUM" bash "$CHECK" >/dev/null 2>&1; then
  fail "a runtime pin below the declared minimum must fail"
else
  pass "a runtime pin below the declared minimum fails"
fi

BAD_RUNTIME_IMPORT="$WORK/bad-runtime-import"
copy_runtime_state "$BAD_RUNTIME_IMPORT"
mkdir -p "$BAD_RUNTIME_IMPORT/plugins/github/src"
printf '%s\n' "const typebox = await import('@sinclair/typebox');" \
  >"$BAD_RUNTIME_IMPORT/plugins/github/src/runtime.ts"
if REPO_ROOT="$BAD_RUNTIME_IMPORT" bash "$CHECK" >/dev/null 2>&1; then
  fail "a plugin runtime import of a development-only package must fail"
else
  pass "a plugin runtime import of a development-only package fails"
fi

BAD_LOCK="$WORK/bad-lock"
copy_runtime_state "$BAD_LOCK"
sed 's/@anthropic-ai\/sdk@0\.124\.0/@anthropic-ai\/sdk@0.78.0/' \
  "$BAD_LOCK/plugins/azure/bun.lock" >"$BAD_LOCK/bun.lock.tmp"
mv "$BAD_LOCK/bun.lock.tmp" "$BAD_LOCK/plugins/azure/bun.lock"
if REPO_ROOT="$BAD_LOCK" bash "$CHECK" >/dev/null 2>&1; then
  fail "an obsolete provider SDK lock must fail"
else
  pass "an obsolete provider SDK lock fails"
fi

MIXED_LOCK="$WORK/mixed-lock"
copy_runtime_state "$MIXED_LOCK"
sed 's/"@anthropic-ai\/sdk@0\.124\.0"/"@anthropic-ai\/sdk@0.124.0", "@anthropic-ai\/sdk@0.78.0"/' \
  "$MIXED_LOCK/plugins/azure/bun.lock" >"$MIXED_LOCK/bun.lock.tmp"
mv "$MIXED_LOCK/bun.lock.tmp" "$MIXED_LOCK/plugins/azure/bun.lock"
if REPO_ROOT="$MIXED_LOCK" bash "$CHECK" >/dev/null 2>&1; then
  fail "mixed current and obsolete provider SDK locks must fail"
else
  pass "mixed current and obsolete provider SDK locks fail"
fi

BAD_INSTALL="$WORK/bad-install"
copy_runtime_state "$BAD_INSTALL"
mkdir -p "$BAD_INSTALL/plugins/gitlab/node_modules/@f5-sales-demo/xcsh"
printf '{"version":"19.70.1"}\n' \
  >"$BAD_INSTALL/plugins/gitlab/node_modules/@f5-sales-demo/xcsh/package.json"
if REPO_ROOT="$BAD_INSTALL" bash "$CHECK" >/dev/null 2>&1; then
  fail "a stale physical dependency installation must fail"
else
  pass "a stale physical dependency installation fails"
fi

MISSING_TYPEBOX="$WORK/missing-typebox"
copy_runtime_state "$MISSING_TYPEBOX"
AWS_NODE_MODULES="$MISSING_TYPEBOX/plugins/aws/node_modules"
mkdir -p \
  "$AWS_NODE_MODULES/@f5-sales-demo/xcsh" \
  "$AWS_NODE_MODULES/@f5-sales-demo/pi-utils" \
  "$AWS_NODE_MODULES/@anthropic-ai/sdk" \
  "$AWS_NODE_MODULES/@agentclientprotocol/sdk" \
  "$AWS_NODE_MODULES/@google/genai" \
  "$AWS_NODE_MODULES/bun-types"
printf '{"version":"23.5.1"}\n' >"$AWS_NODE_MODULES/@f5-sales-demo/xcsh/package.json"
printf '{"version":"23.5.1"}\n' >"$AWS_NODE_MODULES/@f5-sales-demo/pi-utils/package.json"
printf '{"version":"0.124.0"}\n' >"$AWS_NODE_MODULES/@anthropic-ai/sdk/package.json"
printf '{"version":"1.4.0"}\n' >"$AWS_NODE_MODULES/@agentclientprotocol/sdk/package.json"
printf '{"version":"2.21.0"}\n' >"$AWS_NODE_MODULES/@google/genai/package.json"
printf '{"version":"1.4.4"}\n' >"$AWS_NODE_MODULES/bun-types/package.json"
if REPO_ROOT="$MISSING_TYPEBOX" bash "$CHECK" >/dev/null 2>&1; then
  fail "a physical installation missing TypeBox must fail"
else
  pass "a physical installation missing TypeBox fails"
fi

# Resolve the provider used by the AI runtime, including isolated Bun graphs.
NESTED_SDK="$WORK/nested-sdk"
copy_runtime_state "$NESTED_SDK"
NESTED_MODULES="$NESTED_SDK/plugins/aws/node_modules"
cp -R "$AWS_NODE_MODULES" "$NESTED_MODULES"
mkdir -p "$NESTED_MODULES/@sinclair/typebox" "$NESTED_MODULES/@f5-sales-demo/pi-ai/node_modules/@anthropic-ai/sdk"
printf '{"version":"0.34.52"}\n' >"$NESTED_MODULES/@sinclair/typebox/package.json"
nested_runtime=$(jq -er '.devDependencies["@f5-sales-demo/xcsh"]' "$NESTED_SDK/plugins/aws/package.json")
printf '{"version":"%s"}\n' "$nested_runtime" >"$NESTED_MODULES/@f5-sales-demo/xcsh/package.json"
printf '{"version":"%s"}\n' "$nested_runtime" >"$NESTED_MODULES/@f5-sales-demo/pi-utils/package.json"
printf '{"version":"%s"}\n' "$nested_runtime" >"$NESTED_MODULES/@f5-sales-demo/pi-ai/package.json"
printf '{"version":"0.124.0"}\n' >"$NESTED_MODULES/@f5-sales-demo/pi-ai/node_modules/@anthropic-ai/sdk/package.json"
printf '{"version":"0.125.0"}\n' >"$NESTED_MODULES/@anthropic-ai/sdk/package.json"
if REPO_ROOT="$NESTED_SDK" bash "$CHECK" >/dev/null 2>&1; then
  pass "isolated AI provider dependency wins over an unrelated hoisted SDK"
else
  fail "isolated AI provider dependencies must resolve in their runtime context"
fi
printf '{"version":"0.124.0"}\n' >"$NESTED_MODULES/@anthropic-ai/sdk/package.json"
printf '{"version":"0.125.0"}\n' >"$NESTED_MODULES/@f5-sales-demo/pi-ai/node_modules/@anthropic-ai/sdk/package.json"
if REPO_ROOT="$NESTED_SDK" bash "$CHECK" >/dev/null 2>&1; then
  fail "an obsolete isolated provider must fail even when a matching SDK is hoisted"
else
  pass "an obsolete isolated provider cannot hide behind a matching hoisted SDK"
fi

mkdir -p "$BAD_INSTALL/scripts" "$BAD_INSTALL/plugins/aws/scripts/tests"
cp "$RUNNER" "$BAD_INSTALL/scripts/run-plugin-tests.sh"
mkdir -p "$BAD_INSTALL/scripts/agent-validation-runtime" "$BAD_INSTALL/docs"
touch "$BAD_INSTALL/scripts/agent-validation-runtime/bun.lock"
touch "$BAD_INSTALL/docs/marketplace-presentation-todo.md"
printf '%s\n' '{"dependencies":{"@f5-sales-demo/xcsh":"latest"}}' >"$BAD_INSTALL/scripts/agent-validation-runtime/package.json"

# Exercise the runner's host binding without installing or executing a real package.
mkdir -p "$BAD_INSTALL/current-xcsh" "$BAD_INSTALL/test-bin"
printf '%s\n' '{"name":"@f5-sales-demo/xcsh","version":"99.0.0"}' >"$BAD_INSTALL/current-xcsh/package.json"
cat >"$BAD_INSTALL/plugins/aws/scripts/tests/run-tests.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
[ "$(readlink plugins/aws/node_modules/@f5-sales-demo/xcsh)" = "$XCSH_TEST_RUNTIME_ROOT" ]
touch "$RUNNER_TEST_MARKER"
EOF
cat >"$BAD_INSTALL/test-bin/bun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  install)
    [[ " $* " == *" --frozen-lockfile "* ]]
    mkdir -p node_modules/@f5-sales-demo/xcsh
    printf '%s\n' '{"version":"1.0.0"}' >node_modules/@f5-sales-demo/xcsh/package.json
    ;;
  scripts/validate-agent-permissions.ts)
    [ "$XCSH_VALIDATION_PACKAGE" = "$XCSH_TEST_RUNTIME_ROOT/package.json" ]
    ;;
  test) ;;
  *) exit 2 ;;
esac
EOF
cat >"$BAD_INSTALL/test-bin/python3" <<'EOF'
#!/usr/bin/env bash
exit 0
EOF
cat >"$BAD_INSTALL/scripts/check-tests-are-hermetic.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
[ "$(readlink plugins/aws/node_modules/@f5-sales-demo/xcsh)" = "$XCSH_TEST_RUNTIME_ROOT" ]
touch "$RUNNER_HERMETIC_TEST_MARKER"
EOF
chmod +x "$BAD_INSTALL/test-bin/"*
if ! PATH="$BAD_INSTALL/test-bin:$PATH" XCSH_TEST_RUNTIME_ROOT="$BAD_INSTALL/current-xcsh" \
  RUNNER_TEST_MARKER="$BAD_INSTALL/suite-ran" RUNNER_HERMETIC_TEST_MARKER="$BAD_INSTALL/hermetic-ran" \
  bash "$BAD_INSTALL/scripts/run-plugin-tests.sh" >"$BAD_INSTALL/runner.log" 2>&1; then
  cat "$BAD_INSTALL/runner.log" >&2
  fail "the plugin runner must test against the selected current host"
fi
if [[ -e "$BAD_INSTALL/suite-ran" && -e "$BAD_INSTALL/hermetic-ran" ]]; then
  pass "plugin and hermetic tests use the same current host"
else
  fail "the plugin runner skipped a test lane"
fi
if [[ "$(jq -r .version "$BAD_INSTALL/plugins/aws/node_modules/@f5-sales-demo/xcsh/package.json")" == "1.0.0" ]]; then
  pass "the plugin runner restores the dependency link after testing"
else
  fail "the plugin runner changed the dependency after testing"
fi
