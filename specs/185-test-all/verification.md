# Verification: 185-test-all (#185)

QA, 2026-12-08, Windows 11, PowerShell 5.1 and Git Bash, Python 3.14.0 (the script needs 3.12+),
on `feature/185-test-all` (worktree `applied_ai_behavioral_sciences-overnight-185-test-all`, base
4f7f5b2 plus the uncommitted T1–T3 changes). One-time setup done first: `uv sync --python 3.12` in
`services/session` and `services/accounts`, `npm ci` in `apps/student` and `infra`.
`infra/session-grading/.terraform` already existed.

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 | Full six-suite run, one table | `python scripts/test_all.py` | PASS: all six ran in one table in every run; each suite passed in at least one full run (`firestore-rules` 17/17 on 2026-12-09 once port 8085 was free) | Tables below |
| AC2 | Temporary `assert False` test in `services/accounts/tests`, deleted afterwards | `python scripts/test_all.py --only accounts` | PASS | `failed (exit 1)`, 450 / **1** / 18, exit 1 |
| AC3 | terraform's directory (and, separately, firebase's) removed from PATH for that process only | `python scripts/test_all.py --only terraform,ci-scripts` / `--only firestore-rules` | PASS | `not run (terraform not on PATH)`, exit 1; `not run (firebase not on PATH)`, exit 1 |
| AC4 | `scripts/ci/tests/test_test_all_parsers.py` | `python -m unittest discover -s scripts/ci/tests -v` | PASS | 315 tests OK; parser classes: Pytest 10, Jest 6, NodeTest 7, TerraformTest 4, Unittest 7 |

## AC1: every suite, one command

One command ran all six suites one after another and printed one table. Exit 1:

```
[1/6] session: uv run pytest
      passed
[2/6] accounts: uv run pytest
      passed
[3/6] student-app: npm test
      passed
[4/6] firestore-rules: firebase emulators:exec --only firestore --project demo-casestudy-tech "npm --prefix infra test"
      failed (exit 1, counts unavailable)
[5/6] terraform: terraform -chdir=infra/session-grading test
      passed
[6/6] ci-scripts: python -m unittest discover -s scripts/ci/tests
      passed

suite            result                               passed  failed  skipped  duration
---------------  -----------------------------------  ------  ------  -------  --------
session          passed                                 2001       0        3     31.1s
accounts         passed                                  450       0       18     14.4s
student-app      passed                                 1706       0        0    134.5s
firestore-rules  failed (exit 1, counts unavailable)       -       -        -     10.5s
terraform        passed                                   12       0        0      1.0s
ci-scripts       passed                                  315       0        0      2.6s

--- firestore-rules: last 18 lines of output ---
i  emulators: Starting emulators: firestore
i  emulators: Detected demo project ID "demo-casestudy-tech", ...
!  firestore: Port 8085 is not open on 127.0.0.1, could not start Firestore Emulator.
...
Error: Could not start Firestore Emulator, port taken.

5 of 6 suites passed.
EXIT=1
```

**Why the rules suite failed, and why it's environmental.** At 23:31 another, unrelated project
started its own `firebase emulators:exec --only firestore` from a temp folder. Its Java emulator
(PID 35808) held `127.0.0.1:8085`. That port is fixed by this repo's `firebase.json` and by
`infra/rules.test.mjs:19`. The other project's pytest child was still running more than 40
minutes later. QA didn't stop another project's processes.

The script handled it correctly. It showed `failed` with "counts unavailable", not zeros or a
pass, printed the emulator's own error under the table, and exited 1. This is FR-3 behaving as
intended.

A retry was scripted to start once the port came free, or after 25 minutes. It started at 00:14:46,
which is the 25-minute deadline, so the port was most likely still held. It got through
`session` (passed) and `accounts` (passed). The harness then stopped it during `student-app`
because the machine was low on memory. It was not restarted, and no orphaned processes were left.

**Not proven:** an all-green six-suite run. In particular, the `firestore-rules` suite has not yet
run green through the script on this machine. To close it, run
`python scripts/test_all.py --only firestore-rules`, or the full run, once nothing else is listening
on 8085.

## AC2: a deliberately failing test

`services/accounts/tests/test_zz_qa_deliberate_fail.py` held one test, `assert False`. After the run
it was deleted. `git status --porcelain services/accounts` is empty and the file no longer exists.

```
[1/1] accounts: uv run pytest
      failed (exit 1)

suite     result           passed  failed  skipped  duration
--------  ---------------  ------  ------  -------  --------
accounts  failed (exit 1)     450       1       18     10.1s

--- accounts: last 30 lines of output ---
...
tests\test_zz_qa_deliberate_fail.py:5: AssertionError
...
FAILED tests/test_zz_qa_deliberate_fail.py::test_qa_deliberate_failure - Asse...
============ 1 failed, 450 passed, 18 skipped, 1 warning in 9.49s =============

0 of 1 suites passed.
EXIT=1
```

The failure tail is printed under the table. (The tail's pytest warnings summary shows a local
`.venv` path from a third-party deprecation warning. That's pytest's own output, not something
the script adds.)

## AC3: a tool missing from PATH

