# #76 Admin access-request queue screen: verification

Final check: commit `9c939e6` on `feature/76-admin-queue-screen`, 2026-12-18, Windows. **Verdict: PASS, 5 of 5.**
All seven defects found in rounds 1 and 2 are closed.

## Acceptance criteria

`screen` = `apps/student/tests/admin/access-requests-screen.test.tsx`, `web` = `apps/student/tests/web/admin-queue.test.tsx`,
`browser` = `e2e/e2e/76-admin-queue.spec.ts` on the real web export, at 1280 and 390 px unless it says otherwise.

| AC | Tests or screenshots | Command | Result | Evidence |
|---|---|---|---|---|
| AC1 A non-admin never sees the route or the menu entry; a direct visit shows the not-authorized state | `screen` "AC1 · …"; `browser` "AC1 · …" | `npm test`; Playwright | PASS | No entry on Account or the access screen (missing, pending, denied). Every page text and document title shown during a direct visit was recorded: none names the queue before the first answer or after a failed first call, until "This page isn't available". That page's own sentence, "Access requests can only be reviewed by the program administrator.", is agreed copy. `first-load-*.png`, `not-available-non-admin-*.png`, `account-*admin-*.png`, `access-screen-*admin-*.png` |
| AC2 Each action, with the Deny and Revoke confirmations | `screen` "AC2 · each action", "R5 · …"; `browser` "AC2 · …" | same | PASS | Approve, Revoke, Approve again and Deny each sent one request with the right version. Deny and Revoke send nothing until confirmed; the group is named by the question and described by the consequence, with the name on its own line. A double press sends once, and only that row waits. `pending-list-*.png`, `deny-confirmation-*.png`, `revoke-confirmation-*.png`, `row-busy-*.png` |
| AC3 Conflict, uncertain outcome, empty queue, empty filter | `screen` "AC3 · …"; `browser` "AC3 · …", "R4 · …" | same | PASS | Exact Issue words. A lost connection (saved or not), a 503, an unreadable 200 and a real 15 s timeout claim neither outcome and send one request. The uncertain alert stays through Refresh and every filter, shows beside another account's message, and goes only after a definite answer for its account. `conflict-*.png`, `uncertain*.png`, `rejected-*.png`, `empty-*.png` |
| AC4 Accessibility: labels, focus, keyboard-only use | `web` "AC4 · …"; `browser` "AC4 · …", "shared Button · …", axe in 16 states | same | PASS | Labels, axe and keyboard use pass, including Back. After every action focus lands where `ui.md` §5 says, and the ring is only on the control that has focus. See "Focus" below. `shared-button-*.png` |
| AC5 Screenshots use mocked responses and synthetic people only | `browser` "AC5 · R9 · …"; all 59 screenshots looked at | Playwright | PASS | Every API and Google call was intercepted; no other host was contacted in the AC5 run, and the export holds no gateway address. Emails are under example.com. No name, email or uid in addresses, storage, title or console |

## Focus after an action (D6)

Each row ran at 1280 and 390 px with the answer held back, pressing Enter on the focused button. `document.activeElement` and
the drawn rings were both read: while waiting (no ring on any button or link), after the answer, and after any reload.

| Action | Focus afterwards |
|---|---|
| Refresh, loaded or failed | Refresh, with its ring |
| Try again, failed again | Try again, with its ring |
| Try again, loaded | the h1 |
| Load more, loaded | the email of the first new request |
| Load more, failed | Load more requests, with its ring |
| Approve, saved; Deny, confirmed | the status of that row |
| Approve, rejected, uncertain or conflict | the message |
| Any of the above, when the reader moved to the Approved filter meanwhile | stays on that filter, with its ring |

Control: on the round 2 build all 44 of these tests fail. With the "no ring while waiting" step taken out, 34 still fail, 18 of
them because focus is in the wrong place.

The shared `Button` was also checked on two other screens at 1280 px. Access screen: Check again, and Request access with a
failed request, show the ring on Tab, none while busy, and the ring again on the same focused button afterwards. Account: the
ring follows Tab from Sign out to Delete account, and returns to Delete account after Escape closes its dialog.

