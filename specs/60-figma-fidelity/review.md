# Review: 60-figma-fidelity

Review depth: Standard. Reviewers: ux-language-advocate (dispositions, then a check of the fixes against the
captures) and policy-reviewer (the user-visible copy, Account and navigation). No security reviewer: the
change touches no auth, access rules, secrets or data.

| # | Source | Severity | Finding | Disposition |
|---|---|---|---|---|
| 1 | UX | SHOULD-FIX | The shared amber card showed a Wi-Fi icon on the microphone-denied screen (09) | **Fixed** (Lead): `SessionCard` gets an `icon` prop and VoiceCheck passes `mic`. Test in `tests/session-card.test.tsx`. 09 recaptured by QA |
| 2 | UX | NIT | On wide web, the header's "Library" tab on Preparation could be a dead control | **Covered**: QA added a 60-navigation assertion (Preparation → header Library → library list) |
| 3 | UX | NIT | Account helper text is read twice when a screen reader reads straight through | Accepted: it helps people who tab straight to the buttons |
| 4 | UX | NIT | Leave dialog is left-aligned and has no icon tile or close X | Accepted: Esc and "Keep reading" close it (D-46 area) |
| 5 | UX | NIT | The Sign out secondary button has a teal edge | Accepted: the design system's secondary style, which adds contrast |
| 6 | Policy | NON-BLOCKING | D-47 (educational boundary) read as an accepted difference, not as an ETH-1 gap | **Fixed**: D-47 now names ETH-1 and says #30 must close it before #70 |
| 7 | Policy | NON-BLOCKING | D-40 and D-41 said "Approved" without naming an approver | **Fixed**: "Accepted, UX review 2026-12-14" |
| 8 | Policy | NON-BLOCKING | The deletion copy names "saved scores" but not saved transcripts (DAT-3) | Deferred. It is accurate today, because no transcripts are stored. The copy must add "saved transcripts" when transcript storage lands (see the transcript-retention decision) |
| 9 | Lead | NIT | `PageFrame` in `src/components/Page.tsx` is unused on this branch | Deferred: removing it now would conflict with PR #230 (#45). Delete it once both have merged |

No blocking finding remains open.

Owner decisions (2026-12-14, verbatim, also in build-log.md): F-2 "New text, after demo (Recommended)"; F-1
"New Issue, after demo (Recommended)" → #228; F-4 "Figma rows, no identity (Recommended)"; F-12/F-9/F-11
"Approve all three (Recommended)".
