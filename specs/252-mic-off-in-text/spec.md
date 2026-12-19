# #252 Turn the microphone off when a student switches to text

Source: Issue #252, found by QA of PR #250.

**Outcome.** The microphone is off in a text session, and behind every card that replaces the conversation.

## Requirements
1. Every way from voice to text releases the microphone: from the voice check, from a running voice session, and after a lost attempt.
2. A microphone the browser grants after the switch is turned off as it arrives.
3. It is also off behind the cards shown when a voice session can't start, is refused or is lost, and at the message and time limits.
4. A test fails if a cancelled microphone request can clear a newer one in `liveVoice.ts`.
5. A microphone that opens but can't be used, because the audio setup after it fails, is turned off.
6. A new voice session starts unmuted, as its screen says, even when the last one ended muted.

Requirements 3, 5 and 6 were added after the policy review and QA found them in the same microphone handling.

## Choice
One rule in `PracticeSession.tsx`: once a session begins, the microphone may be on only while it starts and while the student can still take a turn or is waiting on one before the time runs out. The first commit released it in each
handler instead. That missed the cards, and it lost a race QA forced: a listen that starts just after the handler reopened the
microphone. The rule runs after the voice screen has gone, so it ends that listen too.

## Non-goals
When the voice check had to ask for the microphone, it still keeps it open while it shows "ready", so "Begin session" starts listening at
once. When the browser had already allowed it, nothing is open until the session listens.
