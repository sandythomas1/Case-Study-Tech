# Verification · 255

| Criterion | Evidence | Result |
|---|---|---|
| AC1. A reply that lands after the time is up, then an end that fails: it never appears | `tests/voice-session.test.tsx`, "never shows, plays or says the reply, even when the end fails", for a reply with no audio (failed before the fix), audio that won't play and audio that plays. Chromium: `e2e/255-late-voice-reply.spec.ts` notes every time the words are put on the page, however briefly: none, also when it lands at the very moment the page says the time is up. On the old build the reply was on the page | Pass |
| AC2. A reply without audio that lands in time still shows as text | The existing "shows it as text and carries on listening", the new "keeps a reply that was shown as text in time", and Chromium | Pass |

"Say it again" after the time is up, and at the message limit: each has a test in `tests/voice-session.test.tsx`
that failed before its fix.

The check for the very moment failed 3 of 3 times on the first version of the fix (39ccaab) and passes 3 of 3 now.
The lead also ran QA's timing matrix on the final version, and it is clean: 10 of 10. The ten cases are five moments,
each at normal speed and with the processor slowed six times: in the same step as the page change, in the next message,
and 0, 4 and 16 ms later. QA then ran it again itself, with the same result.

Not checked: a real iOS or Android device, and the live voice service (every service is mocked).
