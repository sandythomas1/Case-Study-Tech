# CI tool: Dependabot version updates

**Status:** Approved by owner 2026-11-21, #110 (GitHub Actions). The `docker` ecosystem for the
service base images was added by #120 (requirement R7, owner-approved Issue), and needs the owner's
review of that PR.

## Purpose

Opens a pull request into `dev` when a GitHub Action that a workflow pins by commit SHA has a
newer release. The PR moves the SHA and its `# vX.Y.Z` comment and links the release notes.
Without it, nothing tells us when a pin falls behind a security fix.

## Configuration

`.github/dependabot.yml`:

- Ecosystem `github-actions`, directory `/`, which covers every file in `.github/workflows`.
- `target-branch: dev`, so update PRs follow the normal `dev` → `staging` → `main` flow.
- Weekly on Monday. All Action updates are grouped into one PR.
- A cooldown of 7 days, so a release is proposed only once it is a week old. This is the same rule
  as the other CI tool pins.
- Commit messages start with `ci`.
- Ecosystem `docker` (#120), directories `/services/accounts`, `/services/session` and
  `/services/grading`. It moves the `python:3.12-slim@sha256:…` base pin in each Dockerfile, tag and
  digest together. Same branch, schedule and 7-day cooldown; one grouped PR; commit messages start
  with `build`. Review: the deploy's Trivy scan runs only on `staging`, so before approving, check
  the new digest is the official image's (`docker buildx imagetools inspect python:3.12-slim`) and
  that the CI gate passes.

Dependabot reads this file **only from the default branch (`main`)**. A change to it takes effect
after it is promoted, not when it merges into `dev`.

Out of scope (owner decision, 2026-11-21): the `pip` ecosystem for `scripts/ci/*.requirements.txt`
and the `npm` and `uv` ecosystems for the app and services. The `docker` ecosystem covers only the
three service Dockerfiles. The pins Dependabot does not cover
follow the monthly check in `docs/CI.md` "Keeping pins current".

Dependabot **security updates** stay off (owner decision, 2026-11-22). They open against the
default branch regardless of `target-branch`, so they would skip the `dev` → `staging` → `main`
flow. The cost: a fix for a vulnerable action arrives through the weekly version update, so it
waits out the 7-day cooldown plus review.

## Review of an update PR

Dependabot PRs change `.github/workflows`, so CODEOWNERS requires the owner's review. Before
approving:

1. Read the linked release notes for every action in the group. Look for changed defaults,
   removed inputs and new required permissions.
2. Check that each new SHA is the commit of the release tag in the action's own repository, for
   example with `gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`. Offline zizmor cannot
   catch a SHA from a fork. The same check applies to any PR that changes a SHA, not only
   Dependabot's.
3. For `astral-sh/setup-uv`, confirm the `version` and `checksum` inputs still work as documented
   in [ci-tool-setup-uv.md](ci-tool-setup-uv.md).
4. CI gate must pass, including **Workflow lint (zizmor)**.

## Data it sees

The repository's workflow files, read by GitHub's own Dependabot service. No user data, session
content or secrets. Dependabot PRs run CI with a read-only token and without repository secrets,
and this CI uses none.

## Network egress

None from our runners. Dependabot runs on GitHub's infrastructure and reads action releases from
`github.com`.

## Upgrade

Nothing to pin. Dependabot is a GitHub service. A change to `.github/dependabot.yml` needs the
owner's review through CODEOWNERS, and zizmor lints the file in CI.
