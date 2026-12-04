# UX and language review: #32 text session (ux-language-advocate, 2026-12-01)

**Verdict: CHANGES_NEEDED.** Nothing is BLOCKING. There are 3 SHOULD-FIX findings and 5 NITs.
The build matches ui.md closely. Copy is plain and second person, and no implementation terms
reach the screen: no state, token, status code or "session service".

Evidence: all 26 screenshots in `screenshots/` (13 states at 1280 and 390), `copy.ts`,
`SessionScreen.tsx`, `Composer.tsx`, `Thread.tsx`, `Notice.tsx`, `Dialog.tsx`, `lifecycle.py` `end()`,
`spec.md`, `ui.md`, `verification.md` and `policy-review.md`.

The parallel fix round already covers the reason-aware ended line, the privacy cover, bfcache, the
timer catch-up and focus after End. They are not raised again below. Copy suggestions for them are
under "Copy for the fix round".

## Truthfulness of "not scored / not saved"

- **Ended card** (`copy.ts:108-109`): "wasn't scored", "no score was saved" and "cleared and wasn't
  saved" are all true today. The outcome is always `unscored`, `save_transcript` is `false`, the
  interim grader raises before it keeps anything, and the app drops the conversation. The *reason*
  it gives ("Feedback reports aren't available") is true only for `grading_unavailable`, and the
  fix round is changing that. "wasn't scored and no score was saved" says the same thing twice.
- **Leave dialog** (`copy.ts:29`): "cleared and won't be scored" is true. Leaving never calls end.
- **Lost card** (`copy.ts:97-98`) and the **row-14 note** (`copy.ts:43`): both are true.
- **Follow-up for #38/#68:** every "wasn't saved" line becomes false once transcripts are stored.
  Those Issues must own rewriting these lines.

## Findings

### SHOULD-FIX

1. **The read-only box looks editable while the client replies.** Evidence: `waiting-for-reply-1280.png`
   and `-390.png`, `Composer.tsx:64-67`. The box keeps its focus ring, white fill and the inviting
   placeholder "Write a response to Jordan…", but it is read-only. Anything typed is silently
   dropped. Fix:
   - While `sending`, give the box the read-only look (the `disabled` fill and the `muted` text).
   - Change the placeholder to "You can write again when {name} replies."
     (`placeholderWaiting: (name) => \`You can write again when ${name} replies.\``)
   - Focus stays where it is.
2. **The end dialog doesn't warn that an unsent message will be lost.** Evidence: `end-dialog-1280.png`
   and `-390.png`, where "Take your time." is in the box. Change the body at `copy.ts:23` from "You
   won't be able to continue this conversation." to "You won't be able to continue this
   conversation, and anything you haven't sent will be cleared."
3. **On phones the box clips text mid-line.** Evidence: `turn-failed-390.png` and `counter-1850-390.png`.
   The fixed-height field shows about 2.5 lines, so the restored message is cut through a line. After
   a failed turn, the student needs to see the whole message they are about to resend. Fix: let the
   multiline field grow with its content from 2 to about 5 lines, then scroll. At minimum, size it to
   whole lines (padding plus N × line height), so no line is cut.

### NIT

4. **Lost card body** (`copy.ts:98`, `lost-attempt-*.png`). The title already says "won't be
   scored", and the body uses "fresh" where the row-14 note uses "new". Change it from "The
   conversation was lost, and no score was saved. You can start again in text with a fresh
   conversation." to "Something went wrong and the conversation was lost. Nothing from it was scored
   or saved. You can start again with a new conversation." Don't name a cause: a persona failure
   could follow from the student's own message.
5. **Over the limit, the student can't tell how much to cut** (`copy.ts:51`, `over-limit-error-*.png`).
   Change the error to "Your message is {n} over the 2,000-character limit. Shorten it to send.",
   with `n = characters - 2000` and "1 character" or "{n} characters" as needed.
