# Review: 185-test-all (#185)

Review depth: Standard. Reviewers routed: none beyond QA and the Lead. The diff adds a local dev script,
its unit tests and a docs section. It touches no service, contract, session data, scores, access,
logging or user-visible text (policy-reviewer trigger list), and no auth, secrets or student data
(security-reviewer trigger list).

| # | Finding | Severity | Disposition |
|---|---|---|---|
| 1 | AC1's full run had the rules suite fail: another project's Firestore emulator held port 8085 (fixed by `firebase.json` and `infra/rules.test.mjs`). The script reported it correctly as failed with the emulator error under the table. | Info (environment) | Accepted. AC1 stays unticked until a run with port 8085 free. The other five suites passed in the same run. |
| 2 | Windows runs `npm.cmd` / `firebase.cmd` through cmd.exe even with an argument list. Every argument is a fixed literal from the registry; `--only` only selects registry entries, so no input reaches a command line. | Info (security) | Accepted, no change. |
| 3 | Nothing lints `scripts/` (no ruff config, no CI job). The new files are clean under the services' ruff config (100 cols); ruff defaults would flag FURB105 twice and reflow at 88 cols. | Info | Deferred: a repo-wide lint rule for `scripts/` is a CI change outside this Issue. |
| 4 | `infra/session-grading/test_*.py` are Python tests that no CI job and no named suite runs. | Info (gap) | Deferred to the owner: adding them is a scope change. Flagged in the PR. |
| 5 | Added `ci-scripts` (the `scripts/ci/tests` unittest suite ci.yml runs) as a sixth suite, and a "not run" state for missing one-time setup (`node_modules`, `.terraform`). | L1 | Accepted: both make "every suite" true and keep the "never report a non-run as passed" rule. |

No blocking findings.
