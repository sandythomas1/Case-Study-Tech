# Spec: Send completed live sessions to the validated grader (#68)

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/68 · Review Depth: Deep review · Satisfies RC-09, RC-10 · AG-2, AG-4, AG-7

## Outcome
When a student ends a practice session normally (End session or the time limit), the session service sends the
completed transcript to the grading service and the student sees their feedback report. Sessions that ended for
conduct, lost content or are incomplete are never graded. Nothing from the session is stored, apart from a
content-free once-per-session grading record.

## Requirements
- R1. On End session or the time limit, the session service builds the #66 payload and calls the private grading
  service with service identity (ID token; grading also verifies the caller in-service, AG-7).
- R2. Conduct-ended, lost and incomplete sessions are never sent; they take the no-score path.
- R3. A once-per-session grading record (named Firestore database `grading-records`, timestamps only) is claimed
  atomically before grading. A conduct ending creates the same record. An existing record means no grading, even
  for a replayed signed state from before the conduct ending (owner, 2026-12-10, #33 decision 2A).
- R4. The report returns to the client in the #59 shape.
- R5. The session screen opens `/library/report` with the report held in memory only (REP-1); #38's reader
  validates it and shows its failure path if it refuses the document.
- R6. The transcript is dropped from memory once grading succeeds or fails; a retry happens only within the same
  request and never writes the transcript anywhere.
- R7. A grading failure (timeout, provider error, #36 rejection) shows the grading-failed state (Fig. 9), writes no
  score record and offers a new practice.
- R8. Logging goes through the content-free helper (#63) only.
- R9. (Owner, 2026-12-11) The app disables End session while a turn is sending; if /end and a conduct-ending turn
  still race, the first to claim the record wins.
- R10. (Owner, 2026-12-11) Until grading is configured, End session keeps today's "feedback not available yet"
  behaviour. The grading CI build and roll is a follow-up Issue.

## Acceptance criteria (from the Issue)
- AC1. An integration test shows a synthetic completed session ending with the report delivered to the client.
- AC2. A client test shows a delivered report opening on the report screen, and a refused one showing the report
  screen's failure path.
- AC3. Tests show that conduct-ended, lost and incomplete sessions never call the grader.
- AC4. A test shows that resending a signed state from before a conduct ending, then ending the session, never calls
  the grader.
- AC5. A test shows that a grader failure produces the grading-failed state and no score record.
- AC6. A test shows that the session service holds no transcript after the report is delivered.
- AC7. A test shows that no log line contains turn text.

## Non-goals
Storing scores (#40); the report screen itself (#38); the grading logic (#35/#36); the grading CI build and
production roll (follow-up Issue, `.github/`); applying Terraform (owner, AGT-6).
