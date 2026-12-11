# Spec: Run every test suite with one command (#185)

Status: building · Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/185 · Review depth: Standard

## Outcome

One local command runs every test suite in the repo with its documented command and prints one summary
table (suite, passed, failed, skipped, duration). It exits non-zero when any suite fails or could not
run, so a missing tool is never mistaken for a pass.

## Requirements

- FR-1 A cross-platform Python script in `scripts/` (stdlib only, Python 3.12) runs each suite:
  - `session`: `uv run pytest` in `services/session`
  - `accounts`: `uv run pytest` in `services/accounts`
  - `student-app`: `npm test` in `apps/student` (jest)
  - `firestore-rules`: `firebase emulators:exec --only firestore --project demo-casestudy-tech "npm --prefix infra test"`
  - `terraform`: `terraform -chdir=infra/session-grading test`
  - `ci-scripts` (L1 addition, flagged in the PR): `python -m unittest discover -s scripts/ci/tests`, the
    same command `ci.yml` runs, so "every suite" is true.
- FR-2 Prints one table: suite, passed, failed, skipped, duration. Exit code non-zero if any suite fails.
- FR-3 A suite whose tool (uv, npm/node, firebase, terraform) is not on PATH shows **not run** with the
  reason, and the run exits non-zero. Never reported as passed. A suite whose output can't be parsed
  shows its exit status and "counts unavailable", never zeros that look like a pass.
- FR-4 Optional `--only <suite>` (repeatable or comma-separated); an unknown name is a usage error.
- FR-5 No network beyond what the suites already use; no credentials; the rules suite uses the `demo-`
  project id. Commands run as argument lists, never through a shell string built from input.
- FR-6 Documented in `docs/CI.md`. `CLAUDE.md` "Commands" is not edited (owner review).

## Acceptance criteria

- AC1 With every tool installed, one command runs all suites and prints the table (screenshot/transcript).
- AC2 With a deliberately failing test, the table shows the failure and the exit code is non-zero.
- AC3 With one tool removed from PATH, that suite shows "not run" and the exit code is non-zero.
- AC4 Unit tests cover the result parsing for pytest and jest output (plus node:test and terraform).

## Non-goals

Replacing CI (`ci.yml` unchanged); live-provider tests (#67 persona harness stays on demand).
