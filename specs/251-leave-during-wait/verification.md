# Verification · 251

| Criterion | Evidence | Result |
|---|---|---|
| AC1. Going back during the wait shows a question that is true at that moment, on web, iOS and Android | `tests/session-waiting.test.tsx`: the approved words during the wait; the question changes at the time limit and back when the end fails; it closes when the session ends unscored. Chromium: `e2e/251-leave-during-wait.spec.ts`, the same, plus closing when the report arrives | Pass |
| AC2. Staying returns to the waiting screen with focus on its heading | The same iOS test (focus on the heading), and Chromium with Enter and with Escape | Pass |
| Focus while it is open, and after (requirement 4) | `tests/session-waiting.test.tsx`, "keeps focus in the question when the time runs out with the End question open behind it"; `tests/web/session-focus.test.tsx`, "when the student goes back in the very moment the session ends". Both failed before the fix | Pass |
| AC3. Tests cover both choices during the wait | "asks before leaving in words that fit the wait; staying keeps it, and leaving drops the late report", and two Chromium tests | Pass |

The app tests and all five browser checks fail without the change. "Does not ask an old question again in the next
session" fails only if the step that clears an old question is removed. The two "closes" checks also fail if the
question doesn't keep its words while it fades.

iOS and Android share this code. The app tests run on the iOS preset. Not checked: a real iOS or Android device, or a
real screen reader.
