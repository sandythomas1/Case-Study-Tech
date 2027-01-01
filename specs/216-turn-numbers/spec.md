# #216 The session and the report number a message the same way

Source: Issue #216. Owner decision: number each speaker separately, as the session does today; only the report's labels change.

**Outcome.** A student who remembers "You · turn 2" from the session finds that message under the same label in the
report and in the exported PDF.

## Requirements
1. Every quote in the report and its export carries the label the message had on the session screen.
2. The grader's citations and the report contract don't change. The app maps the number when it draws the label.
3. Tests on both sides: the app compares the two screens' labels, and the server proves the order the mapping needs.

## How the mapping works
A citation counts every message of the conversation the server graded, 1 to n. The server adds messages in one place, always
the student's and then the client's reply (`lifecycle.py`), so cited message `n` is that speaker's `ceil(n / 2)`th.

Two cases have no label on the session screen to compare with. Both were there before this change:
- **A reply that lands after the app's clock runs out** is graded but never shown (`conversation.ts`, `lateTurn`). A quote of it
  carries the number it would have had.
- **A voice-only session** shows no turn labels. They appear once the student carries on in text.

The handoff contract itself doesn't require the order. Two messages in a row from one speaker would shift the labels, not
the quotes or the speakers. A server test pins the order.

## Non-goals
The grader's citation contract, the #36 checks, and the line "Based on N turns of your conversation", which counts both
speakers' messages.
