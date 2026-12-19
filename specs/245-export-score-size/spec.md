# #245 The export's no-score sentence prints at body size

Source: Issue #245, found in QA's export screenshot on #216.

**Outcome.** A student who exports a report with no overall score reads the explanation as ordinary text, as on the screen.

## Cause
The number's style was `.score`. The section around it is `card score`, so it took the number's 30 pt size, bold weight and
zero margin. The style is now `p.score`, which only the number has.

## Requirements
1. In every state with no overall score, the sentence is body text.
2. The score number keeps its size.
3. A test fails if the large style reaches a sentence again.

The scored page also gets back the gap under its score card, which the same rule had removed.

## Non-goals
Wording, the on-screen report, a redesign of the export.
