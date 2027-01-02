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
- **Left as it is:** after the time is up and a failed end, the conversation's question still offers "Keep
  practicing". That needs words from the owner, so it is on #280.

## Dispatches

- qa-tester (verify). Routing: "is there a moment when the open question is untrue, or focus is lost, as the session
  moves on behind it, by text or voice?"
- policy-reviewer. Routing: "the question is about what is scored and kept (REC-4): is every version of it true, and
  are the words exactly the ones the owner approved?"
- ux-language-advocate: no. The owner chose the words, and no layout changes.
- pr-reviewer before the merge (mandatory).