## Round 2 (commit `9a26804`): FAIL, 4 of 5

62 of 66 browser tests passed; `npm test` 2499 passed, 2 skipped.

| # | Round 2 | At `9c939e6` |
|---|---|---|
| D6 Medium | Refresh lost focus to the page body, and rings stayed on Refresh and Approve without focus | Closed. See "Focus" |
| D7 Low | The confirmation broke ordinary emails mid-word in the table from 960 to about 1020 px | Closed. The table now starts at 1040 px; the three ordinary addresses stay whole, in the list and the confirmation, at 700, 768, 960, 1039 and 1040 px |

Accepted by the lead: very long addresses may take two or more lines, and at 1040 px the question mark may wrap alone. It also wraps
alone at 320 px, and at 1280 px for a 24-character address (`confirmation-open-w320.png`, `unbroken-name-confirmation-1280.png`).

## Round 1 (commit `e346ba9`): FAIL, 3 of 5

43 of 54 browser tests passed; `npm test` 2465 passed, 2 skipped. All five defects were closed at `9a26804` and their tests pass again now.

| # | Round 1 | Now |
|---|---|---|
| D1 High | Back did nothing with Enter on web | Closed. Enter and a click both go back for the admin, a non-admin and an admin without approval: no document load, same page instance, one sign-in |
| D2 High | A non-admin saw the admin title, filters and Refresh before the first answer and after a failed call | Closed. See AC1 |
| D3 Medium | Opening the queue did not focus the h1 | Closed. Focus lands on the h1 from the link and on a direct visit, and a late first answer, a refresh, the reload after an uncertain outcome and a tab-visibility event do not move it from where the reader went |
| D4 Low | A long name with no spaces ran out of its card | Closed. It wraps at 390 and 1280 px, in the list and the confirmation |
| D5 Low | The uncertain alert said the list had reloaded when it had not | Closed. The sentence is gone, also when the reload fails |

Round 1 also ran 19 mutations of the queue code; the repo's own tests caught all 19. They were not repeated.

## Accessibility, against WCAG 2.2 AA (POLICY ETH-4)

- axe 4.11 (`wcag2a/aa`, `wcag21a/aa`, `wcag22aa`, best practice): no violation in 16 states at both widths, including
  the access check, its failure, the kept uncertain alert, two messages at once and a rejected decision, nor with a
  confirmation open at 320, 700, 768, 960, 1039 and 1040 px. The best-practice rule `region` is filtered, as in #38 and
  #41, because the app shell fails it on every screen. axe does not detect focus faults such as D6.
- Keyboard (2.1.1): every control is reached in reading order and works, including Back, Cancel and Escape.
- At each Tab stop: a visible ring (2.4.7), not hidden (2.4.11), at least 44 px high (2.5.8 asks for 24).
- At 320 px nothing scrolls sideways (1.4.10). Cards show below 1040 px and the table from 1040 px.

## Counts

| Check | Result |
|---|---|
| `npm test` (`apps/student`) | 2520 passed, 2 skipped, 0 failed; 98 of 99 suites ran, 1 skipped |
| `npm run lint`, `npm run typecheck` | clean |
| Browser tests | 112 passed, 0 failed |
| Demo tests | 5 passed |

## Demo

`demo/76-admin-queue-screen.gif` (28.6 s, 7.1 MB, 1280 px) and `.webm`, recorded on `9c939e6`; not committed.

## Not proven

- Native Android and iOS on a device or emulator; Jest covers the native render only.
- The live #73 service: it was mocked, so real tokens, admin claims and cursors were not used.
- The shared `Button` on screens other than the queue, the access screen and Account, beyond the repo's own tests.
- Browsers other than Chromium, screen readers, 200% text size and voice control.
- A non-admin's direct visit was a history navigation inside the running app. On web a full page load ends the sign-in, so
  that case goes to Sign in (tested).

How to run the browser tests and the recording: `e2e/README.md`.
