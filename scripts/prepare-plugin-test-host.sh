#!/usr/bin/env bash
# Prepare an exact revision of the current xcsh development host in runner scratch.
set -euo pipefail

repository=https://github.com/f5-sales-demo/xcsh.git
branch="${XCSH_DEVELOPMENT_BRANCH:-main}"
git check-ref-format "refs/heads/$branch"
reference="refs/heads/$branch"
remote_head=$(git ls-remote --heads "$repository" "$reference")
if [[ -z "$remote_head" && "$branch" != main ]]; then
  reference=refs/heads/main
  remote_head=$(git ls-remote --heads "$repository" "$reference")
fi
read -r revision reported_ref <<<"$remote_head"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ || "$reported_ref" != "$reference" ]]; then
  printf 'Could not resolve xcsh development ref %s\n' "$reference" >&2
  exit 1
fi

scratch=$(mktemp -d "${RUNNER_TEMP:?}/xcsh-plugin-host.XXXXXXXX")
trap 'rm -rf -- "$scratch"' ERR
git -C "$scratch" init --quiet
git -C "$scratch" fetch --quiet --depth 1 "$repository" "$revision"
git -C "$scratch" checkout --quiet --detach FETCH_HEAD
test "$(git -C "$scratch" rev-parse HEAD)" = "$revision"
(
  cd "$scratch"
  PUPPETEER_SKIP_DOWNLOAD=true bash scripts/ci-bun-install.sh
  bun scripts/ensure-dev-native.ts
)
printf 'Validation host: %s %s\n' "$reference" "$revision"
{
  printf 'XCSH_TEST_RUNTIME_ROOT=%s/packages/coding-agent\n' "$scratch"
  printf 'XCSH_TEST_RUNTIME_COMMIT=%s\n' "$revision"
  printf 'XCSH_TEST_RUNTIME_SCRATCH=%s\n' "$scratch"
} >>"${GITHUB_ENV:?}"
