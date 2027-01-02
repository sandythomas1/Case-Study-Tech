# WCAG 2.2 AA review: student web app

Issue #45 · RC-11, RC-12 · DD-08 · reviewed 2026-12-14, and again in full on 2027-01-01 against `dev` 6de5350 plus the
#45 fixes, and then with the #60 header and Account screen.

This is the accessibility record for the web build of `apps/student`. It covers the core flow for the two
shipped scenarios, `routine_intake` and `resistant_client`. The crisis scenario ships switched off (CD-6), and
its screens are re-audited under #34.

## Result

**No open WCAG 2.2 AA failure found on web.** The audit found three: 1.4.10 Reflow (AA) on the text session and on the
voice session, and 2.1.1 Keyboard (A) on the grading wait screen, which was added later (#228). All three were fixed in
the same change and are covered by regression tests.

| Check | Result |
|---|---|
| Automated scan, axe-core 4.11 (wcag2a, 2aa, 21a, 21aa, 22aa): 33 screens and states at 1280×800 and 390×844, plus 320 px reflow and 200% zoom on 8 of them | 82 scans, 0 AA violations |
| Keyboard only (2.1.1, 2.1.2, 2.4.3, 2.4.7, 2.4.11, 1.4.11): the whole flow, 3 dialogs | Pass. No trap. Every stop shows a 3 px ring, teal or white on dark, with at least 3:1 contrast |
| Name, role, value (4.1.2), info and relationships (1.3.1) | Pass. Every control is named in Chromium's accessibility tree |
| Status messages (4.1.3): timer warnings, conduct warning, error states | Pass. Each one is announced by a live region, an alert or a focus move |
| Reflow (1.4.10) at 320×256, resize (1.4.4) at 200%, text spacing (1.4.12) | Pass after the fix (see below) |
| Target size minimum (2.5.8) | Pass. No target under 24 px |
| Use without audio (RC-12): no microphone, or no speech output | Pass. Text mode works end to end |

## Defects found and how each was resolved

| Id | Criterion | Finding | Resolution |
|---|---|---|---|
| D1 | 1.4.10 Reflow (AA) | At 320×256 (400% zoom) the conversation log shrank to 0 px and End session was clipped | **Fixed.** On web the session body scrolls when the screen is short, the log keeps at least 160 px and the header controls wrap. Tests: `tests/web/session-screen.test.tsx` and the `R5 · reflow-320` Playwright check |
| D2 | 2.1.1 Keyboard (A) | At 320×256 the grading wait screen doesn't fit, and nothing in it took keyboard focus, so it couldn't be scrolled by keyboard | **Fixed.** On web the area takes focus and shows the app's ring. Tests: `tests/web/session-screen.test.tsx` and the `R5 · reflow-320 · session-waiting` Playwright check |
| D3 | 1.4.10 Reflow (AA) | At 320×256 the live voice session's stage shrank to 0 px, which hid the status, the warnings, Try again and a reply shown as text. Found in PR review, because the audit had not scanned live voice | **Fixed.** On web the stage keeps at least 160 px and the screen scrolls. Tests: `tests/web/voice-session.test.tsx` and the `R5 · reflow-320 · voice-*` Playwright checks |
| B1 | best practice (2.4.7 already passed) | History rows and the conversation log showed only the browser's 1 px focus ring | **Fixed.** They now use the app's inset ring |
| B2 | best practice | No `main` landmark | **Fixed.** Every screen has one `main`, including the admin request queue (#76) |
| B3 | best practice | History categories put a label on an element with no role | **Fixed.** They are now a list of list items |
| B4 | informational | Dialog titles are level-1 headings | Accepted. axe accepts this, and screen readers announce the dialog name |
| B5 | best practice (axe `region`) | The bottom tab bar sits outside any landmark | **Fixed on wide screens** (700 px and up) by #60: the header is a banner landmark, with the sections as links in a navigation landmark named "Main". Accepted on narrow screens, which keep the bottom tab bar |

## Platform checks outside this web review

- **TalkBack (Android):** not run yet. It needs an Android build that can sign in, which waits for the Android OAuth
  client. #45 stays open until it is recorded.
- **VoiceOver (iOS):** an owner device check on a Mac and iPhone. This Windows build machine can't run it. #45
  stays open until it is recorded.

## Not covered

The admin request queue beyond its own component tests (#76), real screen-reader speech on web (announcements are proven from live regions and focus moves), Google's own
sign-in button iframe, live voice with a real microphone and speaker (it was checked with a synthetic tone), forced colours / high contrast, and the browser's
print dialog.

## Evidence and how to re-run

The evidence is in `specs/45-a11y-audit/`: `verification.md`, `axe-results.md`, `results/` and `screenshots/`. The
Playwright harness is in `specs/45-a11y-audit/e2e/`; its README gives the commands. It runs against a deploy-style
web export, with mocked services and synthetic data only. Re-run it after any change to layout, focus handling or
announcements.
