#!/usr/bin/env bash
# pre-commit-local.sh — repository-specific pre-commit hooks.
#
# Dispatched by the `local-hooks` entry in .pre-commit-config.yaml, which runs this
# file only when it exists and is executable (`if [ -x scripts/pre-commit-local.sh ]`).
# Add repo-local hook invocations here.
#
# NOTE: the pre-commit framework must be installed for this to run on commit —
# `pre-commit install` (see CONTRIBUTING.md). The authoritative enforcement is the
# CI gate (scripts/check-version-bumps.sh, run by .github/workflows/validate-plugins.yml);
# this hook is the local convenience that patch-bumps automatically so you rarely hit it.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

TRACKER_REL="docs/marketplace-presentation-todo.md"
TRACKER="$REPO_ROOT/$TRACKER_REL"
refresh_tracker=false
while IFS= read -r staged_file; do
  case "$staged_file" in
  plugins/* | "$TRACKER_REL")
    refresh_tracker=true
    break
    ;;
  esac
done < <(git -C "$REPO_ROOT" diff --cached --name-only)

# Preserve unstaged user work before either the version writer or generator runs.
if $refresh_tracker && [[ -f "$TRACKER" ]]; then
  if ! git -C "$REPO_ROOT" diff --quiet -- "$TRACKER_REL"; then
    echo "Tracker has unstaged changes; stage or preserve them before committing." >&2
    exit 1
  fi
fi

# Auto patch-bump any plugin whose content files are staged (unless already bumped).
"$REPO_ROOT/scripts/auto-bump-version.sh"

# Tracker fingerprints include release manifests. Generate after the final bump,
# and stop the commit if verification fails rather than staging stale evidence.
if $refresh_tracker && [[ -f "$TRACKER" ]]; then
  (
    cd "$REPO_ROOT"
    TRACKER_ACTION=update bun test scripts/presentation-inventory.test.ts
  )
  git -C "$REPO_ROOT" add -- "$TRACKER_REL"
fi
