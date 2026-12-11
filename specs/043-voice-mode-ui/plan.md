# Plan: Voice mode presentation slice (#43)

> **Phase:** Plan · **Status:** validated · **Date:** 2026-12-03 · From `spec.md` and `ui.md`, which owns
> every word, state, focus move and announcement. There's no threat model for this slice.
> **Lead decisions (L1, 2026-12-03):** (a) the timer holds its spoken warnings during playback;
> (b) the side card fields travel in the in-memory StartRequest; (c) mic permission stays fake-only
> and modality stays `'text'`. **Assumed pending owner answer:** S6 is deferred (out of scope).

## Summary
The voice check, the microphone-denied state and the voice session become **stages of the existing
`/library/session` screen**, not new routes. One conversation controller, extracted from the #32
`TextSession`, owns the started session, its turns, its signed state and its timer. A voice view
and the text view are two renderings of it, so "Use text instead" is a state change, never a
hand-off, and keeps every turn (R4). Screens reach speech only through a client **`VoicePort`**
(R8). This slice ships one implementation, a scripted fake, used by tests and by an explicit demo
build (`EXPO_PUBLIC_VOICE_DEMO`). A default build has no port, so "Start voice practice" says voice
isn't available yet and offers text (S7). There's no real microphone access, no provider and no
transport. The port is turn-level, so a live adapter can sit behind it after OQ-01 with no screen
rework. S6 (low-confidence flag) can't be met honestly without a server contract change (see
**Low-confidence turns**), so it is deferred.

