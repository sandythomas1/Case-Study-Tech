# Build log · 253-time-up-once

- Owner, 2027-01-01 (/build loop, picking the next work): "3 small app bugs (Recommended)" = #241, #253, #255.
- Gates: Ready, no blockers, no open decision. Cost and approval: not applicable.

## Decisions

- **The practice screen says it, not the clock.** The clock is taken away while the student waits and comes
  back at 00:00 if the end fails, so it can't know whether the words were said. The practice screen is there
  for the whole session. The option that lost was to keep the clock hidden during the wait: it would also have
  said "Time is up" while an end the student asked for could still succeed.
- **The web keeps two live regions.** At the limit the waiting screen usually opens at once and moves focus,
  which can cut speech off, so the words are said after that, together with the wait. If a last message is
  still on its way nothing moves, so they are said at once. With a dialog open at the limit, focus moves only
  once the dialog closes, so there the words come first (#277).
- The clock now has one live region, for its warnings.
- **Accepted:** when an end the student asked for fails after the time ran out, the app ends the session once
  more by itself. A screen reader hears "We couldn't end the session" and then "Time is up". Both are true. On the
  web this is older. On iOS and Android it is new: there the clock said the words, and it is off the screen during
  the wait, so this case was silent. An end the app started at the limit is not repeated until the student presses
  Try again.
- The first version of the web test watched only how the page ended up, and passed on the old code. It now
  reads each change, and was run on the old code to prove that it fails there.

## Dispatches

- qa-tester (verify). Routing: "is there any order of time running out, a turn landing, an end failing and a
  session starting again in which the words are said twice, or never?"
- policy-reviewer: first judged not needed, since the words are the approved ones and only when they are said
  changes. Run after all, before the merge: the diff touches what the student is told, and the project names
  that reviewer for it.
- pr-reviewer before the merge (mandatory).

## Outcomes

- qa-tester on 2dcde6a: PASS, 2 of 2 criteria. No order of events said the words twice, or left them out once
  the time was up, by text or voice, in Chromium and on the iOS and Android test presets. Three Low findings,
  all older than this change: on the web something can follow the words so closely that a screen reader may cut
  them off (filed as #277, needs a real screen reader); a voice turn interrupted after the time is up never
  lets the session end, which today's adapters can't cause (filed as #278); two statements here were too
  broad (corrected above).
- pr-reviewer on 264d74d: PASS, nothing blocking. Fixed from its notes: the README still said the clock says
  the words, ui.md left out the open-dialog case, one test helper's comment claimed too much, and no test held
  the last-turn region to "assertive".
