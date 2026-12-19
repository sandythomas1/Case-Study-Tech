# #228 The waiting screen while a session is graded

Source: Issue #228 (from #60, finding F-1). Figma state 18. Owner decision, 2026-12-19: the W7 wording is approved as written.

**Outcome.** After End session, the student sees that the feedback is being prepared, how long it takes and what to do, instead of
a frozen conversation. A reload can't silently lose the report.

## Requirements
1. While the session is ending, only the waiting screen shows (W5, W6, W7, W10). No header, timer or actions. Focus goes to its
   heading and a screen reader hears that the feedback is being prepared (D-15).
2. On web, reloading or closing the tab during the wait asks first.
3. A failed end brings the conversation back as it was: the messages, the place in them, the draft, the warning, the timer and, by
   voice, the mute setting. A conduct ending still wins.

## Choices
- **The conversation stays mounted, out of sight** (`display: none`). Unmounting it would be simpler, but a failed end would then lose
  the place in the conversation and the voice settings.
- **The timer is removed, not hidden.** On iOS and Android it would otherwise say "Time is up" during the wait.
- **The web has its own live region, there from the start.** A region that appears with its text already in it isn't read out. At the
  time limit it also says the timer's "Time is up", which goes with the timer.
- **The microphone is off for the whole wait,** however it began. The voice controls are hidden, so nothing would show it was on.
- **A crisis attempt keeps the 988 resources,** as the report's own waiting state does.
- W7 changes for the report's waiting state too. They are the same screen.

## Non-goals
Faster grading, or different grading timeouts.
