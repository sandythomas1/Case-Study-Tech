# 251 · Ask the right question when a student goes back during the wait

Issue: #251. Refs #228, #47. Constrained by POLICY REC-4 and ETH-4.

Owner decision, 2027-01-01, for the wording: "Leave before feedback (Recommended)".

- **Title:** Leave before your feedback is ready?
- **Body:** If you leave now, you won't see the feedback for this session.
- **Buttons:** Leave · Keep waiting

## Outcome

A student who goes back while their feedback is on its way is asked about what they would really lose. Before,
they were told their conversation "won't be scored" and offered "Keep practicing", and neither was true.

## Requirements

1. During the wait, the question has the approved words. During the conversation it keeps its own.
2. "Keep waiting" and Escape return to the waiting screen, with focus on its heading.
3. What the question says about the feedback and the score is true the whole time it is open: it changes if the
   wait starts or an end fails meanwhile, and closes when the session is over and there is nothing left to lose.
4. Focus stays in the question while it is open, and goes to the right place once it closes.

## Acceptance criteria

- **AC1.** Going back during the wait shows a question that is true at that moment, on web, iOS and Android.
- **AC2.** Staying returns to the waiting screen with focus on its heading.
- **AC3.** Tests cover both choices during the wait.

## Not in scope

- Reloading or closing the tab during the wait: the browser asks that question in its own words (#228).
- The conversation's question still offers "Keep practicing" when the student can't take another turn: after the
  time is up, with a turn still on its way or after a failed end, and at the message limit (#280).
- Once scores are saved, a lost answer to End session could make "won't be scored" untrue (#284).
