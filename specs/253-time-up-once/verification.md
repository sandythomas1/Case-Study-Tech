# Verification · 253

| Criterion | Evidence | Result |
|---|---|---|
| AC1. Said once after a wait that failed, and once in the normal case | iOS: `tests/session-waiting.test.tsx`, "says the time is up once when it ran out during a wait that then failed" (failed before the fix) and "shows it when the time runs out". Web: the same case in `tests/web/session-screen.test.tsx` and in Chromium | Pass |
| AC2. On the web, once, then "Preparing your feedback." | `tests/web/session-screen.test.tsx` reads every change in every live region (failed before the fix). Chromium: `e2e/253-time-up-once.spec.ts`. On the old build the recorder heard the words twice | Pass |

The #45 announcement checks were run again on this code: 17 of 17 pass. One of them expected the old
assertive words and now expects the words once.

QA also ran about 15 orders of events by text and voice (dialogs open, a last turn that fails or is lost, ends
that fail again and again, a new session after a lost one) in Chromium and on the iOS and Android test presets.
The words were never said twice.

Not checked: a real screen reader (#277), or a real iOS or Android device.
