# CI tool: actions/upload-artifact

**Status:** Approved by the owner on 2026-12-20 for the deploy image handoff in #120 ("Approve both
actions (Recommended)"). The release-builds use from #69 is covered by the same pin.

## Purpose

Hands the release builds to the owner. The `Release builds` workflow uploads the web production build and
the unsigned Android App Bundle as workflow artifacts, kept for 14 days.

## Pin and verification

- `actions/upload-artifact` v7.0.2, pinned by commit `cf430e030ddbb5b0abf93d22962f4752f3646cd9`.
- `gh api repos/actions/upload-artifact/commits/v7.0.2 --jq .sha` returned that commit on 2026-12-14, so
  the pin is the upstream tag, not a fork commit.
- Dependabot's weekly grouped PR keeps it current, like every other action.

## Deploy image handoff (#120)

The deploy's `scan` job, which has no `id-token` permission, uploads the three scanned images
(`docker save` archives) as the `deploy-images` artifact, kept for **1 day**. The `development` job,
which holds `cst-deploy`'s token, downloads them with `actions/download-artifact`
([ci-tool-download-artifact.md](ci-tool-download-artifact.md)). It checks each loaded image ID
against the scan job's output before it signs in, and pushes only those images. The archives hold
the public repository's code, locked dependencies and base image, with no secret.

## Data it sees

Only the build outputs: the static web export (public client configuration only) and the unsigned AAB. No
user data, session content, secret or signing key. It gets the job's `contents: read` token and GitHub's
artifact runtime token, and nothing else.

## Risks and limits

- Anyone with read access to the repository can download the artifacts. They contain only what a public
  web deploy or a store build would ship.
- An artifact proves which workflow run made it, not which branch. Both jobs run only on `staging`, and the
  release checklist has the owner confirm the run's branch and commit before signing.
