#!/usr/bin/env bash
# Shell acceptance tests for the artex plugin. Sourced by scripts/tests/run-tests.sh.
set -euo pipefail

plugin_root="${PLUGIN_ROOT:-}"

test_manifest_versions_agree() {
  local package_version plugin_version package_xcsh plugin_xcsh
  package_version=$(jq -r '.version' "$plugin_root/package.json")
  plugin_version=$(jq -r '.version' "$plugin_root/.xcsh-plugin/plugin.json")
  package_xcsh=$(jq -r '.xcsh.version' "$plugin_root/package.json")
  plugin_xcsh=$(jq -r '.xcsh.version' "$plugin_root/.xcsh-plugin/plugin.json")
  [ "$package_version" = "$plugin_version" ] || {
    echo "package.json version $package_version != plugin.json version $plugin_version"
    return 1
  }
  [ "$package_version" = "$package_xcsh" ] || {
    echo "package.json xcsh.version $package_xcsh != $package_version"
    return 1
  }
  [ "$package_version" = "$plugin_xcsh" ] || {
    echo "plugin.json xcsh.version $plugin_xcsh != $package_version"
    return 1
  }
}

test_manifest_declares_the_artex_integration() {
  local mode integration
  mode=$(jq -r '.lifecycle.mode' "$plugin_root/.xcsh-plugin/plugin.json")
  integration=$(jq -r '.lifecycle.integrations[0]' "$plugin_root/.xcsh-plugin/plugin.json")
  [ "$mode" = "integrated" ] || {
    echo "lifecycle.mode is $mode, expected integrated"
    return 1
  }
  [ "$integration" = "artex" ] || {
    echo "lifecycle integration is $integration, expected artex"
    return 1
  }
  grep -q "id: 'artex'" "$plugin_root/src/index.ts" || {
    echo "src/index.ts does not register the artex integration"
    return 1
  }
}

test_setup_plan_and_credentials_are_declared() {
  local requirements token
  requirements=$(jq -r '.lifecycle.requirements | length' "$plugin_root/.xcsh-plugin/plugin.json")
  [ "$requirements" -ge 1 ] || {
    echo "lifecycle.requirements is empty"
    return 1
  }
  grep -q 'setup: defaultSetupPlan(SETUP_SCRIPT)' "$plugin_root/src/index.ts" || {
    echo "the registration does not declare a setup plan"
    return 1
  }
  grep -q 'requiredEnvironment: \[\]' "$plugin_root/src/setup/plan.ts" || {
    echo "setup still requires an exported environment variable"
    return 1
  }
  token=$(grep -c 'ARTEX_TOKEN' "$plugin_root/src/client.ts" || true)
  [ "$token" -ge 1 ] || {
    echo "the client does not accept ARTEX_TOKEN"
    return 1
  }
}

test_catalog_covers_every_layer() {
  local missing=0
  for suite in waf api bot rate_limit ddos_l7 csd malicious_user malware; do
    grep -q "suite: '$suite'" "$plugin_root/src/catalog/v2.ts" || {
      echo "catalog has no payload for suite $suite"
      missing=1
    }
  done
  [ "$missing" -eq 0 ]
}
