#!/usr/bin/env bash
set -euo pipefail

# shellcheck disable=SC1091
. /etc/os-release
if [[ "${ID:-}" != ubuntu || "${VERSION_ID:-}" != 24.04 ]]; then
  printf '%s\n' 'Automatic Chrome Console dependency installation requires Ubuntu 24.04.' >&2
  exit 1
fi

install_packages() {
  if ! sudo -n true; then
    printf '%s\n' 'Chrome Console setup needs passwordless sudo for Ubuntu packages.' >&2
    exit 1
  fi
  sudo -n env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get -o DPkg::Lock::Timeout=120 install --yes "$@" </dev/null
}

case "${1:-}" in
display)
  if command -v Xvfb >/dev/null && command -v xauth >/dev/null; then exit 0; fi
  install_packages xvfb xauth
  ;;
chrome)
  if command -v google-chrome >/dev/null || command -v google-chrome-stable >/dev/null; then exit 0; fi
  if [[ "$(dpkg --print-architecture)" != amd64 ]]; then
    printf '%s\n' 'Install a compatible Chrome browser for this architecture, then retry setup.' >&2
    exit 1
  fi
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 180 \
    --output "$scratch/google-chrome-stable.deb" \
    https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  if [[ "$(dpkg-deb -f "$scratch/google-chrome-stable.deb" Package)" != google-chrome-stable ||
    "$(dpkg-deb -f "$scratch/google-chrome-stable.deb" Architecture)" != amd64 ]]; then
    printf '%s\n' 'Google Chrome package identity did not match the requested release.' >&2
    exit 1
  fi
  # The apt _apt sandbox needs to traverse the task directory for this local package.
  chmod 0755 "$scratch"
  chmod 0644 "$scratch/google-chrome-stable.deb"
  install_packages --no-install-recommends "$scratch/google-chrome-stable.deb"
  ;;
verify)
  command -v Xvfb >/dev/null
  command -v xauth >/dev/null
  command -v google-chrome >/dev/null || command -v google-chrome-stable >/dev/null ||
    command -v chromium >/dev/null || command -v chromium-browser >/dev/null
  ;;
*)
  exit 2
  ;;
esac
