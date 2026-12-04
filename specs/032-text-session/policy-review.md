# Policy review: #32 (policy-reviewer, 2026-12-01, saved by the Lead)

**Verdict: FINDINGS, none blocking. No ESCALATE.** Checked: POLICY §1–§10, ARCHITECTURE §4–§10, transcript-storage D1–D9, the #31 and #29 owner decisions, and Issue #32.

## PASS

- SES-2, SES-3, SES-5, SES-6, SES-7.
- REC-2, REC-3, and REC-4 on the lost and ended screens.
- DAT-1, DAT-5, DAT-7.
- ARCHITECTURE §5, §7, §8.
- ACC-2, ACC-7.
- ETH-4 at code level.
- AGT-1, AGT-3.
- §9, §10.
- `save_transcript: false` is the only value consistent with D4, DAT-1 and RC-03 today.

## Findings (non-blocking)

| # | Where | Finding | Disposition |
|---|---|---|---|
| P1 | SessionScreen.tsx:471, copy.ts:108-109 | The ended card gives "reports aren't available" as the cause for every end reason, which is wrong for `empty_session`/`not_gradable` | Fix: make the copy reason-aware (reviewer's option 1) |
| P2 | copy.ts:109 vs scenario `feedback_timing` | Preparation says "Feedback: After completion", but the ended card says reports aren't available. This is dev-only (DAT-6) | Owner check in the PR (the wording until #38) |
| P3 | sessionApi.ts:14 | A future gap: once #68 stores transcripts, a hard-coded `false` means nothing is ever saved. The D4 per-session notice needs an Issue that #68 depends on | Owner follow-up in the PR and brief |
| P4 | conversation.ts:183-191 | A reply that arrives after zero is kept in the ended state but never shown. Once grading exists, a report could quote an unseen turn | Follow-up note for #68/#38 |
| P5 | README / ui.md | On web, browser back or reload abandons the attempt with no unscored message (REC-4). It is disclosed | Stated in the PR |
| P6 | SessionScreen.tsx:410 | The comment cites SES-6, but the rule is SES-7 | Fix |