6. **The header shifts on phones** (`SessionHeader.tsx`; compare `active-with-turns-390.png` with
   `times-up-closing-390.png`). End session sits right after the timer, where ui.md puts it at the
   right edge. When End disappears, the timer jumps up to row 1. Fix: in narrow mode, keep row 2 with
   `justifyContent: 'space-between'`, timer on the left and End on the right, and keep the timer in
   row 2 when End is gone.
7. **The "new conversation" note uses a sparkle icon** (`Notice.tsx`, `new-session-after-loss-*.png`).
   A sparkle usually means "new AI feature", which jars on a note about a lost attempt. This belongs
   to the shared component, so log it as a follow-up and don't change it in #32. Prefer an info icon
   or no icon for `neutral`.
8. **The offline body** (`copy.ts:71`) never says Send is off. Change it to "Practice requires an
   internet connection. Your conversation is still here, and the time keeps running. You can send
   again when you're back online."

## Copy for the fix round

- **Ended, reason-aware** (replaces `copy.ts:108-109`):
  - `grading_unavailable`: "Feedback reports aren't available in this version yet, so this session
    wasn't scored. Your conversation has been cleared and wasn't saved."
  - `empty_session`: "No messages were sent, so there was nothing to score. Nothing from this session
    was saved."
  - `not_gradable`: "This session couldn't be scored, and no score was saved. Your conversation has
    been cleared and wasn't saved." Don't give a cause, because the cause is internal.
- **Privacy cover:** "Conversation hidden". Optional body: "It shows again when you come back."
  Never say "paused", because the time keeps running.
- **Timer catch-up:** announce the lowest threshold crossed as "Less than 5 minutes remaining." or
  "Less than 2 minutes remaining.". Never announce raw seconds ("4 minutes 58 seconds"), and never
  announce both thresholds at once.

## Departures from ui.md

- On phones, End session is next to the timer, not at the right edge (NIT 6).
- The read-only box has no read-only look. ui.md left this unspecified, and that gap is mine
  (SHOULD-FIX 1).
- Everything else matches what was checked: one header and one timer, "Simulated client",
  "Name · turn n" labels, the counter at 1,800 or more, the over-limit error with the text kept, the
  turn-failed banner with Try again, "Time's up. You can't send more messages.", the lost and ended
  cards and their actions, the row-14 note in a `neutral` Notice, both dialogs with focus on "Keep
  practicing", no tab bar in any session screenshot, and no score, hint or microphone anywhere.

## OWNER CHECK confirmations

1. **The leave dialog on back.** Still recommended. QA O4 found that browser back in Chromium does
   open it, so ui.md's "can't be stopped reliably" is too pessimistic. Keep the copy, and record that
   other browsers are unverified.
2. **"Back to library" after a refusal for an unavailable scenario.** Still recommended. The code
   matches (`SessionScreen.tsx:444-446`). It is NOT REVIEWED visually, because there is no screenshot.
3. **The interim ended paragraph until #38.** Still recommended, in the reason-aware form above.
   The owner still has to settle the clash with Preparation's "Feedback: After completion" (policy P2).
4. **The draft moves into the thread at once and comes back if it isn't sent.** Confirmed as built:
   `waiting-for-reply-*` shows the bubble, and `turn-failed-*` shows the text back in the box. Keep it,
   and fix SHOULD-FIX 1 so the read-only box is honest.
5. **The end confirmation dialog.** Confirmed. It is well built, with focus on the safe choice. Add the
   unsent-message line (SHOULD-FIX 2). Keep confirm as `primary`: `danger` is reserved for account
   deletion, and ending a session is a normal completion.

## NOT REVIEWED

- States with no screenshot, reviewed through copy and code only: Starting, start failed, start
  refused (both kinds), voice chosen, turn limit, message rejected (400), end failed, the offline
  banner and the privacy cover.
- Native iOS and Android rendering, keyboard avoidance, large system text and forced colours.
- Figma reference rows 13, 14 and 17, and D-5, D-12, D-17 and D-18, were not reopened.
- The demo GIF.
