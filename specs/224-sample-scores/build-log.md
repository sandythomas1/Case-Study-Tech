# Build log · #224 sample scores

- 2026-12-14 00:15 · Overnight run (brief `C:/Users/sandy/Desktop/dev/docs/overnight/2026-12-13.md`). Claimed #224: Ready → In Progress.
- Base: `origin/feature/41-score-history` (PR #225), because the label lives on the #41 screen. PR goes into `dev`, merges after #225.
- Surfaces: data (score record format, contract §7), backend (accounts `/v1/scores`, grading score store), operator tool, UI text (owner-decided), runbook.
- Architecture note: ARCHITECTURE §5 says only the grading service writes scores. D1 (owner) implies a narrow exception: an owner-run tool, dev only, sample-marked only. Recorded as a consequence of D1, flagged for the owner's Deep review; not a new decision.
- Roster: lead implements (cohesive, ~6 files per layer); security-reviewer (audit) — expected to reduce: risk that the tool can write outside the demo student/dev project or delete a real record; policy-reviewer — expected to reduce: risk the contract/architecture/policy wording drifts from D1, DAT-2 and contract §9. QA by the lead (tests + Playwright demo).
- 00:20 · Implemented (lead): grading `ScoreCandidate.sample` + `score_record` mark; `tools/sample_scores.py` (seed/remove, dev-only, approved-only, mark-only delete); accounts `HistoryEntry.sample` (exactly true) + history 1.1.0; contract checker; app parser/pill/spoken label; contract v1/v2, ARCHITECTURE §5 exception, runbook §6; e2e harness.
- Checks: grading 846 passed + emulator 11 passed; accounts 514 passed + emulator 18 passed; scripts/ci 447 OK; app history suites 111 passed, lint/typecheck clean; browser 5/5.
- Dispatch · security-reviewer (audit) · routing: can the tool write outside dev/the approved demo student, delete a real record, or leak a uid; does the accounts mark validation fail closed?
- Dispatch · policy-reviewer · routing: does the diff stay inside D1/D2, DAT-2/DAT-6, contract §9 (additive minor), ARCHITECTURE §5 wording, and the Issue's ACs?
- 00:22 · security-reviewer: FINDINGS, none blocking (LOW 3, INFO 3) → all six fixed (hidden uid prompt, ADC revoke + by-eye label check in runbook, DeletionPending message, delete precondition, extra emulator case). `security-review.md`.
- 00:24 · policy-reviewer: **ESCALATE** (Q1): POLICY SCO-3/REP-3/§2/DAT-2, ARCHITECTURE §7/§8 and contract §7 opening still forbid stored scores with no session; only ARCHITECTURE §5 records D1. Non-blocking P3/P4/P6/P7 fixed; P5 (spoken form) left for the owner. `policy-review.md`.
- 00:29 · Palette test caught `#224` in two app comments (reads as a hex colour) → reworded "Issue 224". Grading 847 passed, accounts 514 passed, scripts/ci OK, history + palette 117 passed.
- 00:31 · **PARKED (L2, overnight override).** An ESCALATE goes to the owner and is never settled by the lead (project CLAUDE.md). Work stays uncommitted and unpushed in this worktree. Resume with `/build 224-sample-scores` in `C:/Users/sandy/Desktop/dev/applied_ai_behavioral_sciences-overnight-224-sample-scores` once the owner answers.

DECISION NEEDED: How the docs should record stored sample scores (#224)

Why this matters
You chose to seed sample scores as stored records. POLICY still says the app never fabricates a score
(SCO-3) and that history holds only records of completed sessions (REP-3, §2, DAT-2), and ARCHITECTURE
§7 and §8 agree. Merging the code without changing those texts leaves the docs contradicting the app.

A. Add one narrow demo-only exception to POLICY and ARCHITECTURE in this PR (Recommended)
   Practical effect: I draft a short exception under SCO-3/REP-3/DAT-2 and matching ARCHITECTURE §7/§8
   and contract §7 edits (sample: true, labeled, dev only, an approved test account you name, removed
   after each demo, never staging or production). You approve the wording in the Deep review.
   Tradeoff: one more paragraph of policy to review, but code and docs agree.

B. Treat the #224 comment as the record and change no policy text
   Practical effect: the PR ships as built.
   Tradeoff: fastest, but every later policy review will flag the contradiction.

C. Skip sample scores for Tuesday's demo
   Practical effect: history shows the empty card; you say in one sentence that scores arrive with #47.
   #224 stays parked or is closed.
   Tradeoff: no policy change and no made-up numbers on screen, but no history preview in the demo.

## Resumed 2026-12-14

- Owner chose A: "add the narrow demo-only policy exception for #224".
- Drafted POLICY SCO-10 (with references in SCO-3, REP-3, DAT-2 and §2), ARCHITECTURE §5/§7/§8, and contract v1 §7/§9.
- Policy re-review: PASS WITH FINDINGS. R1 (blocking wording: dev and staging share the development project), R2, R3, R6 and R7 fixed. R5 (plan §3.6) and an SDD change note left for the owner. P5 (spoken label) still open.
- scripts/ci: 447 OK; check_report_contract, check_synthetic_fixtures and check_anchor_spec pass. Code unchanged since the full runs recorded in verification.md.