## Architecture
```
Preparation ──setStartRequest (memory)──▶ /library/session  (route reads request once, as today)
                                           │  voicePort ← src/voice/runtime.ts (null | demo fake)
                                           ▼
                                SessionScreen(request, voice)
             no request → NoSession · voice && !port → VoiceNotYet(+ "Continue in text")
                                           ▼
                        PracticeSession: stage = 'check' | 'voice' | 'text'
                        useConversation(request, stage) ← reducer, start/send/end, timer,
                                                         leave guard, page-hide, voice turn
             ┌────────────────┬──────────────────┴───────────────┐
         VoiceCheck        VoiceSession (view)              TextSession (view, #32)
   (port.mic, connection)  (pill, mute, speak, timer)       (thread, composer, timer)
                                    │ port.takeTurn / port.speak
                                    ▼
                         VoicePort  ── fake (tests, demo) · live adapter later (OQ-01)
```
- **Stages.** `check` → `voice` (Begin session) or `text` (Use text instead / Continue in text).
  `voice` → `text` at any time. No path back to voice in this slice (#44 owns "Retry voice"). The
  session starts (`startSession`) only when the stage leaves `check`. The check itself starts
  nothing and holds no conversation.
- **Why a step, not `/library/session/voice-check`** (row 08 allows either). The start request is
  read once and spent when the route opens. A second route would need it handed over again or
  kept in a module, and the conversation would have to outlive navigation. Both weaken the #29/#32
  "memory only, no URL, gone on reload" guarantee. A stage keeps everything in one component's
  state. The cost is that a browser Back from the check leaves the screen. Nothing is held yet, so
  no leave dialog is needed.
- **Conversation controller** (`src/session/useConversation.ts`). This is a behavior-preserving
  extraction of what `TextSession` does today: `useReducer(conversationReducer)`, start once,
  `startAgain`, `send`, `finish`, the time-up and must-end effects, `usePreventRemove`, `usePageHide`,
  `useAppAway`, `useNow` and the clock. It adds `takeVoiceTurn()` (see Voice turns). Views keep their
  own focus moves, refs and layout. The leave and end dialogs move to the shared shell, since both
  views use them with the same copy. Its parameter is `stage`, because start waits for `stage !== 'check'`.
- **Shared outside states.** Starting, refused, failed, lost and ended render through the existing
  `Outside` component in either stage. "Start a new text session" on the lost card sets stage
  `text` (REC-2).
- **Shared header (ui.md "Voice session").** The shell renders `SessionHeader` (h1 name, timer,
  header End) once for both views, so switching to text changes only the body (R4). The end
  dialog's body depends on the stage: voice uses `ui.md`'s voice body, text keeps #32's. The shell
  also holds `continuedFromVoice`. When it is set, `TextSession` shows `ui.md`'s "Your conversation
  continues in text." notice for the rest of the session and focuses the message box on arrival.
  Neither change touches text mode otherwise.

## UI fold-in (ui.md)
- **Where the words go.** Every string goes in `src/session/copy.ts`. Every **NEW** string from
  `ui.md` lives in one `sessionCopy.voice` block, and the existing strings it reuses stay where they
  are. So an owner wording change is one edit, and a test lists the NEW keys so none is scattered.
- **VoiceNotYet (S7).** Its existing h1 and body stay, with **"Continue in text"** as the primary
  action and "Back to preparation" as the quiet one. It shows before any permission call.
- **Voice check.** The voice check derives its state from the device being online, plus
  `checkConnection`, `checkMicrophone` and `requestMicrophone`, plus a retry count. Its states are
  checking, prompting, ready, offline, denied, denied-again and unusable. A pure `voiceCheckState(...)`
  function makes this unit-testable. Offline asks for no permission and disables "Use text instead"
  (SES-3). The denied-again line picks its web or native text by `Platform.OS`. Each status row is one
  accessible element. The document titles follow `ui.md`.
- **Voice session.** The pill is plain text. A single announcer (a web live region, or queued
  `announceForAccessibility` on native) speaks only `ui.md`'s listed events, through the pure
  `voiceAnnouncement`. The avatar and rings are hidden from assistive technology, and the rings stay
  still under reduced motion. The order is Mute → Use text instead → End, stacked on phones. "Use
  text instead" is never disabled and needs no confirmation.
- **While the end dialog is open** the view aborts any listen, so no speech becomes a turn. Listening
  resumes on cancel. The timer keeps running.
- **Side card (wide web, Lead b).** `StartRequest` gains optional `scenarioTitle`,
  `timeLimitMinutes` and `feedbackTiming`, which `StartButtons` sets from `LibraryScenario` in
  memory only (no URL). The card is hidden when any of them is absent, for example after a test
  start without them. These are scenario configuration, not session content.
- **Demo notice.** `VoicePort.demo === true` shows `ui.md`'s "Voice demo" notice. The fake sets it
  from its script (tests default to `false`), and `demo.ts` sets `true`.

## Client voice port (R8; answers Q1)
`src/voice/port.ts` holds types only. Everything is in app memory, and an implementation never logs or stores.
```ts
type MicrophoneAccess = 'granted' | 'denied' | 'unusable' | 'unknown'; // unknown: not asked yet
type VoiceReplyAudio = { readonly __voiceReplyAudio: unique symbol }; // opaque, adapter-owned
type VoiceTurnResult =
  | Exclude<TurnResult, { kind: 'reply' }>           // time-up, lost, turn-limit, rejected, retryable, left
  | { kind: 'reply'; heard: string; reply: string; state: string; remainingMs: number;
      audio: VoiceReplyAudio | undefined }           // undefined: no synthesis (R5)
  | { kind: 'cancelled' };                            // stopped before anything was sent
interface VoicePort {
  readonly demo: boolean;                                // shows the ui.md demo notice
  checkConnection(): Promise<'ready' | 'unavailable'>;  // can voice run right now
  checkMicrophone(): Promise<MicrophoneAccess>;          // no prompt
  requestMicrophone(): Promise<MicrophoneAccess>;        // may prompt; Retry calls it again
  takeTurn(state: string, o: { signal: AbortSignal; onSent(): void }): Promise<VoiceTurnResult>;
  speak(audio: VoiceReplyAudio, o: { signal: AbortSignal }): Promise<'spoken' | 'unavailable'>;
  setMuted(muted: boolean): void;                        // capture only; playback unaffected
  release(): void;                                       // stop capture and playback now
}
```
- **No transport commitment (OQ-01).** `takeTurn` covers listen → send → reply for one turn. One
  POST per turn and a stream both fit behind it. Playback is a separate `speak` call on opaque
  audio, so whether TTS audio comes in the turn response or separately is the adapter's business.
  The reply's `heard` text comes from the adapter. Live, that means the server transcript (AD-1
  flow 3), which needs a voice-turn contract after OQ-01.
- **Abort semantics (R4).** If the signal aborts before `onSent`, the result is `cancelled` and
  nothing was sent. After `onSent`, abort never drops the result: the turn still resolves with the
  reply, so switching to text mid-turn keeps it. `speak` aborts at once and returns `unavailable`.
