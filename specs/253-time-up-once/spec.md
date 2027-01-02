# 253 · Say "Time is up" exactly once

Issue: #253. Refs #228, #45. Constrained by POLICY ETH-4 (WCAG 2.2 AA on the web).

## Outcome

A student who uses a screen reader is told once that the practice time is over, on every platform and
however it happens. Before, iOS and Android could miss it, and the web said it twice.

## Requirements

1. iOS and Android say "Time is up. The session has ended." once when the time ran out during a wait that
   failed, and still once in the normal case.
2. The web says it once when the time runs out, followed by "Preparing your feedback."
3. Nothing is said while an end the student asked for can still succeed.

## Acceptance criteria

- **AC1.** A test shows the words said once in that case, and still once in the normal case.
- **AC2.** On the web, a test that watches every live region shows those words once when the time runs out,
  followed by "Preparing your feedback."

## Not in scope

The 5- and 2-minute warnings that pass during a wait that fails are still skipped. The Issue describes this
but sets no requirement for it.
