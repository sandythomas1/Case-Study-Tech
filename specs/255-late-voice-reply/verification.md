# Verification · 255

| Criterion | Evidence | Result |
|---|---|---|
| AC1. A reply that lands after the time is up, then an end that fails: it never appears | `tests/voice-session.test.tsx`, "never shows, plays or says the reply, even when the end fails", for a reply with no audio (failed before the fix), audio that won't play and audio that plays. Chromium: `e2e/255-late-voice-reply.spec.ts` notes every time the words are put on the page, however briefly: none. On the old build the reply was on the page | Pass |
| AC2. A reply without audio that lands in time still shows as text | The existing "shows it as text and carries on listening", the new "keeps a reply that was shown as text in time", and Chromium | Pass |

"Say it again" after the time is up: "never asks the student to say it again once they can't" failed before
the fix. Switching off either part of the fix fails exactly its own test.

Not checked: a real iOS or Android device, and the live voice service (every service is mocked).
