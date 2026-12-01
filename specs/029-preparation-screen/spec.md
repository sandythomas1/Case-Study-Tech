# Spec: #29 Preparation screen with crisis opt-in and connectivity gate

Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/29 · Review Depth: Standard review ·
Traces: US-02, US-03, RC-07, RC-13, SDD §3.1, §4.2, §4.3, §6.1, Fig. 4 · POLICY SES-1, SES-2, SES-3, SES-6 ·
Figma reference rows 04–07 (`docs/design/figma-reference/screen-state-matrix.md`), D-8

## Outcome

An approved student who taps "View scenario" in the Library sees that scenario's preparation
screen at `/library/preparation?scenario=<id>`. It shows the objective, the session format, the time
limit, when feedback comes and the content notice. The crisis scenario can't start until the student
ticks its opt-in, and no session can start while the device is offline.

## Requirements

- R1. The route reads the `scenario` route parameter (#28 sends it) and loads the released scenarios
  with the existing `loadScenarios` (`GET /v1/scenarios`). A missing, unknown or unreleased id shows a
  "scenario isn't available" state with a way back to the Library. The screen never builds a scenario
  from the URL alone.
- R2. Loading, load failure (with "Try again") and the sign-in/access hand-off behave like the
  Library (#28): a `left` load shows nothing new.
- R3. Fig. 4 layout. Back to library. Eyebrow = scenario `title`. Heading "Prepare to meet
  <client_name>". The objective card shows `learning_objective`. A "Session setup" panel shows
  Conversation = `session_format`, Length = "<time_limit_minutes>-minute session", Feedback =
  `feedback_timing`, and the content notice (`content_notice`). The crisis notice uses the amber tone.
- R4. When `requires_opt_in` is set, an opt-in checkbox labelled with `opt_in_statement` follows the
  notice. It starts unticked on every visit and is never stored (matrix row 03: "The crisis opt-in resets
  each time").
- R5. A single start gate decides whether starting is allowed. It returns `offline` when the device is
  offline, `opt-in` when the scenario needs an opt-in that isn't ticked, and otherwise nothing. Every
  start control is disabled while the gate is closed (SES-2, SES-3).
- R6. Offline shows an inline banner in the setup panel: "You're offline." / "Practice requires an
  internet connection." with "Retry connection" (row 07). The banner never suggests that practice works
  offline. Going back online clears it without a retry.
- R7. Start controls (owner decision D-8 = A, 2026-11-30): two buttons, "Start voice practice" and
  "Start in text", and no Voice/Text radios. Both are disabled while the start gate is closed. "Start voice
  practice" goes to the voice check (matrix row 08, #43) and "Start in text" to the text session (row 17,
  #32); both live at `/library/session` today. The chosen scenario, the format and the opt-in reach the
  session through in-memory app state, never through the URL, so a deep link can't skip the opt-in. The
  server still checks the opt-in (SES-2, #31).
  Layout (owner decisions 2026-11-30, after review): the starts sit at the end of Session setup on every
  layout, after the content notice (SES-1/RC-13: the notice is seen before a start; this drops matrix row
  04's sticky phone start bar). Wide layouts stack them full-width with voice on top; phone layouts put them
  side by side at equal height. While only the opt-in blocks a start, the line "Tick the box above to start
  this scenario." sits above the buttons. Returning to Preparation clears any earlier start request.
- R8. Connectivity detection on native (owner decision C-1 = A, 2026-11-30): `expo-network`, installed with
  `npx expo install` so it is pinned to SDK 58. Its live network state drives the gate on iOS and Android,
  and "Retry connection" reads it again. Web keeps the browser's online state (`navigator.onLine` with
  online/offline events).

## Acceptance criteria (from #29)

- AC1. Every scenario shows its preparation information before a session can start.
- AC2. The crisis-risk scenario can't start without the opt-in (component test).
- AC3. The start buttons are disabled while offline, and the message doesn't suggest offline sessions.

## Non-goals

Starting a session on the server (#32), the voice check and microphone permission (#43), and any
change to the session service or `GET /v1/scenarios`.
