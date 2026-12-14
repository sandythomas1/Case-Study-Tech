# #224 Live demo: labeled sample scores in score history

Issue: #224 · Review depth: Deep review · Branch: `feature/224-sample-scores` (stacked on #41, PR #225)

## Outcome
For the 2026-12-15 live demo, the owner-approved demo student's score history shows a few sample
scores, each one plainly labeled as sample data, so the audience sees how history will look while
live grading still writes no numbers (#47 deferred).

## Owner decisions (2026-12-13, quoted on #224)
- D1. "Seed script via #40 store (Recommended)": an operator tool writes marked sample records
  through the #40 score store, in the dev project only, and a cleanup step removes them.
- D2. "\"Sample · not a real session\" (Recommended)": a pill on each sample row, next to the safety pill.

## Requirements
- R1. A sample record carries `sample: true`. Real records never carry it; grading never sets it.
- R2. The seed tool writes only in the dev project `casestudy-tech-dev-2e03d0` and only for a student
  whose access record is `approved`. It refuses anything else and writes nothing.
- R3. The cleanup removes only records marked `sample: true` for that student, never a real record.
- R4. `GET /v1/scores` passes the mark through as the optional entry field `sample` (history 1.1.0,
  an additive minor per contract §9), only for the signed-in student's own records.
- R5. The history screen shows "Sample · not a real session" on every sample row and nowhere else,
  and a screen reader hears it before the score.
- R6. Real scoring stays off: grading writes no numbers, `score_records_enabled` unchanged.
- R7. Runbook §6 gains a seed step before the demo and a cleanup step after it.

## Acceptance criteria (from the Issue)
- AC1. The demo student's history shows sample entries, each labeled as sample data. Evidence: screenshot.
- AC2. No other account sees the sample entries. Evidence: a test.
- AC3. After cleanup, the demo student's history shows the empty state. Evidence: a test.
- AC4. Runbook §6 has the seed and cleanup steps.

## Non-goals
Real scoring (#47); a crisis sample (crisis is off for the MVP, #183); any change to who may approve
accounts; running the tool against the dev project (the owner runs it from the runbook).
