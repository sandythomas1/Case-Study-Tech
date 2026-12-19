# #252 Turn the microphone off when a student switches to text from the voice check

Source: Issue #252, found by QA of PR #250.

**Outcome.** Once a student is in a text session, the microphone is off.

## Requirements
1. Every way from voice to text releases the microphone: from the voice check, from a running voice session, and after a lost attempt.
2. A microphone the browser grants after the switch is turned off as it arrives.

## Choice
One `moveToText` in `PracticeSession.tsx` does all three, so a new way into text can't forget the release. The other option, releasing
in an effect when the stage becomes text, would act one render later.

## Non-goals
The voice check itself still keeps the microphone open while it shows "ready", so "Begin session" starts listening at once.
