# Tasks: Voice mode presentation slice (#43)

> **Phase:** Tasks · **Status:** done · **Date:** 2026-12-03
> Derived from `plan.md` and `ui.md`. Test-first: each task writes its failing tests in `apps/student/tests` first.
> Words, states, focus and announcements come from `ui.md` exactly as written. NEW strings go only in
> `sessionCopy.voice` (`src/session/copy.ts`), and tests read copy, never literals. Run `npm ci` first,
> because the local node_modules predates #20. Check from `apps/student`: `npm test`, `npm run lint`, `npm run typecheck`.
> **Out of scope:** S6 / R6 low-confidence flag (deferred: needs server contract after OQ-01, plan "Low-confidence turns").

## Legend
- `[ ]` todo · `[~]` in progress · `[x]` done · **(dep: N)** · **[P]** = disjoint files
- Owner: `@implementer` · `@qa`. **plan:** = the sections each task needs (plus the Summary). `ui.md` is cited by table.

## Implementer batch (one dispatch, T1→T7 in order; T1, T2 and T3 may run in parallel)
- [x] 1. **Reducer voice turn** (R4). Add the `voice-sent` action, `voiceTurn`, `heard` on `turn-result`, and the widened
  "in flight" rule in `src/session/conversation.ts`. Tests first in `tests/conversation.test.ts`: a spoken turn
  appends `heard` and the reply, time-up waits for a spoken turn, and a late voice reply keeps `heard` and the
  state. Every existing case stays unchanged. [P] @implementer · plan: Voice turns and the reducer
- [x] 2. **Port, fake, demo, runtime** (R8, S7). Add `src/voice/{port.ts,fakeVoice.ts,demo.ts,runtime.ts}`, including
  `demo`, `unusable` mic, and the `takeTurn`/`speak` abort semantics. Tests first: `tests/voice-port.test.ts`
  covers scripts, abort before and after `onSent`, `speak` abort, mute and release.
  `tests/voice-source-guards.test.ts` covers the demo/fake importer guard, and no `console.`, storage or
  vendor host in `src/voice`. With the env unset, `voicePort === null`. The #20 bench guards pass
  untouched. [P] @implementer · plan: Client voice port, Security & Privacy
- [x] 3. **Timer hold** (R7, Lead a). Add an optional `holdAnnouncements` prop to `src/components/SessionTimer.tsx`.
  A polite warning is held and spoken once on release, the clock updates at once, and "Time is up" is
  never held. Add hold cases to `tests/components/session-timer.test.tsx`, with the existing cases
  unedited. [P] @implementer · plan: Status pill mute timer
- [x] 4. **Extract the conversation controller and shell** (no behavior change). Move the
  `useConversation.ts` logic out of `TextSession`. Add a `PracticeSession` shell with `stage`, the shared
  `SessionHeader`, the shared leave and end dialogs, and `continuedFromVoice`. Make `TextSession` a
  body view. Done: every existing `tests/session-*.test.tsx` and `tests/web/session-*.test.tsx` passes
  with **no test edits**. (dep: 1) @implementer · plan: Architecture
- [x] 5. **Start request + no live adapter** (S7, R8, Lead b). `StartRequest` and `StartButtons.tsx`
  carry `scenarioTitle`, `timeLimitMinutes` and `feedbackTiming` in memory. The route passes
  `voice={voicePort}`. `VoiceNotYet` gets "Continue in text" (primary, same request, `modality:'text'`)
  plus "Back to preparation". Add `sessionCopy.voice` with every NEW `ui.md` string. Tests:
  `tests/voice-availability.test.tsx`, and add the new fields to `tests/start-request.test.ts`.
  (dep: 2, 4) @implementer · plan: UI fold-in, Client voice port
- [x] 6. **Voice check** (R1, R2, S1, S2, SES-6). Add `src/session/VoiceCheck.tsx` and a pure `voiceCheckState` covering the
  `ui.md` "Voice check states" table: checking, prompting, ready, offline, denied, denied-again
  (web/native line) and unusable. It has single-element status rows, focus and titles per `ui.md`.
  Tests: `tests/voice-check.test.tsx` checks that Begin shows only when both rows are ready, that
  offline makes no mic call and disables Use text, and that `startSession` and `takeTurn` are never
  called from the check or after a denial. Add `tests/web/voice-check.test.tsx` (axe, focus order).
  (dep: 5) @implementer · plan: UI fold-in, Microphone permission
- [x] 7. **Voice session view** (R3, R4, R5, R7, S3, S4, S5). Add `src/session/VoiceSession.tsx` with
  the pill, `voiceAnnouncement`, `takeVoiceTurn` in the controller, the listen/speak loop, mute, the
  R5 banner and reply card, a paused listen while the end dialog is open, the abort on away,
  release, `holdAnnouncements={speaking}`, the side card, the demo notice, reduced-motion rings and
  the text-continues notice. Everything follows the `ui.md` "Voice session states" table. Tests:
  `tests/voice-session.test.tsx` checks:
  - the timer, End and Use text instead are present in every state
  - a switch keeps every turn, including one in flight, and drops an unsent utterance
  - S4 synthesis failure shows text, and text mode never calls the port
  - the S5 announcer fires per table row
  - mute has no pressed state

  `tests/web/voice-session.test.tsx` covers axe, the announcer region and the focus order. (dep: 3, 6)
  @implementer · plan: Voice turns and the reducer, Status pill mute timer, UI fold-in, Security & Privacy

## Verification (maps 1:1 to spec Acceptance Criteria)
- [ ] 8. **Jest + static checks.** Run the full `npm test`, lint and typecheck, and record the counts.
  Map S1→T6, S2→T6, S3→T7, S4→T7, S5→T7 (+T3) and S7→T2/T5 to the named tests. Mark S6 "deferred:
  needs server contract after OQ-01". (dep: 7) @qa · plan: Testing Strategy
- [ ] 9. **Browser evidence.** Use out-of-repo Playwright on the web exports with `EXPO_NO_DOTENV=1` and `/v1/*` mocked, as #32:
  - **Default export:** S7 (not available, then Continue in text).
  - **`EXPO_PUBLIC_VOICE_DEMO=granted`:** S1 check, S3 session at 1280 and 390 with the side card
    and demo notice, and a switch to text that keeps turns.
  - **`=denied` with CDP mic denied:** S2, with the audio-call log `[]`.

  Grep the default export for no demo lines, `getUserMedia` or `mediaDevices`. Record screenshots
  and a GIF captioned "scripted voice adapter, not an integrated session". (dep: 7) @qa · plan:
  Microphone permission, Testing Strategy
