# Review: #75 access-state screens

Review depth: Standard. Reviewers: security-reviewer (threat model D1, audit D5), policy-reviewer (D6),
ux-language-advocate (design D2, review D8), qa-tester (D4, re-check D10). No ESCALATE.

Owner decisions 2026-11-30 (verbatim): Waiting screen "Add 'Check again' (Recommended)"; Denied screen
"'Ask your instructor' line (Recommended)"; profile_unusable next step "Both (Recommended)".

| ID | Severity | Source | Finding | Disposition |
|---|---|---|---|---|
| Q-D1 | Medium (AC5) | QA | Focus dropped to `<body>` after a failed Request access / Check again / Try again | Fixed in round 1: AccessScreen returns focus to the pressed button on web; Button unchanged (#24 Tab-order rule) |
| Q-D2 | Low | QA | Web document title never changed per state | Fixed in round 1: "<h1> · Case-Study-Tech" set by AccessScreen, boot view included |
| Q-D3 | Low | QA | "Your access is approved." not announced on web | Fixed in round 1: visually hidden polite live region on web |
| O2 | Low | QA | A revoke found by a re-read showed no "Your access has changed." | Fixed in round 1 |
| S-1 | Low | security | Poll budget reset on every foreground / iOS `inactive` bounce | Fixed in round 1: budget per account and waiting period; `inactive` counts as foreground |
| S-2 | Low | security | A late POST answer could overwrite a newer read | Fixed in round 1: sequence check before applying the POST answer |
| S-3 | Low | security | No Sign out while restore's refresh is in flight (≤ 15 s) | Accepted: pre-existing, bounded by the transport timeout, outside C9.1 |
| S-4 | Low | security | Deep-link tests didn't assert a call allowlist | Fixed in round 1: every call must be one of five auth/access/deletion paths |
| P-1 | Non-blocking | policy | Design matrix named "instructor" as the decider (POLICY §1: only the admin) | Fixed by the Lead in screen-state-matrix.md |
| P-2 | Non-blocking | policy | Delete dialog says "account and saved scores"; DAT-3 also deletes the access request | Deferred: copy predates #75 (#46); follow-up Issue |
| U-1 | Non-blocking | UX | "Access changed" and "Still waiting" showed the success tick | Fixed in round 2: neutral Notice (info mark, no tick) |
| U-2 | Non-blocking | UX | profile_unusable gave no next step; button disabled | Fixed in round 2: owner's copy, button hidden, focus to h1 |
| U-3 | Non-blocking | UX | Sign in / Account / tabs use PageFrame headers; access screens use #58 PageHeader | Deferred: follow-up Issue to move PageFrame screens to Brand + PageHeader |
| U-4 | Non-blocking | UX | "Check again" (secondary) and "Sign out" (quiet) look nearly the same weight | Deferred: #58 button tones |
| U-5 | Non-blocking | UX | Checking h1 and status repeat the same words | Accepted: ui.md design, status is the polite announcement |
| U-6 | Non-blocking | UX | Demo flow 2 and captions unclear ("instructor approves", "R7 … 403", caption over tab bar) | Fixed by QA in the re-recorded demo |
| O1 | Low | QA | axe `region` best-practice on every screen, incl. pre-#75 | Accepted: shared page frame (#24 scope) |

Fix rounds: 2 (cap 2). Blocking findings open: none.
