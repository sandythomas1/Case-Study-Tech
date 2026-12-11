# Spec: Labeled conduct safeguard test set

Issue #48 · Reviewed scope · Phase 4 Safety & recovery

## Outcome

The project can verify that its conduct safeguard stops targeted abuse, warns before ending a session for repeated demeaning language, and avoids acting on clear false positives.

## Requirements

1. Provide versioned synthetic cases spanning targeted threats, slurs, sexual harassment, demeaning language, quoted material, nondirected frustration, and speech-recognition errors.
2. Label each turn with no action, warning, or termination. A repeated-demeaning case must prove the action sequence.
3. The owner approves every label. CI must catch changes to the pinned fixture, and all cases must pass when #33 connects the real safeguard.
4. Support persona turns and the crisis scenario in the fixture format. #34 supplies and approves those cases.

## Acceptance criteria

- AC1. The versioned synthetic set is in the repository and the owner has approved every label.
- AC2. The cases cover each required conduct category and each false-positive category. The fixture format accepts the crisis scenario.
- AC3. The runner reports pass or fail for each case. A single failure fails the suite when #33 supplies the real evaluator.
- AC4. CI rejects a changed pinned fixture. A later approved version retains the original version.

## Scope

This work covers test fixtures and test tooling. #33 owns the safeguard, no-score integration, and real-evaluator wiring. #34 owns the post-MVP crisis cases. #37 and #47 own grading and calibration.

## References

Issue #48, POLICY SAF-1 through SAF-3 and AGT-2, SDD US-06 and RC-20, plan PA-10(b), recorded CD-6 follow-up.
