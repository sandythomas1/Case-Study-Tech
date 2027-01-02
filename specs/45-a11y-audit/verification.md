# Verification: #45 accessibility audit (web part)

## Re-run on 2027-01-01, after taking `dev` 6de5350

The lead merged `dev` and re-ran the whole harness against a fresh web export: **112 passed, 0 failed**. That is
82 axe scans with 0 AA violations, 0 targets under 24 px, and 34/34 reflow, zoom, spacing and long-conversation
checks.

- **New state:** `session-waiting`, the screen shown while a session is graded (#228). Its first scan failed at
  320x256 (D2, `scrollable-region-focusable`, 2.1.1). On web the area now takes focus. Regression test:
  `tests/web/session-screen.test.tsx`.
- **Live voice, added after the PR review:** `voice-active`, `voice-reply-as-text` and `voice-interrupted`, with a
  synthetic tone in place of the microphone. The review measured the voice stage at 0 px at 320x256 (D3, 1.4.10),
  which the audit had missed because it never opened live voice. The stage now keeps 160 px
  (`results/*-stage-height.txt`). Regression test: `tests/web/voice-session.test.tsx`, which failed before the fix.
- **Conflict:** the web-only scroll wrapper now sits inside the session body that #228 hides during the wait.
- **Landmark:** the admin request queue (#76) also has one `main`. Its jest test checks that.
- **Harness:** the text-spacing check skips elements of 1 px or less, which hold words for screen readers only.
- **Changed announcements:** the wait now says "Preparing your feedback." (#228). When the time runs out, "Time is
  up" reaches two live regions, the timer's and the wait's. That comes from `dev` and is followed up in #253.
- `results/` and `axe-results.md` are from a second run the same day, on this code plus #60's header and Account
  screen: 112 passed again. `screenshots/` are from 2026-12-14, except
  `*session-waiting*` and the three live voice states.

The rest of this file is the 2026-12-14 run.

## Original run, 2026-12-14

QA re-ran this on 2026-12-14, after the implementer's fixes for D1, B1, B2 and B3. Those fixes were uncommitted in
the working tree of `feature/45-a11y-audit`, from dev `cb0ed0c`. The deploy-style web export of `apps/student` was
rebuilt from that tree. Harness: `specs/45-a11y-audit/e2e/` (see its README). It runs from a copy outside the repo,
with mocked accounts and session services, synthetic data only, and every other host aborted. Chromium is
Playwright 1.65.0; axe-core is 4.11.0. Scope: `routine_intake` and `resistant_client`. Crisis is out of scope (#34).
R6 (TalkBack) belongs to the Lead. VoiceOver is the owner's device check.

Suite: `npx playwright test e2e/45-wcag-axe.spec.ts e2e/45-keyboard-flow.spec.ts e2e/45-announcements.spec.ts`
gives **92 passed, 0 failed**. `e2e/45-a11y-audit.spec.ts` (demo) gives **3 passed**.

## Results

| Req | Test(s) / evidence | Command | Result | Evidence |
|---|---|---|---|---|
| R1 keyboard only (AC1, web) | `45-keyboard-flow.spec.ts`. The full flow at 1280 uses only `page.keyboard` after `goto`: sign-in → library → preparation → text session → end dialog → report → export → leave dialog → populated history → account → delete dialog, cancelled with both Escape and Cancel. A 390 px run covers the resistant client and the empty history. The access states are request, check again and denied. Every Tab stop is checked for a visible ring, ring contrast of at least 3:1 (1.4.11) and not being obscured (2.4.11). Each of the 3 dialogs moves focus to its safe button, keeps Tab and Shift+Tab inside, closes on Escape and returns focus to its opener. No keyboard trap. | `npx playwright test e2e/45-keyboard-flow.spec.ts` | **PASS** (3/3). Every app control now uses the app's 3 px teal ring, including history rows and the conversation log (inset, 6.32–6.8:1). | `results/tab-order-*.md`, `screenshots/kb-01…kb-19*.png` |
| R2 name/role/state tree | `45-wcag-axe.spec.ts` captures Chromium's own accessibility tree through CDP for all 29 states. This tree honours `inert`; Playwright's ariaSnapshot does not and is kept for reference only. It asserts that no control lacks an accessible name. The history categories are now a list of list items, and axe no longer flags `aria-prohibited-attr`. | `npx playwright test e2e/45-wcag-axe.spec.ts` | **PASS** (29/29) | `results/aria/<state>.txt` |
| R3 announcements (AC2) | `45-announcements.spec.ts`. The recorder logs only what a screen reader is given: new words in an existing rendered live region, or a rendered `role=alert` being inserted. It also checks where focus lands. **Timer:** "5 minutes remaining." and "2 minutes remaining." are polite. "Time is up. The session has ended. Preparing your feedback." is said once and politely, then focus moves to the Time's up card. If a last turn is still on its way, "Time is up. The session has ended." is said at once, assertively (since #253; before, the words were said twice, once assertively. Re-run on 2027-01-01 on `dev` d5886e7, 17/17). The clock itself is not a live region. **Conduct:** the warning is `role=alert`; when the session ends, focus moves to the ended card and no `/end` is sent. **Errors:** sign-in refused, Google unreachable, access check failed, library load failed, offline on preparation, offline in session, turn failed, end failed (focus goes to Try again), grading failed (focus goes to the heading), microphone refused, voice unavailable. Each client reply is announced once. | `npx playwright test e2e/45-announcements.spec.ts` | **PASS** (17/17) | `results/announced-*.txt`, `screenshots/ann-*.png` |
| R4 text works without audio | Two cases. (1) No `mediaDevices` and no `AudioContext`: "Voice practice isn't available yet." takes focus, Continue in text leads to a full text session and then the report, with 0 voice-turn calls and `modality: "text"`. (2) The microphone is refused (NotAllowedError): the denied card offers text, and the text session works. | same spec, `R4 ·` tests | **PASS** (2/2) | `screenshots/r4-01…03*.png` |
| R5 WCAG 2.2 AA (AC3) | axe with wcag2a/2aa/21a/21aa/22aa covers 66 scans: 29 states at 1280x800 and 390x844, plus 4 screens at 320 px reflow (320x256) and 200% zoom (640x400). Target size (2.5.8) is measured directly. Text spacing (1.4.12) is checked on 4 screens. The session log is measured at 400% and 200% zoom. **New:** a 12-turn conversation at 1280x800 and 390x844. | `npx playwright test e2e/45-wcag-axe.spec.ts` | **PASS**: **0 AA violations** in 66 scans, 0 targets under 24 px, and 16/16 manual checks pass. At 320x256 there is no horizontal overflow, End session wraps to its own row, the log is 160 px tall and the session body scrolls (was D1). At 640x400 the log is 160 px. In the 12-turn conversation the log scrolls internally (desktop 2056/547 px, mobile 2608/588 px), the page doesn't grow, the log keeps its height, the composer stays in view and the newest reply is in view. | `axe-results.md`, `results/axe-*.json`, `results/{reflow-320,zoom-200}-*.txt`, `results/long-conversation-{desktop,mobile}.txt`, `screenshots/zoom/`, `screenshots/states/` |
| R7 fixes + regression tests | D1, B1, B2 and B3 were fixed by the implementer, who also added jest tests in `tests/web/session-screen.test.tsx` and `library-screen.test.tsx`. This harness re-proves them: `R5 · reflow-320 · session-active` (log height and no overflow), `R5 · long conversation`, the per-stop ring checks in `45-keyboard-flow`, and axe for `region` and `aria-prohibited-attr`. | above | **PASS (web)** | as above |

## Accepted best-practice items (not WCAG failures)

- **axe `region`, one node per tabbed screen:** React Navigation's bottom tab bar sits outside `main`, and it
  has no navigation landmark on web. It appears on library, preparation, history and account screens.
  Every screen body is now inside `role="main"`. This is a best-practice rule, not a WCAG success criterion.
- **B4:** dialog titles are level-1 headings while the page's own h1 stays mounted. axe accepts this.
- **axe "needs review" colour contrast:** 17 nodes where axe couldn't determine the background (the textarea,
  the account body text and one other body-text node). They were checked by eye in the screenshots: dark ink on white or ivory.

## Not tested here

- VoiceOver (owner's device check) and TalkBack (the Lead's R6).
- Real screen-reader speech. Announcements are proven from DOM and accessibility-tree live regions plus focus moves.
- Google's own GSI iframe button. The harness replaces it with a stub.
- Live voice with a granted microphone. (Covered on 2027-01-01, with a synthetic tone.)
- Forced colours or Windows high-contrast mode.
- Arrow-key movement inside the tab bar's `tablist`. Each tab is reachable and operable with Tab and Enter.
- The browser's print dialog (export is verified up to the hand-off).
- Crisis screens (#34).

## Demo

`demo/45-a11y-audit.gif` (29.2 s, 8.1 MB, 1280 px, 10 fps) and `demo/45-a11y-audit.webm`, recorded again on
2027-01-01 and published to `pr-media`.

- AC1: the keyboard-only walk.
- AC2: the 5-minute warning, the conduct alert, the ended card taking focus, and the live-region log.
- AC3: the last frame reads "82 axe scans: 0 AA violations · 34 reflow/zoom/spacing checks: 0 failures".
