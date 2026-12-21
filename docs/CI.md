# Continuous integration

All pull-request checks live in one workflow, `.github/workflows/ci.yml` (Issue #51). Deploys are
a separate workflow, `.github/workflows/deploy.yml` (#105), that runs only on pushes to `staging`
and `main`. See [the deploy runbook](runbooks/ci-deploy.md).

## When it runs

- Every pull request into `dev`, `staging` or `main`.
- Every push to `dev`, which covers merges.
- On demand, from **Actions → CI → Run workflow**.

The workflow has no path filters, so every job runs on every trigger and the required check never
waits on a job that was filtered out. A new push to a pull request cancels that PR's run in
progress. Runs for pushes to `dev` are never cancelled, so every merge gets a result.

## What runs

| Job | What it checks | Fails when |
|---|---|---|
| Student app | In `apps/student`: `npm audit --audit-level=high` on the lockfile, then `npm ci`, lint, typecheck, `npm test`, `npx expo install --check`, the web, Android and iOS exports, and a gitleaks scan of the exported bundles in `dist/` | Any step fails. The audit fails only on high or critical advisories. The bundle scan fails on any secret that would ship to a device or browser. |
| Discover Python services | Lists the `services/*` directories | A `services/*` directory has no `pyproject.toml`. A new service is picked up without editing the workflow. |
| Python (`services/<name>`) | One job per service: `uv sync --locked --python 3.12`, `ruff check`, `mypy`, `pytest`, then pip-audit over the locked dependencies | Any step fails, the lock file is out of date, or a locked dependency has a known vulnerability |
| Secret scan (history and tree) | gitleaks over every commit reachable from the checked-out ref (for a PR, the merge commit), then over the checked-out tree | Any finding. The tree scan also covers a merge result that no single commit contains. Values are redacted in the log. |
| Synthetic-fixture check | Unit tests for the checker, then `scripts/ci/check_synthetic_fixtures.py` over all tracked files | See [Synthetic-fixture check](#synthetic-fixture-check) |
| Workflow lint (zizmor) | zizmor, offline, over `.github/workflows`, any composite action and `.github/dependabot.yml`, including files listed in `.gitignore` | Any finding, such as template injection, broad permissions, an action not pinned by SHA or checkout that keeps credentials. Ignore comments and config files are not honored. A file that does not parse also fails. |
| CI gate | Collects every job result | Any job did not succeed. Python jobs may be skipped only when no service exists. |

Python services have no package "build" step here. The deploy workflow builds the accounts image
on a push to `staging`, after this workflow passed on the pull request. No container image scan
runs yet.

The CI workflow uses no secrets. The token is read-only (`contents: read`), checkout does not keep
credentials, and every action is pinned to a full commit SHA. Every `run` step uses bash with
`-eo pipefail`.

## Board sync

`.github/workflows/board-sync.yml` is not a check. It runs when a pull request into `dev` merges
and moves each Issue the PR names with `Refs #<n>` to Done in Dev on Project #1 (#184). The script
is `scripts/ci/board_sync.py` (standard library only), and its unit tests run in the
Synthetic-fixture job with the other `scripts/ci/tests`. It is the only workflow that reads a
secret, `PROJECT_BOARD_TOKEN`, and its job token gets `contents: read` and `issues: write`. Rules,
failure messages and the token setup: [PROJECT_BOARD.md §6](PROJECT_BOARD.md#6-board-sync-done-in-dev-is-automatic).

## Release builds

`.github/workflows/release-builds.yml` (#69) is not a check. It runs on every push to `staging`, and on
demand (**Actions → Release builds → Run workflow**) with `staging` selected. Both jobs skip any other
branch, so a release artifact never comes from unreviewed code. It produces two artifacts, kept for 14 days:

- `student-web-<sha>`: the web production build (`npm run export:web`), after the vendor check and a
  secret scan.
- `student-android-unsigned-<sha>`: an **unsigned** Android App Bundle. After `expo prebuild`,
  `scripts/ci/release_build_checks.py unsign` removes the template's debug signing from the release
  build type. `pin-gradle` pins the Gradle distribution's sha256, `gradlew bundleRelease` builds the
  bundle, and `assert-unsigned` fails the job if it carries any signature before upload. Secret scans
  cover the generated native sources and the bundled JavaScript.

It reads no secret and gets no cloud identity. Its token is `contents: read`, every action is pinned by
SHA, and it uses no dependency cache. It deploys and publishes nothing (AG-9). The owner signs the
bundle outside CI with a key that never enters the repository
([release checklist](release/release-checklist.md#signing-the-android-bundle)).
`scripts/ci/tests/test_release_build_checks.py` tests the guard and these workflow invariants.

The build needs two **repository variables** (public client configuration, not secrets):
`EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. Without them, both jobs stop at the first
step with a message that names the missing variable.

## Tools and their records

| Tool | Pin | Record |
|---|---|---|
| gitleaks | 8.30.1, sha256-verified tarball | [ci-tool-gitleaks.md](decisions/ci-tool-gitleaks.md) |
| pip-audit | 2.10.1, hashed requirements file | [ci-tool-pip-audit.md](decisions/ci-tool-pip-audit.md) |
| setup-uv and uv | action by commit SHA; uv 0.13.8 with sha256 | [ci-tool-setup-uv.md](decisions/ci-tool-setup-uv.md) |
| zizmor | 1.32.0, hashed requirements file | [ci-tool-zizmor.md](decisions/ci-tool-zizmor.md) |
| Dependabot version updates | GitHub service; config in `.github/dependabot.yml` | [ci-tool-dependabot.md](decisions/ci-tool-dependabot.md) |
| google-github-actions/auth (deploy only) | v3.0.0 by commit SHA | [ci-tool-google-github-actions-auth.md](decisions/ci-tool-google-github-actions-auth.md) |
| actions/upload-artifact (release builds only, proposed) | v7.0.2 by commit SHA | [ci-tool-upload-artifact.md](decisions/ci-tool-upload-artifact.md) |
| Gradle 9.4.1 and runner JDK 21 (release builds only, proposed) | distribution sha256 pinned by `release_build_checks.py pin-gradle` | [ci-tool-gradle.md](decisions/ci-tool-gradle.md) |

A new CI tool is judged by the data it sees. It needs an owner decision (ARCHITECTURE §8) and a
record in `docs/decisions/`.

## Keeping pins current

Every action and tool is pinned, so a hijacked tag or release cannot change what runs. A pin
does not move on its own, though, so each one has a way to stay current:

| Pin | Where | Kept current by |
|---|---|---|
| Every action `uses:` SHA | `.github/workflows/*.yml` | Dependabot: one grouped PR into `dev` each Monday, for releases at least 7 days old. Reviewed as in [ci-tool-dependabot.md](decisions/ci-tool-dependabot.md#review-of-an-update-pr). |
| gitleaks version and sha256 | `scripts/ci/install-gitleaks.sh` | The monthly check below, then the steps in [ci-tool-gitleaks.md](decisions/ci-tool-gitleaks.md#upgrade) |
| uv version and sha256 | the `version` and `checksum` inputs of both `setup-uv` steps in `ci.yml` (Python and Workflow lint jobs) | The monthly check below, then the steps in [ci-tool-setup-uv.md](decisions/ci-tool-setup-uv.md). Change both steps together. |
| pip-audit and its dependencies | `scripts/ci/pip-audit.requirements.in` and `.txt` | The monthly check below, then the steps in [ci-tool-pip-audit.md](decisions/ci-tool-pip-audit.md#upgrade) |
| zizmor | `scripts/ci/zizmor.requirements.in` and `.txt` | The monthly check below, then the steps in [ci-tool-zizmor.md](decisions/ci-tool-zizmor.md#upgrade) |
| Trivy version and sha256 | `scripts/ci/install-trivy.sh` | The monthly check below, then the steps in [ci-tool-trivy.md](decisions/ci-tool-trivy.md#upgrade) |
| `python:3.12-slim` base digest | `services/accounts`, `services/session` and `services/grading` Dockerfiles (#120) | Dependabot's `docker` ecosystem: one grouped PR into `dev` each Monday, for images at least 7 days old. The deploy's Trivy scan checks the new base. |

Dependabot cannot update a version in a shell script (gitleaks, Trivy) or in an action's `with:`
input (uv). Its `pip` ecosystem could update pip-audit and zizmor, but the owner kept Dependabot to
GitHub Actions and the service base images ([ci-tool-dependabot.md](decisions/ci-tool-dependabot.md)). Those five pins get
a check on the first Monday of each month. The owner runs it; nothing schedules or reminds:

1. Compare each pin with the tool's latest release:
   [gitleaks](https://github.com/gitleaks/gitleaks/releases),
   [Trivy](https://github.com/aquasecurity/trivy/releases),
   [uv](https://github.com/astral-sh/uv/releases),
   [pip-audit](https://pypi.org/project/pip-audit/) and
   [zizmor](https://pypi.org/project/zizmor/).
2. Read the notes of every newer release. A security fix is a reason to upgrade now. Otherwise,
   upgrade when a release is at least a week old.
3. Upgrade one tool per PR into `dev`, following the steps in its record. Each change needs the
   owner's review through CODEOWNERS.

In any PR that changes an action SHA, by Dependabot or by hand, check that the new SHA is the
release tag's commit in the action's own repository
(`gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`). Offline zizmor cannot catch a SHA from a
fork.

## Owner actions

In **Settings → Rules → Rulesets**, for each of the `dev`, `staging` and `main` rulesets:

1. Under **Require status checks to pass**, add **CI gate** (source: GitHub Actions) and make it
   the only required check. It fails whenever any other job fails, so service jobs can be added
   or renamed without editing the rulesets.
2. When this change merges, replace any required check from the old `student-checks` workflow
   ("checks" / "Student application checks") with **CI gate**. Otherwise PRs wait on a check
   that no longer runs.
3. Under **Require a pull request before merging**, turn on **Require review from Code Owners**.
   `.github/CODEOWNERS` only *requests* the owner's review of `CLAUDE.md`, `.github/` (workflows,
   the gitleaks config and the fixture allowlist), `scripts/ci/`, `.gitattributes` and any
   gitleaks file. GitHub *enforces* that review only once this setting is on.

For the release builds (#69): in **Settings → Secrets and variables → Actions → Variables**, add the
repository variables `EXPO_PUBLIC_API_URL` (the accounts gateway URL) and
`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (the public web OAuth client ID). Both are public values, so don't
store them as secrets.

## Secret scan hardening

`scripts/ci/run-gitleaks.sh` runs every scan:

- It calls gitleaks by absolute path (`GITLEAKS_BIN`, set by `scripts/ci/install-gitleaks.sh`).
- It uses `--config .github/gitleaks.toml` (default rules, no allowlist), so a
  `.gitleaks.toml` planted elsewhere is ignored.
- `--gitleaks-ignore-path .github/.gitleaksignore` is the only intended ignore file.
  `--ignore-gitleaks-allow` disables inline `gitleaks:allow` comments.
- It fails when gitleaks logs an error, because gitleaks can stop partway through the history and
  still exit 0 (#23).
- It can't see a Google key inside a compiled Android or iOS bundle. The gitleaks rule needs a quote,
  space or line end after the key, and Hermes packs strings with nothing between them.
  `scripts/ci/check_client_vendor_free.py` covers that case by matching the credential's own shape in
  every exported bundle (#23).
- It refuses to scan if a `.gitleaksignore` exists at the scan root, because gitleaks 8.30.1
  still reads that file. The synthetic-fixture check also fails on any tracked `.gitleaks.toml` or
  `.gitleaksignore` outside `.github/`.

A true false positive goes in `.github/.gitleaksignore` as its gitleaks fingerprint, with the
owner's review. Never ignore a real secret: rotate it first, then remove it from history. Never
paste one into an issue or PR.

## Synthetic-fixture check

The check fails when a tracked file:

- is audio, video or a caption file by extension, including the raw `.pcm` the speech contract
  uses;
- starts with an audio/video signature, whatever its name: RIFF/WAVE, AVI, AIFF, ID3, MPEG and
  AAC frame sync, Ogg, FLAC, MP4/QuickTime `ftyp` (HEIC and AVIF images excepted), Matroska/WebM,
  Core Audio or AMR;
- is an archive (`.zip .tar .gz .tgz .7z .rar`);
- is not source code (or Markdown under `docs/` or `specs/`) and has a file name containing
  transcript, recording, caption, subtitle, excerpt or feedback;
- is a `.gitleaks.toml` or `.gitleaksignore` outside `.github/`. These can never be allowlisted.

It is a heuristic. It reads only file names and the first 16 bytes. Review is still the control
for DAT-6: no real session content in fixtures (ARCHITECTURE §7, POLICY DAT-1 and DAT-6).

### Allowlisting a synthetic fixture

Prefer generating test data inside the test, as `services/session/tests/synthetic_audio.py`
does. If a flagged file really must be committed and is synthetic, stage it, get its blob sha,
and pin both in `.github/synthetic-fixtures.allow` with a justification:

```sh
git add services/session/tests/fixtures/sine-440hz.wav
git ls-files -s -- services/session/tests/fixtures/sine-440hz.wav   # second column is the blob sha
```

```text
services/session/tests/fixtures/sine-440hz.wav 0123456789abcdef0123456789abcdef01234567  # synthetic: generated tone, no speech
```

Each entry pins one exact path and its content. If the file changes, the check fails with the old
and new sha. Update the entry so the new content gets reviewed. An entry without a justification
or a valid sha, or one for a path that is no longer tracked, fails the check. CODEOWNERS requests
the owner's review of the allowlist; the rulesets enforce it once Code Owner review is required.

## Run every suite locally

One command runs every test suite with its documented command and prints one table (Issue #185).
It needs Python 3.12 or later and uses only the standard library:

```sh
python scripts/test_all.py
```

| Suite | Command | Runs in |
|---|---|---|
| `session` | `uv run pytest` | `services/session` |
| `accounts` | `uv run pytest` | `services/accounts` |
| `student-app` | `npm test` (jest) | `apps/student` |
| `firestore-rules` | `firebase emulators:exec --only firestore --project demo-casestudy-tech "npm --prefix infra test"` | repository root |
| `terraform` | `terraform -chdir=infra/session-grading test` | repository root |
| `ci-scripts` | `python -m unittest discover -s scripts/ci/tests`, with the same interpreter | repository root |

The suites run one after another. The table shows each suite's result, its passed, failed and
skipped counts, and how long it took. The last 30 lines of output of any suite that failed are
printed under the table.

- `--only <suite>` runs only the named suites. Repeat the flag or separate names with commas:
  `--only session,terraform`. An unknown name is a usage error (exit 2). `--list` prints the suites.
- The exit code is 0 only when every selected suite ran and its command exited 0. The result comes
  from the exit code. The counts are read from the tool's summary line and are for information
  only. If that line can't be read, the table says "counts unavailable" instead of showing zeros.
- A suite is **not run** when a tool it needs is not on PATH (`uv`; `npm` and `node`; `firebase`,
  `npm`, `node` and `java`; `terraform`) or a one-time setup step is missing. A suite that did not
  run makes the whole run fail, so a missing tool never looks like a pass. The steps it checks for
  are listed under the table:
  - `npm ci` in `apps/student`;
  - `npm ci --prefix infra`;
  - `terraform -chdir=infra/session-grading init -backend=false`. In a checkout that holds real
    state, run it in a scratch copy (see `infra/session-grading/README.md`).
- The rules suite starts its own Firestore emulator through `firebase emulators:exec`, on the
  `demo-casestudy-tech` project, so it never touches a live project. Running `npm test` in `infra`
  on its own fails with `ECONNREFUSED` because no emulator is listening. Java 21 or later is
  needed.
- A suite that runs for more than 30 minutes is stopped and shown as an error.

CI keeps its own jobs (see [What runs](#what-runs)), and this script does not replace them. CI does
not run the Firestore rules suite or `terraform test`.

## Reproduce locally

Run from the repository root unless noted. Commands are the same in PowerShell and in a POSIX
shell unless shown separately.

### Student app

```sh
cd apps/student
npm audit --audit-level=high
npm ci
npm run lint
npm run typecheck
npm test
npx expo install --check
npm run export:web
npm run export:android
npm run export:ios
```

### Python services

```sh
cd services/session
uv sync --locked --python 3.12
uv run --frozen ruff check .
uv run --frozen mypy .
uv run --frozen pytest
```

The dependency audit, POSIX (from the repository root):

```sh
uv venv --clear --python 3.12 /tmp/pip-audit-venv
uv --no-config pip install --python /tmp/pip-audit-venv --require-hashes --no-build -r scripts/ci/pip-audit.requirements.txt
cd services/session
uv export --frozen --all-groups --no-emit-project --format requirements-txt --quiet --output-file /tmp/requirements.txt
/tmp/pip-audit-venv/bin/pip-audit --strict --disable-pip --require-hashes -r /tmp/requirements.txt
```

The dependency audit, PowerShell (from the repository root):

```powershell
uv venv --clear --python 3.12 "$env:TEMP\pip-audit-venv"
uv --no-config pip install --python "$env:TEMP\pip-audit-venv" --require-hashes --no-build -r scripts/ci/pip-audit.requirements.txt
cd services/session
uv export --frozen --all-groups --no-emit-project --format requirements-txt --quiet --output-file "$env:TEMP\requirements.txt"
& "$env:TEMP\pip-audit-venv\Scripts\pip-audit.exe" --strict --disable-pip --require-hashes -r "$env:TEMP\requirements.txt"
```

### Secret scan

On Linux x86_64, install the pinned binary and run the same scans CI runs:

```sh
eval "$(bash scripts/ci/install-gitleaks.sh)"   # prints: export GITLEAKS_BIN=...
bash scripts/ci/run-gitleaks.sh git "$PWD"
bash scripts/ci/run-gitleaks.sh dir "$PWD"
bash scripts/ci/run-gitleaks.sh dir "$PWD/apps/student/dist"
```

A local tree scan also reads untracked folders such as `node_modules` and `.venv`. Scan a clean
clone for a result that matches CI.

On Windows or macOS, download gitleaks 8.30.1 for your platform from the
[release page](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1), check its hash against
`gitleaks_8.30.1_checksums.txt`, and keep it outside the repository. In Git Bash on Windows, set
`GITLEAKS_BIN` to its absolute path (for example `/c/tools/gitleaks.exe`) and run the same
`run-gitleaks.sh` commands.

To prove the scan still fails closed after an upgrade, commit a fake token in a scratch repo
together with an allow-all `.gitleaks.toml` and an inline `gitleaks:allow`. Both
`run-gitleaks.sh` modes must report it. Then add a root `.gitleaksignore` holding its fingerprint;
the script must refuse to scan (exit 2).

### Workflow lint

POSIX (from the repository root):

```sh
uv venv --clear --python 3.12 /tmp/zizmor-venv
uv --no-config pip install --python /tmp/zizmor-venv --require-hashes --no-build -r scripts/ci/zizmor.requirements.txt
/tmp/zizmor-venv/bin/zizmor --offline --no-config --no-ignores --strict-collection --persona=pedantic --collect=all .
```

PowerShell (from the repository root):

```powershell
uv venv --clear --python 3.12 "$env:TEMP\zizmor-venv"
uv --no-config pip install --python "$env:TEMP\zizmor-venv" --require-hashes --no-build -r scripts/ci/zizmor.requirements.txt
& "$env:TEMP\zizmor-venv\Scripts\zizmor.exe" --offline --no-config --no-ignores --strict-collection --persona=pedantic --collect=all .
```

`--clear` replaces a venv left by an earlier run.

To prove the lint still fails closed after an upgrade, run it in a scratch repo over a workflow
that uses `actions/checkout@v4` with default credentials, echoes
`${{ github.event.pull_request.title }}` in a `run` step and sets `permissions: write-all`. Mark
each line with a `# zizmor: ignore[...]` comment, add a `zizmor.yml` that disables those audits,
and list the workflow in `.gitignore`. It must still report template injection, unpinned uses,
credential persistence and excessive permissions, and exit non-zero. On Windows, save the
workflow without a byte-order mark: zizmor cannot parse a file that starts with one, so the test
would fail for the wrong reason. PowerShell 5.1's `Set-Content -Encoding utf8` adds one.

### Synthetic-fixture check

```sh
python -m unittest discover -s scripts/ci/tests -v
python scripts/ci/check_synthetic_fixtures.py
```

The script uses only the standard library and needs Python 3.10 or later.
