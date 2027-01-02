# Build log · 255-late-voice-reply

- Owner, 2027-01-01 (/build loop, picking the next work): "3 small app bugs (Recommended)" = #241, #253, #255.
- Gates: Ready, no blockers, no open decision. Cost and approval: not applicable.

## Decisions

- **The conversation decides what is late, not the voice view.** It already drops a late reply and keeps what the
  student said. Only the voice view kept its own copy of the reply, for the "can't hear" card. Now the view is not
  told about a turn that lands after the time is up. Two options lost. Checking the time when drawing the card: a
  reply shown in time and a late one look the same there. A flag in the voice view (the first version, 39ccaab):
  it was set just after the screen updated, so a reply that landed within those milliseconds still got through.
- **Hide "Say it again" whenever the student can't speak again.** Ignoring late results alone would have left an old
  one on screen after the time is up. At the message limit it contradicted the banner next to it (found by QA).
- **Accepted:** a reply that lands in the last moment before the app declares the time up still shows, as in text.
  Making voice stricter than the conversation would hide a reply that counts as given.

## Dispatches

- qa-tester (verify). Routing: "is there another way for a late reply to be seen or heard, or has ignoring late
  results stopped something the view still needs, such as releasing the microphone?"
- policy-reviewer. Routing: "does the voice view now follow the same rule as text for what a student may see after
  the time is up, and is what they said still graded?"
- pr-reviewer before the merge (mandatory).

## Outcomes

- policy-reviewer on 39ccaab: nothing blocking. It suspected, from the code, the gap of a few milliseconds that the
  first version left. Scope note added to the Issue (AGT-4), one sentence in spec.md narrowed, ui.md completed. Two
  older gaps filed: #280 and #281.
- qa-tester on 39ccaab: PASS, 2 of 2, and it reproduced that gap in Chromium. Late conduct ends, lost sessions, a new
  voice session, the microphone and the graded state all still work. Fixed after it: the gap, and "Say it again" at
  the message limit.
- qa-tester on 7711f14: PASS, 2 of 2. It could no longer make a late reply show. Two small screen-reader repeats
  after a failed end went to #280.
- pr-reviewer on 7711f14: PASS, nothing blocking. Its notes on the records are corrected in the #60 follow-up PR.
- Merged as PR #282 (d5886e7) on 2027-01-01. Follow-ups: #278, #280, #281.
