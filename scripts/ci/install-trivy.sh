#!/usr/bin/env bash
# Install a pinned Trivy release binary after verifying its sha256 (#120, threat model T6).
#
# Usage: bash scripts/ci/install-trivy.sh [install-dir]
# Defaults to $RUNNER_TEMP/trivy in GitHub Actions, otherwise ${TMPDIR:-/tmp}/trivy.
# In Actions it exports TRIVY_BIN (the binary's absolute path) through $GITHUB_ENV for
# scripts/ci/scan-image.sh. Nothing is added to PATH.
#
# The binary, not aquasecurity/trivy-action: an action tag can be moved, and the action's tags were
# hijacked in 2026. A release tarball checked against a pinned sha256 can't change under us.
#
# To upgrade: pick a release at least a week old, change TRIVY_VERSION, then copy the Linux-64bit
# tarball hash from trivy_<version>_checksums.txt on the release page into TRIVY_SHA256, and update
# docs/decisions/ci-tool-trivy.md.
set -euo pipefail

readonly TRIVY_VERSION="0.77.0"
readonly TRIVY_SHA256="c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6"

if [[ "$(uname -s)" != "Linux" || "$(uname -m)" != "x86_64" ]]; then
  echo "install-trivy.sh supports Linux x86_64 only." >&2
  exit 1
fi

default_dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/trivy"
mkdir -p "${1:-$default_dir}"
install_dir="$(cd "${1:-$default_dir}" && pwd)"
archive="trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz"
url="https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/${archive}"

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 --retry 3 \
  --output "$work_dir/$archive" "$url"
echo "${TRIVY_SHA256}  $work_dir/$archive" | sha256sum --check --strict -

tar -xzf "$work_dir/$archive" -C "$install_dir" trivy
chmod 0755 "$install_dir/trivy"
"$install_dir/trivy" --version

if [[ -n "${GITHUB_ENV:-}" ]]; then
  echo "TRIVY_BIN=$install_dir/trivy" >> "$GITHUB_ENV"
else
  echo "export TRIVY_BIN=$install_dir/trivy"
fi
