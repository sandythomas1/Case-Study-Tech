# Plan: Voice recovery (#44)

> **Phase:** Plan · **Status:** validated · **Date:** 2026-12-07

## Architecture & Changes
1. **`apps/student/src/voice/port.ts` & `apps/student/src/voice/fakeVoice.ts`**:
   - Add `{ kind: 'interrupted' }` to `VoiceTurnResult` to represent a voice/transcription failure where the server-signed conversation in app memory is still intact.
   - Allow `FakeTurn` in `fakeVoice.ts` to script `outcome?: 'interrupted' | 'lost'` (in addition to `heard` / `synthesis`) so tests can deterministically trigger both intact interruption and content-loss voice/transcription failures.
2. **`apps/student/src/session/conversation.ts`**:
   - Fix `turned()` so `result.kind === 'lost'` transitions to `cleared(conversation, { name: 'lost' })` whenever a conversation is held (`active`, `sending`, `retry`, `time-up`), not only when `phase.name === 'sending'`. This ensures a `lost` result from `voice.takeTurn` before `onSent()` still clears memory and transitions to `lost`.
3. **`apps/student/src/session/useConversation.ts`**:
   - Wrap `voice.takeTurn` in `try/catch`: if `takeTurn` rejects and `!signal.aborted`, treat it as `{ kind: 'interrupted' }` so `VoiceSession` enters the recovery card instead of an unhandled rejection.
   - Do not dispatch `turn-result` for `{ kind: 'interrupted' }` (the conversation state in memory is unchanged).
4. **`apps/student/src/session/copy.ts`**:
   - Add `sessionCopy.voice.interrupted`:
     - `eyebrow`: `'Connection interrupted'`
     - `title`: `'Voice connection dropped. Your conversation is safe.'`
     - `body`: `'Everything said so far is still here. No score has been saved.'`
     - `retry`: `'Retry voice'`
     - `retrying`: `'Checking voice…'`
     - `stillUnavailable`: `'Voice connection is still unavailable. Try again, or continue in text.'`
5. **`apps/student/src/session/VoiceSession.tsx`**:
   - Track `interrupted` state (and `retryingVoice` busy state).
   - When `takeVoiceTurn` returns `{ kind: 'interrupted' }`, set `interrupted = true` (which sets `listening = false`, stopping further `takeTurn` calls) and `voice.release()`.
   - When `interrupted` is true, render the amber `SessionCard` (matching Figma row 12 `web-12-voice-interrupted.png`) in place of the avatar/pill/controls, keeping `SideCard` on wide web and keeping the shared `SessionHeader` (timer + `End session`) live.
   - **"Retry voice"** calls `voice.checkConnection()`: if `'ready'`, clears `interrupted` (and `stillUnavailable`), resuming listening; if `'unavailable'`, keeps `interrupted` and shows `stillUnavailable` alert.
   - **"Continue in text"** calls `props.onUseText()`, keeping all turns and the timer intact in `TextSession`.
6. **Tests (`apps/student/tests/voice-recovery.test.tsx`, `conversation.test.ts`, `voice-port.test.ts`)**:
   - Prove AC1: `interrupted` shows the amber recovery card with "Retry voice" and "Continue in text"; "Retry voice" resumes voice when connection is ready and stays on the card when unavailable; "Continue in text" preserves every turn and the timer; header "End session" stays live.
   - Prove AC2 & AC3: `lost` (both before and after `onSent`) clears turns/token from memory, shows the `lost` card with no `End session` button, makes zero `/v1/sessions/end`, `/v1/scores`, or grader calls (verified with score-history fixtures and `testApi` call assertions), and "Start a new text session" opens a fresh text session with the `newAttempt` notice.
   - Prove R5: no `SecureStore`, `console`, URL, or storage leaks.
