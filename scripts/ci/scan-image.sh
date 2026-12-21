#!/usr/bin/env bash
# Scan one container image archive with the pinned Trivy and fail on any HIGH or CRITICAL
# vulnerability that has a fix, or on any secret (#120, threat model T5a/T6).
#
# Usage:
#   bash scripts/ci/scan-image.sh --download-db                   # fetch the vulnerability database only
#   bash scripts/ci/scan-image.sh <name> <archive.tar>            # scan a `docker save` archive
#   bash scripts/ci/scan-image.sh --offline <name> <archive.tar>  # same, after sign-in (see below)
#
# Needs TRIVY_BIN from scripts/ci/install-trivy.sh. Fails closed: a database that can't be
# downloaded, an unreadable archive or a finding all exit non-zero. Exceptions live only in
# .github/trivyignore (owner-reviewed, every entry with an `exp:` date; Trivy stops honouring an
# entry after its expiry, so the finding fails the deploy again).
#
# --offline is for the deploy job, which holds cst-deploy's credentials: Trivy runs with every
# Google and GitHub OIDC credential variable removed from its environment, makes no network call
# (no database update, no dependency lookups), and reads only the database fetched before sign-in.
set -euo pipefail

: "${TRIVY_BIN:?TRIVY_BIN is unset; run scripts/ci/install-trivy.sh first}"

readonly CACHE_DIR="${TRIVY_CACHE_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/trivy-cache}"
# Google's mirror of the official database, which avoids ghcr.io rate limits (docs/decisions/ci-tool-trivy.md).
readonly DB_REPOSITORY="mirror.gcr.io/aquasec/trivy-db:2"
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly IGNORE_FILE="$repo_root/.github/trivyignore"
# No usage data to Aqua and no version-check call: the database download is the only egress.
readonly QUIET_FLAGS=(--disable-telemetry --skip-version-check)
readonly CREDENTIAL_VARIABLES=(
  GOOGLE_APPLICATION_CREDENTIALS
  CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE
  GOOGLE_GHA_CREDS_PATH
  ACTIONS_ID_TOKEN_REQUEST_TOKEN
  ACTIONS_ID_TOKEN_REQUEST_URL
)

if [[ "${1:-}" == "--download-db" && $# -eq 1 ]]; then
  "$TRIVY_BIN" image --download-db-only "${QUIET_FLAGS[@]}" --no-progress \
    --cache-dir "$CACHE_DIR" --db-repository "$DB_REPOSITORY"
  exit 0
fi

offline=false
if [[ "${1:-}" == "--offline" ]]; then
  offline=true
  shift
fi
if [[ $# -ne 2 ]]; then
  echo "usage: scan-image.sh --download-db | scan-image.sh [--offline] <name> <archive.tar>" >&2
  exit 2
fi
name="$1"
archive="$2"
if [[ ! -s "$archive" ]]; then
  echo "::error::The $name image archive is missing or empty: $archive" >&2
  exit 1
fi

scan=(
  "$TRIVY_BIN" image
  --input "$archive"
  "${QUIET_FLAGS[@]}"
  --cache-dir "$CACHE_DIR"
  --ignorefile "$IGNORE_FILE"
  --scanners vuln,secret
  --pkg-types os,library
  --severity HIGH,CRITICAL
  --ignore-unfixed
  --exit-code 1
  --no-progress
  --timeout 10m
  --format table
)

echo "Scanning the $name image."
if [[ "$offline" == true ]]; then
  unset_credentials=()
  for variable in "${CREDENTIAL_VARIABLES[@]}"; do
    unset_credentials+=(-u "$variable")
  done
  env "${unset_credentials[@]}" "${scan[@]}" --skip-db-update --skip-java-db-update --offline-scan
else
  "${scan[@]}" --db-repository "$DB_REPOSITORY"
fi
