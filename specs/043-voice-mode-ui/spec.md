# Spec: Voice mode presentation slice (#43)

> **Phase:** Specify · **Status:** clarified · **Owner:** Sandy (owner), Lead agent · **Date:** 2026-12-03
> Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/43 · Review Depth: Standard review

## Problem
Students who choose "Start voice practice" on the preparation screen now land on a "voice isn't
available yet" message (#29, #32). The voice check, the microphone-denied path and the voice session
screen (Figma rows 08–11) don't exist yet. Real speech can't be wired until the #20 ADR settles
OQ-01 (speech vendor and turn transport). The Issue allows the presentation to be built and checked on
controlled adapters first.

## Owner decision (2026-12-03, verbatim)
> "#43 UI slice + #39 text audit (Recommended)"

The chosen option read: "Unparks #43 for the voice check, mic-denied, text-fallback and timer screens
only, on the existing fake speech adapter, so no provider choice is needed."

## Goals
- The voice check, the microphone-denied state and the voice session screen exist, with their
  behavior proven against a controlled voice adapter.
- Issue AC2 ("Denying microphone permission offers text and does not start voice mode") is proven in
  full, because it doesn't depend on a provider.
- When OQ-01 is settled, live speech only needs a real adapter behind the same seam and no screen
  rework.

## Non-Goals
- No speech provider, no turn transport, no audio upload and no server contract change. These wait
  for OQ-01 / the #20 ADR.
- Issue AC1 (end-to-end on web, iOS and Android) and the spoken half of AC3 are not claimed. A
  fixture voice demo is never presented as an integrated session (Issue, Figma boundaries).
- No recovery states: voice interrupted and conversation lost are #44, and ended for conduct is #33.
- No new dependency unless the owner approves it (an L2 decision).

## User Stories
- As a **student**, I want a quick check that my connection and microphone work before a voice
  session, so that the session doesn't fail in the first minute.
- As a **student who denies the microphone**, I want an obvious way to continue in text, so that I can
  still practise.
- As a **student in a voice session**, I want the timer, End session and a way to switch to text in
  view the whole time, so that I'm never stuck in voice.

## Functional Requirements
1. **R1 Voice check (row 08).** "Start voice practice" leads to a voice check showing connection
   readiness and microphone readiness. "Begin session" is available only when both are ready. "Use
   text instead" opens the text session for the same start request.
2. **R2 Microphone denied (row 09, SES-6).** If microphone permission is denied, the check shows the
   denied state with "Continue in text" and "Retry microphone permission". Voice mode never starts
   after a denial, and no audio is captured.
3. **R3 Voice session screen (rows 10–11).** Shows the client (avatar, name), a status pill, the
   timer ("mm:ss remaining", warnings at 5 and 2 minutes, as #32 does), a Mute toggle, "Use text
   instead" and End session (header and button). End session follows the #32 end flow.
4. **R4 Text fallback stays visible.** Throughout the voice session the student can switch to text
   without losing a turn: the text session continues the same conversation and the same timer.
5. **R5 Speech synthesis unavailable.** If the adapter can't speak a reply, the reply is shown as text
   and the session continues. Text mode never depends on speech synthesis.
6. **R6 Low-confidence turns.** A student turn the adapter marks as low confidence is flagged as
   uncertain where the conduct safeguard (#33) can read it. It isn't shown to the student as an error.
7. **R7 Status announcements (D-16, D-24).** The status pill announces only real turn changes, never
   on a timer and never over the client's voice. Mute uses a pressed state or a changing label, not
   both.
8. **R8 Controlled adapter seam.** Screens talk to speech only through a client voice port. The slice
   ships a fake for tests and demos. A build with no live adapter never pretends voice works: it says
   so plainly and offers text.

## Non-Functional Requirements
- **Privacy:** audio and transcripts stay in app memory only. Nothing is persisted or logged (POLICY,
  RC-03; content-free logging #63).
- **Accessibility:** WCAG 2.2 AA on web; VoiceOver and TalkBack semantics on native (ETH-4).
- **Copy:** the Figma reference words (SDD v1.0) unless the UX pass finds a gap. New wording is L2.

## Acceptance Criteria (this slice)
- [ ] S1: The voice check shows connection and microphone readiness, and "Begin session" appears only
      when both are ready (test + screenshot).
- [ ] S2 = Issue AC2: Denying the microphone shows the denied state with "Continue in text", and the
      voice session never starts (test + Playwright with permission denied).
- [ ] S3: The voice session shows the timer, End session and "Use text instead" at all times, and
      switching to text keeps every turn (test + screenshot).
- [ ] S4: When synthesis fails, the reply appears as text and the session continues. Text mode is
      unaffected (test).
- [ ] S5: The status pill announces only turn changes, and Mute has one accessible pattern (test).
- [ ] S6: A low-confidence student turn carries an uncertain flag at the seam the safeguard reads
      (test).
- [ ] S7: Without a live adapter, the app says voice isn't available yet and offers text. The fake is
      reachable only in tests or an explicit demo build (test).

## References
- `docs/design/figma-reference/` rows 08–11, D-5, D-16, D-24, D-39
- `docs/ARCHITECTURE.md` §10 OQ-01 · `docs/POLICY.md` SES-6, RC-03
- #32 text session: `specs/032-text-session/` · #29: `src/session/startRequest.ts` hand-off
