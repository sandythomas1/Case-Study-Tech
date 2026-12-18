# Review: #73 admin access decisions

Review Depth: Deep review. The PR waits for the owner. Reviewers: security-reviewer (threat model, then audit), policy-reviewer, qa-tester.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | security E1, policy | Owner decision | Must the admin also hold an approved access record (ACC-4, ACC-7)? | Decided by the owner, 2026-12-18: "Separate admin guard (Recommended)". ACC-7 and ARCHITECTURE §4 flow 2 gained one clause each: "Add one clause to each, in this PR (Recommended)". |
| 2 | security E2, policy | Owner decision | The access record holds a version and a decision history that DAT-2 and ARCHITECTURE §7 did not list. | Decided by the owner, 2026-12-18: "Amend DAT-2 and ARCHITECTURE §7 (Recommended)". Wording checked word for word by QA. |
| 3 | security audit | LOW | Every refused admin call logged a WARNING, so any signed-in account could bury real warnings. | Fixed: `admin_access_refused` logs at INFO. |
| 4 | security audit | LOW | CI does not run the emulator tests, the only proof of the decision transaction against real Firestore. | Accepted for this PR; local emulator run in `verification.md` (736 passed, 1 skipped). Running them in CI is a `.github/` change for the owner. |
| 5 | security audit, QA | LOW | More malformed records in a row than the page limit make that filter return 503; a malformed record at a page edge is counted once per page in `access_list_skipped`. | Accepted: failing closed is correct; no valid record is lost or repeated (tested). |
| 6 | security audit | LOW | A decision that loses a race can get 503 instead of 409. | Accepted: nothing is written, one winner is proven. #76 must list again on a 503 and never resend automatically. |
| 7 | policy | Non-blocking | The admin's UID stays in other students' decision entries if the admin's own account is deleted. | Accepted; named in the PR for the owner. A bare UID, no name or email. |
| 8 | QA | LOW | `ruff format --check` would rewrap 8 files; no CI job runs it. | Deferred: formatting only, and it would touch a file outside this Issue. |

Threat-model controls TM-1 to TM-17: all MET, each with a test (audit in `threat-model.md`). No open blocking finding.