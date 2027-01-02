# #60 verification

## Re-run on 2027-01-01, on current `dev` plus #45

The branch took `dev` and the #45 accessibility work (PR #230), and every check ran again on a fresh web export.

- **This suite:** captures, navigation and regressions 45 of 45, and the demo 6 of 6. Navigation and regressions ran
  again after the last code change (the header's landmark), 21 of 21.
- **The #45 accessibility audit on this code:** 112 of 112, with 82 scans and no WCAG 2.2 AA violation. The keyboard
  walk goes through the new header links. `specs/45-a11y-audit/results/` holds this run.
- **One check was unreliable and is fixed:** it looked for the print frame, which the app removes about 45 ms after
  printing. It failed on a later run although the export worked. It now counts what the frame was handed, for the
  report's Export and for the one in the leave dialog.
- **Corrected after the merge:** the crisis-report check counted while the waiting screen was still showing, found no
  report and stopped early, so it proved nothing. It now waits for the report, and checks that the safety result comes
  first under the title, that the average comes after it, and that no score ring shows. 8 of 8 regressions pass on `dev` d5886e7.
- **App checks:** lint and types clean, and the tests for the screens this changes pass. CI runs the full suite.

- **Kept from `dev`:** the admin's link to the access requests (#76) is on the new Account screen, above Sign out. The
  header's section links have an address, which `HeaderTabs` needs since #240 so that Enter opens them.
- **Changed since December:** the grading screen now shows in the live flow (#228, F-1), and the report counts
  turns as the conversation does (#216, F-10). Captures 18, 20, 21, 23 and 24 show this.
- **Added:** the wide header is a `banner` landmark, which closes B5 of the #45 review on wide screens.
- **Removed:** `PageFrame`, which nothing uses after Account moved off it.
- **Seen, not fixed here:** the web shows a blank screen for about 0.3 s when it changes page (#271). It is on `dev`
  without this change too. The 18b capture waits for the card to be on top.

The rest of this file is the 2026-12-14 run.

## Original run, 2026-12-14

Run on 2026-12-14 against the deploy-style web export of `apps/student` at `origin/dev` cb0ed0c. The
export was rebuilt after the Lead's `npm ci` and uses only synthetic `EXPO_PUBLIC_*` values. Every check
is **fixture-based**: services are mocked by route interception, every other host is aborted, and the
microphone is a synthetic tone. Real-integration evidence is listed separately in `evidence-ledger.md`.

| AC | Proof | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 Every reference state has captures or a justified difference | 81 implementation captures: 26 MVP states, plus the 18b pending view, at web 1280, mobile web 390 and 412. Crisis rows 05, 06 and 22 are an approved difference (CD-6, #34). Row 30 is a prototype tool | `npx playwright test e2e/60-captures.spec.ts` | PASS (web and mobile web, 24/24). PARTIAL overall: Android emulator pending (Lead), iOS is an owner device check | `captures/`, `matrix.md` |
| AC2 Navigation, recovery, cancel/back/retry and report exits pass, with no dead controls | 12 journey tests, each checking the screen's visible controls against what the suite presses | `npx playwright test e2e/60-navigation.spec.ts` | PASS 12/12. One latent dead end (F-6) is unreachable in the MVP | `e2e/e2e/60-navigation.spec.ts` |
| AC3 Regressions covered | Covers: empty history, ring alignment at 1280 and 390, grading failed or unavailable shows no score, conduct-ended and lost attempts never reach a report, and crisis can't start | `npx playwright test e2e/60-regressions.spec.ts` | PASS 8/8 | `e2e/e2e/60-regressions.spec.ts` |
| AC4 Mismatches fixed, accepted or linked to their owners | Every state × platform has a verdict. The ranked findings and their dispositions are below | Side-by-side review (`compose.mjs`) | PASS: F-2, F-3, F-4, F-7 and F-8 fixed in #60 and re-captured; F-5, F-6, F-9, F-11 and F-12 approved (D-41 to D-45); F-1 → #228, F-10 → #216 | `matrix.md`, this file, `docs/design/figma-reference/discrepancies.md` (f) |
| AC5 Fixture vs real evidence kept apart, gaps linked for #56 | The ledger links the real evidence on #25, #32, #38, #40, #41, #42, #43, #44, #46 and #219/PR #220 | Read-only `gh issue view` | PASS | `evidence-ledger.md` |

Suite run: `60-navigation` + `60-regressions` + `60-figma-fidelity` (demo) gave **25 passed, 0 failed**, and
`60-captures` gave 24 passed. Lint and typecheck aren't applicable because the harness sits outside the app (#24).

**Re-run after the #60 fixes (2026-12-14),** on `feature/60-figma-fidelity` with a fresh export: the same three
specs gave **25 passed, 0 failed**, and `60-captures` gave **24 passed** and refreshed all 81 implementation
captures. Two harness lines changed: the Account heading is now "Your account". App checks: `npm test` 2,297
passed, 2 skipped (94 suites); `npm run lint` and `npm run typecheck` clean.

## Ranked findings

| # | State · platform | What differs | Disposition | Likely source |
|---|---|---|---|---|
| F-1 | 18 Grading · all | The live flow never shows the grading screen. After End session the session screen stays up for up to 200 s with the transcript and a disabled "Ending session…" button. The pending view opens only for a delivered `pending` report | **Resolved by #228**, which merged first (owner, 2026-12-14: "New Issue, after demo"); D-47 | `apps/student/src/session/PracticeSession.tsx:184-195` (end action, ending phase); `apps/student/src/report/ReportScreen.tsx:53` |
| F-2 | 01 Welcome, 27 Account · all | The Preview notice says "Scores aren't shown yet." That is false now, because the history shows labelled sample scores | **Fixed** in #60 with the owner's wording (2026-12-14): "Practice sessions and written feedback work now. Your practices aren't scored yet." | `apps/student/src/components/PreviewScreen.tsx:32`; `apps/student/src/auth/SignInPanel.tsx:99` |
| F-3 | 03, 04, 20, 25–27 · web 1280 | Desktop web has no header nav (brand, tabs, active pill). It uses the bottom tab bar, and the report uses an Android-style top bar. `HeaderTabs` exists but is never used. On mobile web the tabs have no icons | **Fixed** in #60: on web at 700 px and wider a header with the brand and the section links (current one marked, D-23) replaces the bottom tabs, and is hidden on session and report; the report's bar becomes the web header with Back. Narrow web tabs gain icons. Native unchanged | `apps/student/src/app/(student)/_layout.tsx:27-44` (icons hidden at :35); `apps/student/src/components/presentation/Navigation.tsx:26` |
| F-4 | 27 Account · all | Uses the generic preview layout instead of the profile card and the Session and Delete rows | **Fixed** in #60: "Your account" with Sign out and Delete account rows, no Preview notice, no identity (owner, 2026-12-14: "Figma rows, no identity") | `apps/student/src/app/(student)/account.tsx:4-9` |
| F-5 | 19 Grading failed · all | No "Retry grading" | Approved difference: #68 R7, D-41. The service claims the session before grading, so a second end can't regrade | `apps/student/src/report/failure.ts` (`gradingFailedView`) |
| F-6 | Failed report with `retry_grading` · all | "Try again" opens the pending view forever: no request and no control. No service sends `retry_grading` today | Approved for the MVP: unreachable, D-42 (#38 follow-up if a regrade route is added) | `apps/student/src/report/ReportScreen.tsx:116` |
| F-7 | 24 Leave dialog · all | Export is the outlined secondary button and "Leave and view scores" is the primary. There is no close X or icon | **Fixed** in #60 (UX, REP-2 "offers export first"): Export is the filled primary, the leave actions secondary, Keep reading quiet with initial focus | `apps/student/src/report/ReportScreen.tsx:312` |
| F-8 | 12, 13 recovery cards · all | Left-aligned with no icon tile, while the report failure cards are centred with one. 13 and 16 have no side card | **Fixed** in #60: 12 and 13 now use the centred icon-tile pattern; 16 already did. Side cards unchanged | `apps/student/src/session/SessionCard.tsx` |
| F-9 | 16 Conduct ended · all | "Return to scenarios" is teal primary. The prototype uses rose (danger) | Approved difference (owner, 2026-12-14), D-43: danger tone is for destructive actions | `apps/student/src/session/PracticeSession.tsx:367` |
| F-10 | 17 Text session · all | Turns are counted per exchange, not per message | **Settled by #216**, which merged first; D-46 | `apps/student/src/session/Thread.tsx` |
| F-11 | 08–11, 17 session chrome · all | The header shows the client avatar and name with an outlined End session. The prototype shows the brand, a centred timer and a quiet red link. The voice-check rows and "Use text instead" are styled differently | Header approved (owner, 2026-12-14), D-44. Voice-check styling: minor drift, accepted | `apps/student/src/components/presentation/SessionHeader.tsx`; `apps/student/src/session/VoiceCheck.tsx` |
| F-12 | 03 Library · all | Client names are swapped against the prototype (routine is Jordan) | Approved (owner, 2026-12-14), D-45: the names come from the scenario configs (#27) | `services/session` scenario configs |

Approved differences: 01/02 focused card (#164); 05, 06 and 22 crisis off (CD-6, #34); 23 print dialog
(#42, owner 2026-12-13); 29 deletion banner on /sign-in (D-21, #46); 04 no format radios (D-8, #29).
The educational boundary appears only on sign-in (as a footer) and in the report (W58). The prototype's
"What this is not" card and the boundary on the other screens are a layout difference; #30 closed on 2026-12-19 with
evidence that ETH-1 is met (D-48). Crisis states
05, 06 and 22 are owned by #34 (CD-6, D-49). All are recorded in `docs/design/figma-reference/discrepancies.md` (f).

## Not tested here

- Native Android captures (pending Lead).
- iOS captures (owner device check).
- VoiceOver and TalkBack (#45).
- Any live service: see the ledger.
- The time-limit end.
- The PR demo GIF was not recorded in this pass. (Recorded since, and again on 2027-01-01.) `e2e/e2e/60-figma-fidelity.spec.ts` (5 tests, one per AC) passes and is ready to record.
