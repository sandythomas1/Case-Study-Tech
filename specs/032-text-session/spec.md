# Spec: #32 Text conversation screen with timer and End session

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/32 · Review Depth: Standard review ·
Traces: US-03, US-04, RC-08, RC-10, RC-12, SDD §3.2, §6.2, Fig. 5 · POLICY SES-5, SES-6, SES-7, REC-2,
REC-4, DAT-1, ETH-4 · Figma reference rows 13, 14 and 17, D-5, D-12, D-17, D-18
(`docs/design/figma-reference/`)

## Outcome

When a student presses "Start in text" on Preparation (#29), `/library/session` starts a real text
session on the session service (#31). It shows the Fig. 5 text screen: the client's name, a countdown
timer, End session, the conversation and a message box. The student writes, the simulated client
replies, and the session ends when the student ends it or the time runs out. The conversation lives in
app memory only, and the screen never shows a score, hint or correction.

## Requirements

- R1. **Start.** The screen reads the in-memory start request from #29 (`readStartRequest()`).
  - For a `text` request it calls `POST /v1/sessions` with `scenario_id`, `crisis_opt_in` = the request's
    `optedIn`, `modality: "text"` and `save_transcript: false`.
  - It clears the start request once the session has started.
  - It shows a starting state while it waits.
  - Without a start request (a deep link or a reload) it shows the existing "no practice" state with
    Back to library.
  - A `voice` request keeps a "not available yet" placeholder until #43.
  - A refused start (404 `scenario_unavailable`, 403 `opt_in_required`) or a failed start (network,
    5xx) shows a plain message with a way back to Preparation, and Try again for a failure.
  - `save_transcript` is `false`: the per-session "don't save" notice (transcript-storage D4) has no
    owner Issue yet (figma-reference "States the prototype does not show"). Sending `true` without
    that notice would skip the consent it requires. Storage doesn't happen anyway until #68.
- R2. **Conversation.**
  - The student opens the conversation (#31 owner decision "Student opens"; Fig. 5's client-first
    bubble is a mock-up discrepancy).
  - Each send calls `POST /v1/sessions/turns` with the held state and the text. On a reply the screen
    appends the client's turn, keeps the new state and resyncs the timer.
  - Only one turn is in flight at a time. Send is disabled while a reply is pending, while the message
    is blank, or while it is over 2,000 characters (the handoff's `MAX_TURN_CHARACTERS`).
  - The message box keeps the draft until the server accepts the turn.
- R3. **Timer.**
  - The `SessionTimer` (#24) counts down from the server's `remaining_ms`, and every turn reply
    resyncs it.
  - Warnings at 5 and 2 minutes are announced politely. These are the provisional #24 thresholds,
    which #32 owns (D-17).
  - At zero the message box closes and accepts no more input. The app ends the session with
    `POST /v1/sessions/end` (the server records it as ended by the time limit) and shows the
    time-limit end state.
  - A turn refused with 409 `session_time_limit` does the same.
- R4. **End session.**
  - The header's "End session" calls `POST /v1/sessions/end` and shows an ended state until #38
    builds Grading (matrix row 18). Its outcome is always `unscored` until #68.
  - "End session" is hidden behind the waiting screen while ending (#228) and is gone once the attempt has ended or been lost
    (D-5).
  - After the end the app drops the conversation and the state from memory (DAT-1).
- R5. **Memory only** (RC-08, DAT-1).
  - The conversation, the draft and the signed state live only in the screen's memory. They are never
    written to device storage, the URL, logs or analytics.
  - They are gone when the student leaves the screen, signs out or reloads.
- R6. **Recovery.**
  - A turn that fails on the network, times out or gets a temporary 5xx keeps the conversation and the
    student's message. Try again resends it with the held state.
  - A 503 `persona_unavailable` drops the held state (#31 owner decision, 2026-11-25). The attempt is
    lost and unscored, and the screen says so plainly (REC-2, REC-4).
  - A 409 `state_invalid` also drops the held state and loses the attempt.
  - A lost attempt offers "Start a new text session". It starts a fresh session for the same scenario
    with this visit's opt-in and shows the row-14 note: "This is a new conversation. The incomplete
    attempt was not scored."
  - A 409 `turn_limit_reached` closes the message box and keeps End session.
  - A 400 `invalid_turn` keeps the message editable and says it can't be sent.
  - A sign-in or access failure is handled by the session layer, as on the other screens.
- R7. **No live score** (RC-10, SES-7). Nothing on the screen rates, hints or corrects. The client's
  replies are shown as they arrive.
- R8. **Accessibility** (ETH-4, D-18).
  - The thread is a named log region that announces new client turns only.
  - Timer warnings and the end are announced.
  - Focus moves to the message box once the session starts and to the end-state heading when it ends.
  - Every control works by keyboard on web.
  - VoiceOver and TalkBack announce through the same paths (accessibility live region and
    `announceForAccessibility`).
- R9. **No microphone** (SES-6, RC-12). The text path never asks for microphone permission or imports
  an audio module, so it works with the permission denied.

## Acceptance criteria (from #32)

- AC1. A student can start, conduct and end a text session.
- AC2. The session closes at the time limit and accepts no further input.
- AC3. Text mode works with microphone permission denied.
- AC4. No scoring UI appears during the session.

## Non-goals

These are out of scope:
- Grading and the report (#35, #38). The ended state is interim.
- Voice (#43) and voice recovery (#44).
- Conduct warnings and ending for conduct (#33).
- The crisis-disclosure behaviour (#34).
- The transcript-saving notice and its "don't save" option (no Issue yet).
- Any change to the session service.
