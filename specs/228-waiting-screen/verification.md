# Verification: #228 waiting screen

Independent QA, 2026-12-19, on `54352e1` plus the QA tests. Jest: `npx jest --runInBand tests/session-waiting.test.tsx
tests/web/session-screen.test.tsx` (22 passed). Browser: `e2e/e2e/228-waiting.spec.ts` in Chromium (5 passed). CI runs the full suite.

| AC | Proof | Result | Evidence |
|---|---|---|---|
| 1. Waiting screen, no timer, announced | `session-waiting` "shows only the waiting screen", "never says the time is up"; web "asks before a reload"; browser AC1 at 1280 and 390 px, and "nothing behind the waiting screen can be reached" | PASS | `screenshots/waiting-1280.png`, `waiting-390.png`. Focus on the heading; the conversation is out of the Tab order and Chromium's accessibility tree |
| 2. Reload or close asks on web | Web "asks before a reload", "lets the page go again after a failed end"; browser AC2 | PASS | Two `beforeunload` dialogs, one for reload and one for close |
| 3. Failed end restores; conduct wins | `session-waiting` failed-end tests by text and voice (muted, turn limit, interrupted, time limit), and "gives way to a conduct ending"; browser AC3 | PASS | `screenshots/end-failed.png`: draft, timer and place kept |
| 4. Tests for ending, end-failed, conduct race | The tests above, and the reducer test in `conversation.test.ts` | PASS | 11 of 11 mutations caught |

Mutations: keep the timer, drop the unload guard, remount the body, show the body, old scroll, no focus move, silent web region,
conduct loses while ending, no leave question, end repeats on its own, no 988 resources.

## Findings (QA's words; all five fixed afterwards by the Lead, see below)
1. **Medium, already there before this change.** The microphone stays on during the wait after Try again and at the time limit
   (Chromium: track `live`). Only the end dialog releases it (`PracticeSession.tsx:281`).
2. **Medium, already there before this change.** If the microphone is still opening when the end is tried again, it listens during the
   wait and sends what is said (`liveVoice.ts:127-133` doesn't check the signal after opening). Reproduced in Chromium with a
   synthetic tone: one voice turn was sent, and its conduct ending replaced the wait.
3. **Low, new.** On web, "Time is up" is put in a live region again when a turn was in flight at the limit, and on each Try again
   (`PracticeSession.tsx:219,306`).
4. **Low, new.** A width-only resize no longer brings the thread to its newest turn (`Thread.tsx:51`): 180 px short, 0 before.
5. **Low, new.** On iOS and Android, nothing takes focus after a failed end (`PracticeSession.tsx:177` is web only), and the heading
   that had it is gone.

## After the fixes (Lead)
- 1 and 2: the microphone is released whenever the wait begins, and one that opens after that is turned off at once. A turn stopped
  while it was opening hears nothing. In Chromium, QA's reproductions now show every track `ended` and no voice turn sent.
- 3: the waiting region says "Time is up" only when the timer hadn't, and never twice. 4: the thread compares width as well as height.
- 5: focus goes to Try again on every platform, and iOS and Android are told what happened.
- The new microphone, focus and scroll unit tests failed before the fixes. The two web announcement tests and the browser microphone
  test were written after them; QA's own reproductions are their "before". Session, voice, conversation, report, palette and audit
  suites: 1207 passed, 2 skipped. Browser: 6 of 6.
- Not fixed, already there before: on web, a reply that is playing when End is confirmed is not played or shown after a failed end.

## Gaps
- No iOS or Android device and no real screen reader. Native results are from Jest; web announcements are live-region text.
- Voice in the browser used synthetic microphones and mocked services.
