# Cross-platform parity checklist: student app

Issue #69 · RC-14 · IR-4 · AG-7, AG-9

One codebase (`apps/student`, Expo) ships to web, Android and iOS. This checklist confirms that the core flow
behaves the same on each platform. Use synthetic test accounts and made-up conversation lines only. Never use a
real student or real session content.

**How to run:** go through each row on each platform and record **Pass**, **Fail** (file a bug and link it) or
**Different (approved)** (say why). Add the date and the build you used, then link the evidence: a screenshot
under `specs/69-release-parity/`, a test or a PR.

Builds:
- **Web:** the deploy-style export (`npm run export:web`) or the `Release builds` workflow's web artifact.
- **Android:** an emulator or device install of the release build. The CI bundle is unsigned. For local runs,
  sign an APK with a local debug key that never leaves the machine (see `release-checklist.md`).
- **iOS:** an internal build on a Mac (`docs/ios-mac-handoff.md`).

## Core flow

| # | Step | What to check | Web | Android | iOS |
|---|---|---|---|---|---|
| 1 | Sign in | Google sign-in completes; a refusal or unreachable Google shows its message; the access states (request, pending, denied) show their screens | | | |
| 2 | Scenario library | Both MVP scenarios are listed with their client names; the crisis scenario can't be started (CD-6) | | | |
| 3 | Preparation | Brief, goals and start choices show; offline turns off Start and says why | | | |
| 4 | Text session | Turns send and replies arrive; the 5- and 2-minute warnings and time-up appear; End session asks for confirmation | | | |
| 5 | Voice session | The voice check works; if the microphone is refused or voice is unavailable, the student can continue in text; spoken turns get spoken replies (web is dev-only, #219) | | | |
| 6 | Conduct safeguard | The first warning appears; a second ends the session with no report and no score | | | |
| 7 | Report | Written feedback for the six categories; grading failure says so and shows no partial score | | | |
| 8 | PDF export | See [PDF export](#pdf-export) | | | |
| 9 | Leave the report | The confirmation offers export first; leaving goes to score history or a new practice | | | |
| 10 | Score history | The empty state; populated history (labeled sample scores in the demo, #224) | | | |
| 11 | Account | Sign out; Delete account asks for confirmation and then confirms the request | | | |
| 12 | Text without audio | With no speech output and no microphone, the whole flow works in text (RC-12) | | | |

## PDF export

| # | Check | Web | Android | iOS |
|---|---|---|---|---|
| P1 | The export opens the platform's flow: browser print dialog / share sheet | | | |
| P2 | Fonts: headings and body render in the app fonts or a clean fallback, with no missing glyphs | | | |
| P3 | Page breaks: no category, quote or heading split across pages or clipped at the edge | | | |
| P4 | Content: the six categories, the score (when shown) and the "for practice only" boundary are present; nothing beyond what the report shows (the report carries no dates, REP-5) | | | |
| P5 | No file is left on the device unless the student saves it (DAT rules) | | | |

## Results

Results and gaps for each release candidate are recorded in [`release-checklist.md`](release-checklist.md).
