# Build log · 251-leave-during-wait

- Owner, 2027-01-01: wording "Leave before feedback (Recommended)". The Issue moved to Ready with it.
- Gates: Ready, no blockers, the one open question (the wording) is settled. Cost and approval: not applicable.

## Decisions

- **One dialog whose words follow the session**, not two dialogs. The session can end, run out of time or fail to
  end while the question is open. With two dialogs, one would have to close and the other open under the student's
  hands, and focus would move.
- **The question closes by itself once nothing is held.** Before, it stayed open over the finished card and still
  offered "Keep practicing".
- **It keeps its words while it closes.** On the web it fades out, and the words would otherwise change back to
  "Keep practicing" during the fade.
- **Each dialog is counted until it has closed.** Focus moves wait while a dialog is up. One shared flag did that for
  both dialogs, so closing the End question let focus leave the leave question, and a question the session overtook
  would have kept the flag on for good. Counting them as they are shown fixes both.
- **Left as it is:** after the time is up and a failed end, the conversation's question still offers "Keep
  practicing". That needs words from the owner, so it is on #280.

## Dispatches

- qa-tester (verify). Routing: "is there a moment when the open question is untrue, or focus is lost, as the session
  moves on behind it, by text or voice?"
- policy-reviewer. Routing: "the question is about what is scored and kept (REC-4): is every version of it true, and
  are the words exactly the ones the owner approved?"
- ux-language-advocate: no. The owner chose the words, and no layout changes.
- pr-reviewer before the merge (mandatory).

## Outcomes

- policy-reviewer on 990fcd7: nothing blocking. The words match the approved ones. Once scores are saved, a lost answer
  to End session could make "won't be scored" untrue: filed as #284, before score records are turned on (#47). The
  "Keep practicing" button now has its own criterion on #280.
- pr-reviewer on 990fcd7: PASS, nothing blocking. Fixed from its notes, each with a test that failed first: focus left
  the question when the End question behind it closed, and no focus moves ran after a question the session overtook.
  Added a test that an old question isn't asked again in the next session, and narrowed requirement 3.
- qa-tester on e21ea0d: PASS, 3 of 3. The words were right on every frame it checked. With the End question still open,
  Back stacks a second question with focus on the leaving button: older, filed as #286.
- pr-reviewer on e21ea0d: PASS, nothing blocking.
- Merged as PR #283 (dd8bb61) on 2027-01-01. Follow-ups: #280, #284, #286.
