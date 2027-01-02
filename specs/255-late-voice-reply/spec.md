# 255 · Never show a spoken reply that lands after the time is up

Issue: #255. Refs #252, #43. The rule it restores: `specs/032-text-session/ui.md` ("A reply that arrives
after time is up is not shown").

## Outcome

When the practice time runs out while the client is still replying, a student using voice doesn't see that
reply, the same as in text. What they said is graded as before: whenever the service accepted the turn.

## Requirements

1. In the voice view, a reply that lands after the time is up is never shown, played or announced: not before
   the waiting screen, and not if the end then fails.
2. A reply without audio that lands in time still shows as text.
3. "Your last turn didn't go through. Say it again when you're ready." never shows once the time is up, or at the
   message limit. (Added while building: ignoring late results would have left an old banner up, and it asks for
   something the student can't do any more.)

"Late" means after the app has declared the time up, in voice as in text. The app's clock ticks once a second, so
it can declare this up to a second after the exact limit.

## Acceptance criteria

- **AC1.** A test covers that sequence and shows the reply never appears.
- **AC2.** A reply without audio that lands in time still shows as text.

## Not in scope

A spoken turn that is *interrupted* after the time is up never lets the session end (#278). Today's voice
adapters can't cause it. Other messages that invite the student to keep talking after the time is up (#280), and a
report that quotes a reply the student never saw (#281), are older and have their own Issues.
