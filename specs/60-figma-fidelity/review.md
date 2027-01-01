# Review: 60-figma-fidelity

Review depth: Standard. Reviewers: ux-language-advocate (dispositions, then a check of the fixes against the
captures) and policy-reviewer (the user-visible copy, Account and navigation). No security reviewer: the
change touches no auth, access rules, secrets or data.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | UX | SHOULD-FIX | The shared amber card showed a Wi-Fi icon on the microphone-denied screen (09) | **Fixed** (Lead): `SessionCard` gets an `icon` prop and VoiceCheck passes `mic`. Test in `tests/session-card.test.tsx`. 09 recaptured by QA |
| 2 | UX | NIT | On wide web, the header's "Library" tab on Preparation could be a dead control | **Covered**: QA added a 60-navigation assertion (Preparation → header Library → library list) |
| 3 | UX | NIT | Account helper text is read twice when a screen reader reads straight through | Accepted: it helps people who tab straight to the buttons |
| 4 | UX | NIT | Leave dialog is left-aligned and has no icon tile or close X | Accepted: Esc and "Keep reading" close it |
| 5 | UX | NIT | The Sign out secondary button has a teal edge | Accepted: the design system's secondary style, which adds contrast |
| 6 | Policy | NON-BLOCKING | D-48 (educational boundary) read as an accepted difference, not as an ETH-1 gap | **Fixed**: D-48 names ETH-1. #30 then closed on 2026-12-19 with evidence that ETH-1 is met, and D-48 says so |
| 7 | Policy | NON-BLOCKING | D-41 and D-42 said "Approved" without naming an approver | **Fixed**: "Accepted, UX review 2026-12-14" |
| 8 | Policy | NON-BLOCKING | The deletion copy names "saved scores" but not saved transcripts (DAT-3) | Deferred. It is accurate today, because no transcripts are stored. The copy must add "saved transcripts" when transcript storage lands (see the transcript-retention decision) |
| 9 | Lead | NIT | `PageFrame` in `src/components/Page.tsx` is unused on this branch | **Done** 2027-01-01: deleted after this branch took #45 |
| 10 | Policy, 2027-01-01 | NON-BLOCKING | D-48 still reported an open ETH-1 gap after #30 closed, and five other records were out of date | **Fixed** in the records |
| 11 | Policy, 2027-01-01 | NON-BLOCKING | No Issue tracks the "saved transcripts" wording (row 8) | **Fixed**: added to the follow-ups in `docs/decisions/transcript-storage.md` |
| 12 | Policy, 2027-01-01 | NON-BLOCKING | The empty history says to practice "to see your scores here", but no live practice has a score yet | Linked: #272, for the owner's wording |
| 13 | Policy, 2027-01-01 | NON-BLOCKING | The Preview notice becomes false when numerical scoring is turned on | Linked: comment on #47 |

No blocking finding remains open.

Owner decisions (2026-12-14, verbatim, also in build-log.md): F-2 "New text, after demo (Recommended)"; F-1
"New Issue, after demo (Recommended)" → #228; F-4 "Figma rows, no identity (Recommended)"; F-12/F-9/F-11
"Approve all three (Recommended)".
