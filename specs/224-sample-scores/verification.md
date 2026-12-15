# #224 Labeled sample scores in score history — verification

Branch `feature/224-sample-scores`, stacked on `feature/41-score-history` (PR #225), because the label
goes on the #41 screen. All data is synthetic. Firestore runs only in the emulator. No agent ran the
seed tool against the dev project: the owner runs it from runbook §6.

Owner decisions (2026-12-13, quoted on #224): "Seed script via #40 store (Recommended)" and
"\"Sample · not a real session\" (Recommended)".

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC1 The demo student's history shows sample entries, each labeled as sample data | Seed: `services/grading/tests/test_sample_scores_emulator.py` "seed writes marked samples for the approved student only" (4 records, each `sample: true`, through `FirestoreScoreReceipt`). Pass-through: `services/accounts/tests/test_history.py` "a sample record is marked in history and a real one is not" (history 1.1.0, contract checker clean). Screen: `apps/student/tests/history/history-screen.test.tsx` "labels every sample entry…", "shows the label before the score, and reads it before the score to a screen reader". Browser: `e2e/224-sample-scores.spec.ts` AC1 (4 rows, each with the pill before its score, axe WCAG A/AA clean). Screenshots: `screenshots/224-sample-desktop.png`, `screenshots/224-sample-mobile.png` |
| AC2 No other account sees the sample entries | `test_history.py` "another student never sees the demo student's samples" (student-b gets only its own record, with no mark). `test_sample_scores_emulator.py`: another student has no records after the seed. The seed refuses any project but dev (`test_sample_scores.py`, Firestore never reached), any id that could change the path, and any student whose access isn't `approved` (emulator: pending, denied, missing). Browser AC2: account "b" sees its own score with no label. Screenshot: `screenshots/224-other-student-desktop.png` |
| AC3 After cleanup, the demo student's history shows the empty state | `test_sample_scores_emulator.py` "after remove the demo student has no scores" and "remove deletes only samples and never a real record" (a real record seeded first survives, unmarked). `test_history.py` "after the samples are removed the history is empty". Browser AC3: the empty card. Screenshot: `screenshots/224-after-cleanup-desktop.png` |
| AC4 Runbook §6 has the seed and cleanup steps | `docs/runbooks/live-demo.md` §6 "Sample scores in score history (#224, owner-only, off camera)": ADC sign-in, `seed` before, `remove` after, expected output, and what to do if either prints anything else |

### Other requirements

| Requirement | Evidence |
|---|---|
| R1 Grading never sets the mark | `services/grading/tests/test_score_store.py` "a graded session never carries the sample mark"; `test_qa_acceptance.py` pins the candidate's fields and `sample is False` on a graded candidate |
| R1 A mark that isn't exactly `true` is never shown | Accounts skips the record (`test_history.py`, for `false`, `"true"`, `1`, `0`; `null` reads as real). The app refuses the whole answer (`history-parse.test.ts`). The contract checker rejects it (`scripts/ci/tests/test_check_report_contract.py`) |
| R2 No seed after an account deletion began | `test_sample_scores_emulator.py` "no sample is written once the student's deletion has begun" (the #40 transaction refuses) |
| R2 Seeding twice is refused | `test_sample_scores_emulator.py` "seed twice is refused…" |
| R6 Real scoring stays off | No change to grading's decision to write, to `score_records_enabled`, or to Terraform |
| The tool prints no uid or path | `test_sample_scores.py` "a failure never echoes the uid or the reason"; the emulator test checks the success line |

## Contract and architecture

- `cst.history` is 1.1.0: the optional entry field `sample` (contract v1 §7), an additive minor under
  §9. The #41 reader already accepts any 1.x. v2 §9 now says history is at 1.1.0.
- ARCHITECTURE §5 records the one exception to "Only the grading service writes scores" that the
  owner's decision implies: the owner-run tool, dev project only, the approved demo student only,
  mark-only removal. The tool is under `services/grading/tools/`, which the grading image doesn't copy.

## Checks

- `services/grading`: `uv run pytest` 847 passed, 15 skipped; emulator (`test_sample_scores_emulator.py`,
  `test_score_store_emulator.py`) 15 passed; `ruff` and `mypy` clean.
- `services/accounts`: `uv run pytest` 514 passed, 19 skipped; emulator `test_store_emulator.py` 18 passed;
  `ruff` and `mypy` clean.
- `scripts/ci`: `python -m unittest discover -s scripts/ci/tests` OK (447); `check_synthetic_fixtures.py`,
  `check_report_contract.py` and `check_anchor_spec.py` pass (rerun after the policy edit).
- `apps/student`: `npm test` 92 suites passed, 1 skipped; 2285 tests passed, 2 skipped. `npm run lint`
  and `npm run typecheck` clean.
- Browser (`e2e/`, deploy-style export, synthetic data): 5 passed. Demo GIF recorded.

## Status

Complete. The owner chose the narrow demo-only exception on 2026-12-14: "add the narrow demo-only
policy exception for #224". POLICY SCO-10 records it, with references in SCO-3, REP-3, DAT-2 and §2,
ARCHITECTURE §5, §7 and §8, and contract v1 §7 and §9. Policy re-review: PASS WITH FINDINGS, with the
blocking wording fix (R1) and R2, R3, R6 and R7 done (`policy-review.md`). After the docs edit,
`scripts/ci` reran: 447 OK, and all three checkers pass. Security review: no blocking finding
(`security-review.md`).

Left for the owner: an SDD change note for RC-09 and the implementation plan §3.6 line (R5, Q4), and
confirmation of the spoken label "Sample, not a real session" (P5).

## Not covered here

- Running the tool against the dev project. The owner runs it from runbook §6 after #41 and #224 are
  promoted and Hosting is redeployed.
- Native iOS and Android were not run on a device. The pill uses the same component as the safety pill.