- **Connection readiness (R1)** = device online (`useConnectivity`, SES-3) **and**
  `checkConnection() === 'ready'`.
- **Fake** (`src/voice/fakeVoice.ts`): `createFakeVoice(script)`. The script sets connection,
  microphone answers per request, and per turn `heard`, synthesis `ok | unavailable`, and an
  optional failure. It also sets delays and an injected `send(state, text) => Promise<TurnResult>`
  that produces the reply. It records calls for assertions, never logs, and exposes `muted` and
  `released`.
- **Demo build** (`src/voice/demo.ts`, `src/voice/runtime.ts`). `runtime.ts` exports
  `voicePort: VoicePort | null`. It is `null` unless `process.env.EXPO_PUBLIC_VOICE_DEMO` is `granted`
  or `denied`, and then it `require`s `demo.ts` (the bench pattern in `(student)/_layout.tsx`). The
  demo fake speaks fixed synthetic student lines, sends them with the real `sendTurn` (mocked `/v1/*`
  in Playwright, as in #32) and "plays" silence for a time based on the reply's length. Deploy
  builds never set the flag.
- **Injection.** The route passes `voice={voicePort}` to `SessionScreen`. Route-level tests
  `jest.mock('../src/voice/runtime')`, as they already mock `auth/runtime`. Component tests pass the
  prop.

## Microphone permission (Q2): decided as fake-only in this slice
- **Capability, confirmed from the 1.0.2 tarball types** (`lib/typescript/*/system/types.d.ts`):
  `AudioManager.checkRecordingPermissions()` and `requestRecordingPermissions()` return
  `'Undetermined' | 'Denied' | 'Granted'` on iOS and Android, with no new dependency. **On web it is
  a stub that always returns `'Granted'`** (`src/web-system/AudioManager.ts`), so it must never be
  used there. Web would need `navigator.mediaDevices.getUserMedia({ audio: true })` with the tracks
  stopped at once (`permissions.query` is only a no-prompt hint). Native strings: the audio-api
  plugin is already in `app.config.ts`. Real access would set `iosMicrophonePermission` (an iOS
  purpose string, user-visible) and `androidPermissions: ['android.permission.RECORD_AUDIO']`, and
  keep background audio and the foreground service off.
- **Why not now.** The #20 T3 HIGH mitigation forbids any capture path in the app, and merged
  tests enforce it. `tests/bench/source-guards.test.ts` bans `getUserMedia`, `AudioRecorder` and
  `RECORD_AUDIO` under `src/`. `tests/bench/native-config.test.ts` asserts no
  `NSMicrophoneUsageDescription` and no `RECORD_AUDIO`. #32's AC3 evidence also says the bundle has
  no `getUserMedia`. A real permission request would revise a security control and add OS wording,
  and the screens don't need it. So permission is a port method, the fake answers it, and **this
  slice changes no app config and leaves those guards untouched**. A live adapter adds the real
  permission alongside its provider, with T3 revisited then.
- **S2 evidence.** A demo export with `EXPO_PUBLIC_VOICE_DEMO=denied` is driven by Playwright in a
  browser whose microphone is also denied through CDP (as #32 AC3). It shows the denied state,
  "Continue in text" and that no voice turn starts. The #32 audio-call probe stays `[]`.

## Voice turns and the reducer
- `conversation.ts` gets a voice turn in flight, without breaking text semantics:
  - action `voice-sent`: `active | retry` → `sending`, with `voiceTurn: true` and `pending` left
    `undefined` (the words aren't known until the reply).
  - `turn-result` gains optional `heard`. `withReply` and `lateTurn` use `heard ?? pending` for the
    student turn.
  - "In flight" (in `mustEndNow` and the time-up late-turn branch) becomes
    `pending !== undefined || voiceTurn`, so the time limit waits for a spoken turn exactly as for
    a typed one. `voiceTurn` clears wherever `pending` clears.
  - `cancelled` is never dispatched. A cancelled listen changes nothing.
- `useConversation.takeVoiceTurn(signal)` calls `port.takeTurn(token, …)`, dispatches `voice-sent`
  on `onSent`, and dispatches `turn-result` (with `heard`, `at: Date.now()`) when the reply arrives,
  so the clock resyncs on arrival, not after playback. It returns the reply audio to the view. It
  lives in the controller, not the view, so a result that lands after a switch to text is still
  dispatched.
- **Voice view loop.** While stage is `voice`, the phase is `active` or `retry`, the app isn't away,
  and it isn't muted, the view listens (`takeVoiceTurn`). On a reply with audio, the pill shows
  "speaking" and the view calls `speak`. When `speak` resolves, the pill goes back to listening. If
  `audio` is missing or `speak` returns `unavailable`, the reply is shown as text in the voice view
  (R5) and listening resumes. `retryable`/`rejected` show the #32 turn-failed banner and listening
  resumes. Time-up, turn-limit, lost and ended follow #32 exactly. Text mode never calls the port.
- **Release.** `port.release()` runs on switch to text (after aborting any listen), on End, on
  page-hide abandon, and on unmount. When the app goes away, the current listen aborts, so capture
  never runs out of sight. It resumes on return.

## Status pill, mute, timer (R3, R7)
- Pill state derives from turn phase and view state only: `first` (no turns yet), `listening`,
  `replying` (`sending`), `speaking` (during `speak`), and `muted` (muted on the student's turn;
  muting during `speaking` keeps the pill). The pure `voiceAnnouncement(prev, next)` implements
  `ui.md`'s "Announced" column exactly. It never fires on a timer or while `speaking`, and never says
  "Client is speaking" or "replying" (D-16). The R5 banner shows once, until a reply is spoken again.
- Mute uses a changing label only, with **no** `aria-pressed` or `accessibilityState` (D-24). It
  calls `port.setMuted`, focus stays on it, and no listen starts while muted. There's no shortcut key.
- **Timer (Lead a).** `SessionTimer` gains an optional `holdAnnouncements?: boolean` (default
  `false`, so text mode and every #32/#24 test are unchanged). While it is true, a polite threshold
  warning is kept and spoken once when it turns false. The clock face updates at once, and the
  assertive "Time is up" is never held. The voice view passes `holdAnnouncements={speaking}`.
  Time-up stops playback at once (`ui.md`).

## Low-confidence turns (R6/S6; answers Q4): recommend deferral
- STT is server-side (AD-1 flow 3, #64), and the conduct safeguard (#33) runs in the session service
  on that transcript. The seam it reads already exists for grading: `handoff/contract.py`
  `StudentTurn.uncertain_recognition` + `input: 'speech'`. But the signed `StateTurn` has neither
  field, `lifecycle.py` hard-codes `input="text", uncertain_recognition=False`, `StartRequest` and
  `SessionState` accept `modality: "text"` only, and the #64 `TranscriptEvent` has no confidence.
- **The flag must never come from the client.** The device is untrusted (ARCH §7), and SAF-3 says
  uncertain recognition never ends a session on its own. A client-asserted "uncertain" would let a
  modified client dodge SAF-1/SAF-2. Putting it on the client port would only create that hole
  later.
- So S6 needs a #64 interface change (confidence on the final event), a signed-state change
  (`StateTurn.input` and `uncertain`) and a voice-turn request. All of them wait for OQ-01, and the
  spec's non-goals rule them out. **S6 is out of scope for this slice (assumed, owner answer
  pending). QA records it as "deferred: needs server contract after OQ-01".** The port deliberately
  has no confidence field, and `ui.md` shows nothing for low confidence.

## Stack & Dependencies
- Expo, TypeScript strict, Jest (`jest-expo`, native and web). No backend change. **New dependencies:
  none.** No new code imports `react-native-audio-api`.

## Deployment Target
- Unchanged: the web export on Firebase Hosting, native builds on EAS internal (ARCH §6, §9). No
  IaC or CI change. The demo flag is set only in local or Playwright exports, never in
  `deploy.yml`. No cloud skill is needed (client-only change).

## Data Model
No persisted data. In memory, `Conversation` gains `voiceTurn: boolean`, and student turns from
voice carry the adapter's `heard` text. `StartRequest` gains three optional scenario-config fields
(see UI fold-in). Nothing new goes to the URL, storage, logs or analytics.

## API Contract
No change to #31. A voice-stage session starts with `modality: 'text'`, the only value the server
accepts, because every turn in this slice reaches the server as text. A real `voice` modality
belongs to the live-voice Issue.

## Security & Privacy
- DAT-1/RC-03/DAT-7. `src/voice/**` must not use `console.`, storage APIs or vendor hosts and
  keys. New source guards check this, mirroring the bench guards. The #20 T3 guards stay unchanged
  and green.
- The fake is reachable only through `runtime.ts` behind the flag. A guard asserts the only
  importer of `voice/demo` and `voice/fakeVoice` under `src/` is `runtime.ts` (tests import the fake
  directly). S7 test: no flag means `voicePort === null`.
- SES-6: text never touches the port, and voice never starts after a denial. Tests assert that
  `takeTurn` is never called and `startSession` is never called from the check.
- ARCH §5: a future live adapter calls only the gateway. The port holds no keys.

## Observability
None. There's no client telemetry (DAT-5), and the voice code logs nothing (#63).

## Testing Strategy
Test-first, all in `apps/student/tests`:
- `conversation.test.ts`: `voice-sent`, `heard`, time-up waiting on a spoken turn, a late voice reply.
- `voice-port.test.ts`: fake script behavior, abort before/after `onSent`, mute, release.
- `voice-check.test.tsx` (S1, S2), `voice-session.test.tsx` (S3, S4, S5, R4),
  `voice-availability.test.tsx` (S7), `voice-source-guards.test.ts`, `components/session-timer.test.tsx`
  (new hold cases only), and `tests/web/voice-{check,session}.test.tsx` (axe, the announcer, the
  mute pattern and the focus order on web).
- All existing `session-*` and `web/session-*` tests pass **unchanged** after the controller
  extraction. That's the regression net for #32.
- QA: Playwright (out of repo, as #32) on the default, `granted` and `denied` web exports, with
  screenshots, bundle greps and the demo GIF captioned as a scripted adapter, never an integrated
  session.

## Risks & Trade-offs
- **Risk:** extracting the controller from #32's 555-line screen regresses text mode →
  **Mitigation:** extraction is its own task. It changes no behavior, and every existing session
  test must pass with no edits before voice code lands.
- **Risk:** the demo fake ships in a production bundle → **Mitigation:** the env-flag `require`, the
  importer guard, the S7 test, and a QA grep of the default export for the demo's synthetic lines.
- **Risk:** the port doesn't fit the eventual transport (D-2 proposes POST per turn, streaming
  possible) → **Mitigation:** the port is turn-level with opaque audio and abort semantics, and
  holds no HTTP or stream concepts. A streaming adapter can add partials later without changing
  callers.
- **Risk:** the hold prop changes a shared #24 primitive → **Mitigation:** it is opt-in and defaults
  off. The existing `session-timer` tests stay unedited, and new cases cover the hold and release.
- **Risk:** a NEW `ui.md` string changes after the owner reviews it → **Mitigation:** all NEW
  strings sit in `sessionCopy.voice`, and tests read the strings from `copy.ts`, never literals.
- **Risk (future, live adapter):** screen-reader speech can leak into an open microphone on
  speakers. Echo cancellation belongs to the OQ-01 adapter (`ui.md` note).
- **Gap:** `ui.md` doesn't word a `retryable` or `rejected` voice turn. The voice view reuses #32's
  "turn failed" banner and resumes listening. The fake triggers this only when scripted to.
- **Trade-off:** stages instead of a route. We gave up a deep-linkable check URL to keep the
  memory-only hand-off and a single conversation owner.
- **Trade-off:** fake-only permission. We gave up real OS-prompt evidence for AC2 to keep #20 T3
  intact and avoid OS wording. The denial path is fully proven at the port, and the screens won't
  change when a real adapter lands.
- **Lost alternative (R4):** seeding a fresh `TextSession` with a snapshot of the voice
  conversation. It's a smaller diff, but it drops a reply in flight at the switch and duplicates
  the start, end, timer and leave logic.

## ARCHITECTURE / POLICY conflicts found (Q5)
1. S6 versus "no server contract change" and the untrusted device. See Low-confidence turns.
2. A real microphone permission would conflict with the merged #20 T3 no-capture guards. This
   slice avoids it.
3. `StartRequest.modality` is `"text"`-only. Voice sessions start as text here. The handoff's
   `modality` ("the mode the session started in") becomes meaningful only with the live Issue.
4. D-39 side-panel words ("Audio and conversation are temporary. Only scores are retained.")
   follow SDD v1.0 per D-39. They stay true while `SAVE_TRANSCRIPT = false`, but they need
   revisiting when the transcript-storage notice lands.

## Skills Consulted
system_design, software_architecture, security (trust boundary for the uncertain flag), testing.
