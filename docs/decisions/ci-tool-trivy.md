# CI tool: Trivy

**Status:** Chosen by the owner on 2026-12-20 for #120 ("Trivy in the workflow (Recommended)").
Strictness, also the owner's decision that day: any finding in any of the three images blocks the
whole deploy ("Block the whole deploy (Recommended)"). The pin and the placement below need the
owner's review of the #120 image-scan PR.

## Purpose

Stops the deploy from shipping a service image with a known, fixable HIGH or CRITICAL
vulnerability, or with a secret baked into a layer (#120 AC4; threat model T5a and T6). It scans
every image the deploy rolls: the accounts, session and grading images it builds, and any image it
reuses from Artifact Registry instead of rebuilding.

## Pin and verification

- Trivy 0.77.0, the `Linux-64bit` release tarball from `github.com/aquasecurity/trivy`, published
  2026-12-01 (more than the 7 days the other pins wait).
- sha256 `c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6`, pinned in
  `scripts/ci/install-trivy.sh` and checked with `sha256sum --check --strict` before extraction.
  On 2026-12-20 it matched both `trivy_0.77.0_checksums.txt` and the asset digest that
  `gh api repos/aquasecurity/trivy/releases/tags/v0.77.0` reports.
- The binary, never `aquasecurity/trivy-action` or `setup-trivy`. Those actions' tags were
  hijacked in 2026, and an action reference can move. A checksum-pinned tarball can't.
- `scripts/ci/scan-image.sh` runs it with exactly `--scanners vuln,secret --pkg-types os,library
  --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1`. `--ignore-unfixed` keeps unfixed Debian
  findings from blocking every deploy; there is nothing to upgrade to for those.
- The vulnerability database comes from `mirror.gcr.io/aquasec/trivy-db:2`, Google's mirror of the
  official database, which avoids `ghcr.io` rate limits. If it can't be downloaded, the scan
  fails and so does the deploy.
- Every call also passes `--disable-telemetry --skip-version-check`, so Trivy sends no usage data
  to Aqua and makes no version-check request (both flags confirmed in `trivy image --help` for 0.77.0).
- **Signature, checked once (2026-12-20):** cosign v3.1.7 (Windows binary, sha256 checked against
  `cosign_checksums.txt` and the `gh api` asset digest) ran
  `cosign verify-blob trivy_0.77.0_Linux-64bit.tar.gz --bundle trivy_0.77.0_Linux-64bit.tar.gz.sigstore.json
  --certificate-identity https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.77.0
  --certificate-oidc-issuer https://token.actions.githubusercontent.com` → `Verified OK`, on the
  same tarball whose sha256 is pinned. CI checks only the sha256. The signature is checked once,
  when a pin changes.

## Where it runs

- **Built images:** in the `scan` job of `.github/workflows/deploy.yml`. That job has only
  `contents: read`, no `id-token` and no environment, so nothing in it can become `cst-deploy`.
  It builds the three images, scans each `docker save` archive and uploads them. The deploy job
  loads them, checks each image ID matches what the scan job reported, and pushes only those.
- **Reused images:** when the `src-<hash>` tag already exists, the deploy job pulls that digest
  and scans it before it rolls. This runs in the job that holds `cst-deploy`'s token, because only
  that job can read the private registry. That is threat model T6's second choice, a
  checksum-pinned binary; its first choice, a job with no token, can't read the registry. To shrink
  what Trivy could reach there:
  - The binary and database are fetched before sign-in.
  - `scan-image.sh --offline` runs Trivy with `GOOGLE_APPLICATION_CREDENTIALS`,
    `CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE`, `GOOGLE_GHA_CREDS_PATH`,
    `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and `ACTIONS_ID_TOKEN_REQUEST_URL` removed from its
    environment, and with `--skip-db-update --skip-java-db-update --offline-scan`, so it makes no
    network call.
  - Residual: a malicious binary could still read the credential file from disk by path. The sha256
    pin and the one-time signature check are the control for that.
  - A reused image that can't be pulled or scanned fails the deploy.

## Exceptions

`.github/trivyignore` (CODEOWNERS: owner review). Empty by default. Each entry names one finding
with `exp:YYYY-MM-DD` no more than 30 days out, and a reason comment above it. After the expiry
Trivy no longer honours the entry, so the finding fails the deploy again.
`scripts/ci/tests/test_deploy_scan_invariants.py` fails on an entry without an expiry, and on an
expiry more than 30 days after the day the test runs. That catches a long expiry on the PR that
adds it. The reason comment is checked by the owner's review.

## Data it sees

The service images: the repository's code, its locked dependencies and the base image. No user
data, session content or secret. Secrets reach the services at runtime from Secret Manager. A
failed scan prints the CVE IDs, package names and versions to the Actions log, which is public
for this repository. Those are public CVEs about public code; no student data is involved.

## Network egress

- The release tarball from `github.com`.
- The vulnerability database from `mirror.gcr.io`, in the `scan` job and before sign-in in the
  deploy job.
- Nothing else. Telemetry and the version check are off (`--disable-telemetry
  --skip-version-check`), and the post-sign-in scan is fully offline. Without those flags, Trivy
  0.77.0 would by default send anonymous usage data to Aqua and check for new versions.

## Upgrade

1. Pick a release at least a week old and read its notes, including any security advisory for
   Trivy itself.
2. Update `TRIVY_VERSION` and `TRIVY_SHA256` in `scripts/ci/install-trivy.sh` from the release's
   checksums file, and check the asset digest with `gh api` as above.
3. Verify the release signature with a checksum-verified cosign:
   `cosign verify-blob trivy_<v>_Linux-64bit.tar.gz --bundle trivy_<v>_Linux-64bit.tar.gz.sigstore.json --certificate-identity https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v<v> --certificate-oidc-issuer https://token.actions.githubusercontent.com`.
   It must print `Verified OK`.
4. Confirm `--disable-telemetry`, `--skip-version-check` and the `--offline` mode's flags still
   exist (`trivy image --help`).
5. Update this record. The change needs the owner's review through CODEOWNERS.
