# Verification: 184-board-sync (#184)

QA run 2026-12-10 on branch `feature/184-board-sync` (uncommitted working tree, base `origin/dev`).
Real-board runs used the owner's `gh` token in the child process environment only, always with
`--dry-run`. The token never appeared in any output (checked by string search on every output).
After all runs, the board still shows #38, #184 and #186 as In Progress, and #38 has no board-sync
comment. Nothing was written.

## Acceptance criteria

| AC | Test(s) or evidence | Command | Result | Evidence |
|---|---|---|---|---|
| AC1: merged PR with `Refs #n` moves #n to Done in Dev with a comment linking the PR | `RunTest.test_moves_and_comments`, `HttpGitHubTest.test_moves_and_comments_with_the_right_tokens` (real HTTP client against a local stub API: mutation sets option "Done in Dev" on the item; comment is posted with the workflow token), `CommentTest.test_follows_project_board_section_3`. Real-board dry run of PR #194 (`Refs #38`) | `PROJECT_TOKEN=*** python scripts/ci/board_sync.py --event pr194.json --repo sandythomas1/Case-Study-Tech --dry-run` | PASS (pre-merge) | `- #38: would move In Progress -> Done in Dev (dry run) [ok]`, exit 0. GIF scene 1 also shows the §3 comment rendered from the real #194 payload: "PR #194 merged into `dev` as 9e6282d" |
| AC1: "Show the Actions run and the board" | Needs the `PROJECT_BOARD_TOKEN` secret (owner step, token type is DECISION NEEDED 2) and this PR merged into dev | n/a | NOT YET (post-merge) | Can only be shown by the first real merge after the secret exists |
| AC2: a PR with two `Refs` lines moves both Issues | `RunTest.test_two_issues_both_move`, `ParseRefsTest.test_two_lines`, new `HttpGitHubTest.test_two_refs_lines_move_both_end_to_end` (through `main()` and the HTTP client: two mutations on ITEM_27 and ITEM_63, two comments, exit 0, no token in output). Real-board dry runs: PR #132 (`Refs #27` and `Refs #63`), and a synthetic merged event with `Refs #184` / `Refs #186` | same dry-run command with `pr132.json` and `two-refs.json` | PASS (pre-merge) | #132: `- #27: already Done in Dev; left alone [ok]`, `- #63: already Done in Dev; left alone [ok]`. Synthetic: `- #184: would move In Progress -> Done in Dev (dry run) [ok]`, `- #186: would move In Progress -> Done in Dev (dry run) [ok]`, exit 0 |
| AC2: shown on the real board | Same as AC1 post-merge | n/a | NOT YET (post-merge) | Needs a real two-Refs merge after the secret exists |
| AC3: no `Refs` line, or closed without merging, changes nothing | `MainTest.test_no_refs_changes_nothing`, `MainTest.test_closed_without_merging_changes_nothing`, `ParseRefsTest.test_closing_keywords_do_not_count`, new `BoardSyncWorkflowTest.test_the_job_runs_only_for_a_merged_pull_request` and `test_only_closed_pull_requests_into_dev_trigger_it`. Real-board dry runs: PR #176 (`Closes #20` only), PR #111 (closed unmerged, body `Refs #110`), and a synthetic GitHub-shaped `closed` event with `merged: false` and `Refs #38` | dry-run command with `pr176.json`, `pr111.json`, `synthetic_unmerged.json` | PASS | #176: "No `Refs #<n>` line in the PR body; nothing to do.", exit 0. #111 and synthetic: "the pull request closed without merging; nothing to do.", exit 0. PR #181 (`part of #33, Refs #48`) only considers #48 |
| AC4: missing or under-scoped token fails readably, no secret in logs | `MainTest.test_missing_token_fails_readably`, `HttpGitHubTest.test_bad_token_is_readable_and_never_printed`, `HttpGitHubTest.test_underscoped_token_is_readable_and_never_printed` (GitHub's INSUFFICIENT_SCOPES shape), `MainTest.test_unexpected_error_is_reported_redacted_not_raised`, `MainTest.test_redact`. Live runs against api.github.com with no token, an empty token, and a fake token `ghp_` + 36 x `Q` | `python scripts/ci/board_sync.py --event pr194.json --repo sandythomas1/Case-Study-Tech` (no `--dry-run`; it stops at the first read) | PASS | No/empty token: "PROJECT_TOKEN is empty: the repository secret PROJECT_BOARD_TOKEN is not set. Nothing changed. ...", exit 1. Bad token: "Nothing changed: HTTP 401 while calling the GraphQL API: Bad credentials. The token is missing, expired or lacks the permission (see docs/PROJECT_BOARD.md).", exit 1. Fake token string and `QQQQ` found 0 times in the output. A real under-scoped token was not created; that path is proven by the stub test only |
| AC5: at Update #3 the owner can count merged Issues that reached Done in Dev unasked | Depends on real merges after the secret exists | n/a | NOT YET (post-merge) | Measured at Update #3 |

Proven before merge: AC1, AC2, AC3, AC4 (code paths, real-board dry runs). Not yet: the Actions
run and board views for AC1/AC2, and AC5.

## Extra real-board edge cases (read-only)

- Synthetic merged event naming `#99999`, `#194` (a PR, not an Issue) and `#186`: the first two fail
  readably ("Could not resolve to an Issue with the number of ..."), #186 is still processed
  ("would move"), "2 of 3 Issues failed", exit 1 (FR-5).
- The real Project's Status options are exactly `Backlog, Ready, In Progress, Agent Review, Done in
  Dev, Staging Candidate, Released`, which match `STATUS_ORDER` in the script.

## Checks

| Check | Command | Result |
|---|---|---|
| ci-scripts suite (Python 3.14 local) | `python -m unittest discover -s scripts/ci/tests -v` | 369 tests, OK (361 before QA, plus 8 added) |
| ci-scripts suite (Python 3.12, as CI) | `uv run --no-project --python 3.12 python -m unittest discover -s scripts/ci/tests -v` | 369 tests, OK |
| Feature tests | `-p "test_board_sync*.py"` | 54 tests, OK (46 implementer + 8 QA) |
| ruff | `uvx --from ruff ruff check --config services/session/pyproject.toml scripts/ci/board_sync.py scripts/ci/tests/test_board_sync.py scripts/ci/tests/test_board_sync_workflow.py` | All checks passed (ruff 0.17.6) |
| mypy | `uvx --from mypy mypy --strict scripts/ci/board_sync.py scripts/ci/tests/test_board_sync_workflow.py` | no issues (mypy 2.4.1) |
| zizmor (as CI) | fresh venv, `uv pip install --require-hashes --no-build -r scripts/ci/zizmor.requirements.txt`, then `zizmor --offline --no-config --no-ignores --strict-collection --persona=pedantic --collect=all .` | zizmor 1.32.0: "No findings to report" (1 suppressed), exit 0 |
| zizmor auditor (info) | same, `--persona=auditor` | 1 medium `secrets-outside-env` at board-sync.yml:45, accepted in review.md #3 |
| Coverage | n/a | The ci-scripts suite has no coverage tooling |

## Tests added by QA

- `scripts/ci/tests/test_board_sync_workflow.py` (7 tests): workflow invariants for FR-1, FR-6 and
  FR-7. Trigger is only `pull_request` `types: [closed]` `branches: [dev]` (no `pull_request_target`
  or other events). The job runs only when `merged == true`. Top-level `permissions: {}`. The job gets
  exactly `contents: read` and `issues: write`. Every action is pinned to a 40-character SHA. Checkout
  uses `persist-credentials: false`. The only `run:` has no `${{ }}`, reads `$GITHUB_EVENT_PATH` and
  has no `--dry-run`. The secret appears once, via `env`. No PR body, title or head ref is
  interpolated.
- `HttpGitHubTest.test_two_refs_lines_move_both_end_to_end` in `test_board_sync.py`: AC2 through
  `main()` and the real HTTP client.

## Demo GIF and frame check

- `specs/184-board-sync/demo/184-board-sync.gif`: 25.4 s, 1280 px, 10 fps, 4.3 MB (4,330,515 bytes).
  `specs/184-board-sync/demo/184-board-sync.webm`: full quality, 1.1 MB.
- Recorder: `specs/184-board-sync/demo-recording.py`, run with
  `uv run --no-project --python 3.12 --with playwright==1.58.0 python specs/184-board-sync/demo-recording.py OUT_DIR`,
  then encoded with `to_gif.py`. It runs every command for real, asserts the outputs, and refuses to
  render if the token, a local path or an email-like string would be on screen.
- Frames checked with Read at about 6 s, 12 s, 18.5 s and 25 s. AC1 shows the #194 dry run, the §3
  comment and 2 unit tests OK. AC2 shows #132 (both left alone), the synthetic #184/#186 run (both
  "would move") and 3 unit tests OK. AC3 shows #176 and #111 "nothing to do" and the workflow guard
  test OK. AC4 shows the missing-token and HTTP 401 messages and "occurrences of the token: 0". Each
  caption matches its AC. Commands show `PROJECT_TOKEN=***`. No real token, email or local path is
  visible.
- `specs/*/demo/` is **not** in `.gitignore`, although the pr-demo skill expects it to be
  (`git check-ignore` returns nothing). Don't `git add` the demo folder by accident.
