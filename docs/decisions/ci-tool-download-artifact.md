# CI tool: actions/download-artifact

**Status:** Approved by the owner on 2026-12-20, #120 ("Approve both actions (Recommended)").

## Purpose

Hands the images the deploy's `scan` job built and scanned to the `development` job, which pushes
them (#120). This keeps the build and the scan in a job that can't reach Google Cloud.

## Pin and verification

- `actions/download-artifact` v8.0.2, pinned by commit `9000827ccba6bdab643e8b6fd33ac0654aef8333`.
- `gh api repos/actions/download-artifact/commits/v8.0.2 --jq .sha` returned that commit on
  2026-12-20, so the pin is the upstream tag, not a fork commit.
- It reads artifacts uploaded by `actions/upload-artifact` v7.0.2
  ([ci-tool-upload-artifact.md](ci-tool-upload-artifact.md)) in the same run.
- Dependabot's weekly grouped PR keeps it current, like every other action.

## Data it sees

The three `docker save` archives from the same run: the repository's code, locked dependencies and
base image. No user data, session content or secret. It runs in the `development` job, which also
holds `cst-deploy`'s OIDC permission, so it is a trusted action there, like `checkout` and `auth`.

## Risks and limits

- The repository is public, so anyone can download the artifact during its 1-day retention. It
  holds only what the public repository already holds, built into images.
- The deploy job doesn't trust the artifact blindly: it checks each loaded image ID against the ID
  the scan job reported as a job output, and stops on any mismatch.
- **Residual:** this action runs inside the `development` job, which can mint `cst-deploy`'s OIDC
  token, so a compromised release of it could act as `cst-deploy`. That is the same trust placed in
  `actions/checkout` and `google-github-actions/auth` in that job. The controls are the commit-SHA
  pin, the tag-commit check on every Dependabot update, and the owner's review.
