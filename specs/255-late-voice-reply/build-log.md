# Build log · 255-late-voice-reply

- Owner, 2027-01-01 (/build loop, picking the next work): "3 small app bugs (Recommended)" = #241, #253, #255.
- Gates: Ready, no blockers, no open decision. Cost and approval: not applicable.

## Decisions

- **Ignore it where it lands, in the voice view.** The conversation already drops a late reply and keeps what the
  student said. Only the voice view kept its own copy of the reply for the "can't hear" card. The option that
  lost was to check the time when drawing the card, but a reply shown in time and a late one look the same there.
- **Hide "Say it again" once the time is up.** Ignoring late results alone would have left an old one on screen.

## Dispatches

- qa-tester (verify). Routing: "is there another way for a late reply to be seen or heard, or has ignoring late
  results stopped something the view still needs, such as releasing the microphone?"
- policy-reviewer. Routing: "does the voice view now follow the same rule as text for what a student may see after
  the time is up, and is what they said still graded?"
- pr-reviewer before the merge (mandatory).
