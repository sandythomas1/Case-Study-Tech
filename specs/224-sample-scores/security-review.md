# #224 security review (audit, pre-ship)

Reviewer: security-reviewer, 2026-12-14 (overnight run). Verdict: FINDINGS, none blocking.
CRITICAL 0 · HIGH 0 · MEDIUM 0 · LOW 3 · INFO 3. Saved by the lead (audit mode writes no files).

## Findings

| # | Severity | Where | Finding | Disposition |
|---|---|---|---|---|
| S1 | LOW | `apps/student/src/history/history.ts` (the #41 reader), contract v1 §7, runbook §6 | `sample` is an additive minor, so a client with #41 but without #224 (a stale Hosting bundle) would show seeded samples as real scores with no pill | Fixed: runbook check by eye, off camera, that every row shows the pill; otherwise `remove` before recording |
| S2 | LOW | runbook §6 | `gcloud auth application-default login` as Owner leaves a long-lived refresh token after the demo | Fixed: runbook revokes ADC after `remove` |
| S3 | LOW | runbook §6 | The uid on the command line lands in PSReadLine history, which an on-camera up-arrow could recall | Fixed: the tool asks for the uid at a hidden prompt when `--student` is left out, and the runbook uses that |
| S4 | INFO | `tools/sample_scores.py` | A failure partway through `seed` leaves some records; a DeletionPending failure printed "check your sign-in" | Fixed: a distinct message for a pending deletion; runbook says "if seed fails, run remove" |
| S5 | INFO | `tools/sample_scores.py` | The delete has no precondition (time-of-check/time-of-use, theoretical: records are create-only) | Fixed: delete with `last_update_time` of the snapshot read |
| S6 | INFO | `tests/test_sample_scores_emulator.py` | No test that `remove` leaves records whose mark is `false`, `1` or `"true"` | Fixed: parametrized emulator case |

## Answers (verified)

1. The tool writes or deletes only `students/{uid}/scores` in the dev project: project pinned; emulator
   project only with `FIRESTORE_EMULATOR_HOST`; uid fully matches `[A-Za-z0-9]{1,128}`; the #40 store
   re-checks uid and UUIDv4 session id; `remove` queries the direct subcollection only.
2. `remove` deletes only `sample == True` documents and re-checks `is True`. `seed` goes through the #40
   transaction, which refuses once `account_deletions/{uid}` exists; it also refuses a non-approved student.
3. Output is fixed messages and counts plus an exception type name; the access read is masked to `state`.
4. Production builds `ScoreCandidate` without `sample` (default False). `tools/` is not in the grading
   image (Dockerfile copies `cst_grading` only; the dockerignore allowlist excludes `tools`). Accounts
   accepts only exactly `True`; the app refuses any other value. Client writes to scores are denied by
   the rules, and account deletion erases samples with the other scores.
5. Runbook: owner-only, off camera, uid never pasted into recordings (plus S2, S3).

Firestore rules: no change needed (`students/{studentId}/scores` read-only for the active owner, no client writes).