PATH for the child process was rebuilt without `C:\Users\sandy\AppData\Local\Microsoft\WinGet\Links`
(terraform's only location). The parent shell kept terraform.

```
[1/2] terraform: terraform -chdir=infra/session-grading test
      not run (terraform not on PATH)
[2/2] ci-scripts: python -m unittest discover -s scripts/ci/tests
      passed

suite       result                           passed  failed  skipped  duration
----------  -------------------------------  ------  ------  -------  --------
terraform   not run (terraform not on PATH)       -       -        -         -
ci-scripts  passed                              315       0        0      2.6s

1 of 2 suites passed.
EXIT=1
```

Same check for firebase (PATH without `C:\Users\sandy\AppData\Roaming\npm`):

```
firestore-rules  not run (firebase not on PATH)       -       -        -         -

0 of 1 suites passed.
EXIT=1
```

## AC4: parser unit tests

`python -m unittest discover -s scripts/ci/tests -v` ran 315 tests, OK, exit 0 (the same command
as `ci.yml`). Of those, 34 are parser tests in `scripts/ci/tests/test_test_all_parsers.py`:

- pytest (`ParsePytestTest`, 10): `test_mixed_result_with_equals_bars`, `test_order_from_the_issue`,
  `test_quiet_mode_line_without_bars`, `test_plural_errors_warnings_and_xpassed`,
  `test_deselected_tests_are_not_counted`, `test_only_deselected`, `test_no_tests_ran`,
  `test_uses_the_last_summary_line`, `test_empty_output_is_unavailable`,
  `test_unparseable_output_is_unavailable`.
- jest (`ParseJestTest`, 6): `test_failed_skipped_passed`, `test_all_passed`,
  `test_todo_counts_as_skipped`, `test_coloured_line`, `test_suite_line_alone_is_not_test_counts`,
  `test_no_tests_found_is_unavailable`.
- Also node:test (7), terraform test (4) and unittest (7) parsers.

`scripts/ci/tests/test_test_all.py` has 37 more tests for the registry, `--only`, missing tools,
missing setup, exit codes, timeout and the report.

## Other checks

| Check | Result |
|---|---|
| `python scripts/test_all.py --only bogus` | exit 2, `unknown suite: bogus (choose from ...)` |
| `python scripts/test_all.py --only "session,"` | exit 2, `unknown suite: (empty)` |
| `python scripts/test_all.py --list` | exit 0, six suites, nothing run |
| `ruff check --config services/session/pyproject.toml` on the script, its two test files and the recorder | All checks passed |
| `mypy --strict scripts/test_all.py` | no issues |
| `python scripts/ci/check_synthetic_fixtures.py` | passed, 1053 tracked files |

Not a defect, just noted: no ruff config covers `scripts/` and CI doesn't lint it. Under ruff's
defaults (88 columns, `FURB105`), `ruff check` flags two `print("", ...)` calls
(`scripts/test_all.py:571,575`) and `ruff format --check` would reflow all three new files. With
the services' config (100 columns) lint is clean.

## Demo

- `specs/185-test-all/demo/185-test-all.gif`: 23.9 s, 1280 px, 10 fps, 3.1 MB (3,083,183 bytes).
- `specs/185-test-all/demo/185-test-all.webm`: full quality, 0.9 MB.
- Recorder: `specs/185-test-all/demo-recording.py`. It follows the precedent in
  `specs/063-content-free-logging` and `specs/066-handoff-contract`: Python Playwright 1.58.0, so
  the repo gains no `@playwright/test`. Run it with
  `uv run --no-project --python 3.12 --with playwright==1.58.0 python specs/185-test-all/demo-recording.py OUT_DIR`.
  It runs the real commands as argument lists, asserts each exit code and table row, and replays
  only the table and summary lines. It also asserts that no local path is on screen.
- Scenes: AC1 `--list` plus `--only ci-scripts,terraform` (exit 0). The full six-suite run is the
  text evidence above, because it takes more than 3 minutes. AC2 is the temporary failing test,
  created and then deleted in `try/finally`, with exit 1. AC3 runs terraform off PATH, exit 1.
  AC4 shows the pytest and jest parser tests passing.
- I looked at frames from each scene (one every 2 s). Each caption matches its criterion and each
  outcome is on screen: the six-suite list and the passing table, `accounts failed (exit 1) 450 1 18`,
  `terraform not run (terraform not on PATH)` with exit 1, and 16 parser tests marked `ok`. No local
  paths, names or credentials appear.
- Like earlier features, the media isn't committed (`specs/*/demo/` isn't gitignored). The Lead
  publishes it to `pr-media`.

## AC1 re-run, 2026-12-09 (after merging dev with #191)

Port 8085 was free, so `python scripts/test_all.py` ran on 1b01140:

```
suite            result           passed  failed  skipped  duration
---------------  ---------------  ------  ------  -------  --------
session          passed             2001       0        3     39.1s
accounts         passed              450       0       18     17.8s
student-app      failed (exit 1)    1716       1        0    189.7s
firestore-rules  passed               17       0        0     16.0s
terraform        passed               12       0        0      1.2s
ci-scripts       passed              315       0        0      4.0s
```

`firestore-rules` now runs and passes. The one student-app failure is the pre-existing wall-clock flake
in `tests/web/voice-session.test.tsx:275` (#193), which fails under machine load and is unrelated to
this change. The same suite passes 1717/1717 in CI and passed in the overnight run. A second full run
repeated the flake and hit port 8085 again, this time held by another agent's emulator for this
project. The script reported both correctly, with exit 1.
