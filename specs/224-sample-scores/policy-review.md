# #224 policy review

Reviewer: policy-reviewer, 2026-12-14 (overnight run). Verdict: **ESCALATE** (Q1, to the owner).
Saved by the lead (the reviewer is read-only).

Checked: POLICY §1–§10, ARCHITECTURE §5–§10, report contract v1 §7/§9/§10/§11 (D-5), v2 §9, runbook
§1/§2/§6, the grading Dockerfile, Issue #224 with the owner's decisions D1 and D2 (2026-12-13).

## Findings

| # | Severity | Where | Finding | Disposition |
|---|---|---|---|---|
| P1 | BLOCKING | `services/grading/tools/sample_scores.py` (the candidates) | POLICY SCO-3 "Never produce a partial, estimated or fabricated score (RC-09)" and ARCHITECTURE §8 "never produce a score…" still hold: the tool makes scores with no session. D1 is recorded only in ARCHITECTURE §5 | **Escalated to the owner (Q1)**, not settled by the lead |
| P2 | BLOCKING | `score_store.py` `ALLOWED_FIELDS`, accounts `HistoryEntry.sample` | REP-3 ("only score records from completed sessions"), POLICY §2 "Score record" ("per scored completed session") and DAT-2 are not amended. Contract D-5 says a new score-record field amends DAT-2 and the ARCHITECTURE §7 row, which is the owner's call; ARCHITECTURE §7 and contract v1 §7's opening still say the opposite | **Escalated to the owner (Q1)** |
| P3 | non-blocking | contract v1 §9 and §7 `sample` row | A reader that ignores `sample` shows a made-up score as real, so it isn't safely ignorable | Fixed: the row says a history reader must not ignore it, and that no history reader shipped before 1.1.0 |
| P4 | non-blocking | ARCHITECTURE §5 | The code checks "approved in dev", not "the demo student" | Fixed: "an approved test account the owner names (the demo student)" |
| P5 | non-blocking | `copy.ts` `sampleSpoken` | The spoken form "Sample, not a real session" swaps "·" for ","; the owner quoted only the visible label | Open for the owner to confirm in review (named in the brief) |
| P6 | non-blocking | runbook §6 vs §2 | Denying the demo account before `remove` leaves the samples, because `remove` refuses a non-approved account | Fixed: runbook says run `remove` before denying |
| P7 | non-blocking | runbook §6 structure | The subsection split the step table from "Update this table…" | Fixed: moved below that paragraph |
| P8 | non-blocking | AC1 evidence | The screenshot's data is mocked; the chain seed → Firestore → `/v1/scores` → screen is proven in pieces (emulator, accounts, app). Live proof comes at the owner's runbook dry run | Recorded in verification.md |

Rules checked and met: DAT-1, DAT-5, DAT-6, DAT-7, ACC-2, ACC-7, ACC-9, AGT-6, SCO-2, SCO-9, REP-4,
REP-5, the POLICY §10 grading-grant risk (untouched), POLICY §9. Runbook rules: no `access/*` seeding,
approval gate untouched, owner-only and off camera.

## Q1 (escalated, verbatim options)

The owner approved labeled sample scores on #224, and ARCHITECTURE §5 records it, but POLICY SCO-3,
REP-3, the §2 "Score record" definition, DAT-2, the ARCHITECTURE §7 row, §8 and the contract v1 §7
opening still say otherwise. How should the record show the decision?

1. Recommended: one narrow demo-only exception in this PR under SCO-3/REP-3 and DAT-2, with matching
   edits to ARCHITECTURE §7, §8 and the contract §7 opening: `sample: true` records, labeled "Sample ·
   not a real session", dev project only, an approved test account the owner names, removed after each
   demo, never in staging data or production. The owner approves the text in the Deep review. If
   RC-09 is read as covering demo samples too, add an SDD change note as for transcript storage.
2. Treat the #224 comment as the record and leave POLICY as it is. Fastest, but merged code then
   contradicts POLICY and every later AGT-1 review flags it.
3. Drop stored records and show labeled app fixtures for the demo student. No made-up scores stored,
   but reverses D1, and contract §10 makes production builds refuse fixtures (preview build only).

## Re-review after the owner's choice (2026-12-14)

The owner chose option 1 on 2026-12-14: "add the narrow demo-only policy exception for #224". The
lead drafted POLICY SCO-10, with references in SCO-3, REP-3, DAT-2 and the §2 "Score record" term,
plus ARCHITECTURE §5, the §7 score-record row, a new §8 invariant and the contract v1 §7 opening.

Reviewer: policy-reviewer. Verdict: **PASS WITH FINDINGS**. P1 and P2 are resolved. The exception is
narrow: SCO-3 and REP-3 each name SCO-10 as their only exception, and the code adds one boolean field.

| # | Severity | Where | Finding | Disposition |
|---|---|---|---|---|
| R1 | BLOCKING (lead-fixable) | POLICY SCO-10, ARCHITECTURE §7 row | "never in staging" contradicts ARCHITECTURE §9: `dev` and `staging` both run in the development project | Fixed: "never … in the production project" |
| R2 | non-blocking | contract v1 §7 | "a real student's live history" contradicts SCO-10 | Fixed: "the demo student's live (non-fixture) history" |
| R3 | non-blocking | contract v1 §9 | §9 says readers ignore unknown optional fields; `sample` must not be ignored, and #41's readers would ignore it | Fixed: a §9 exception line. The PR says #225 and #224 are promoted together |
| R4 | non-blocking | SCO-10, ARCHITECTURE §5 | Code enforces the dev project and an approved account only; "demo student", "never a real student" and removal after each demo are rules on the owner | Accepted: worded as rules on the owner |
| R5 | non-blocking | implementation plan §3.6 line 456 | "A server-side score write that happens only from a validated report" is not amended, and the plan outranks POLICY | Left for the owner (the plan and the SDD are the owner's) |
| R6 | non-blocking | POLICY §2 "Score record" | The term didn't mention the `sample` mark | Fixed |
| R7 | non-blocking | Issue #224 | No comment recorded the 2026-12-14 choice | Fixed: the lead posts it before the PR |
| Q4 | owner | SDD RC-09 (and one line of RC-04) | The reviewer recommends a short SDD change note, as for transcript storage (POLICY line 14). Not checked against the SDD text | Left for the owner |
| P5 | owner | `copy.ts` `sampleSpoken` | The spoken label "Sample, not a real session" still waits for the owner's confirmation | Open |
