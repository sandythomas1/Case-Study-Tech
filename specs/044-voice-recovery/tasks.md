# Tasks: Voice recovery (#44)

Status: done

- [x] T1 `@implementer`: Add `{ kind: 'interrupted' }` to `VoiceTurnResult` in `port.ts` and scriptable `outcome` in `fakeVoice.ts` (R1, R3).
- [x] T2 `@implementer`: Update `conversation.ts` (`lost` from any held phase, `voice-interrupted` action) and `useConversation.ts` (rejections/`sent` guard -> `voice-interrupted`) (R1, R3).
- [x] T3 `@implementer`: Add `sessionCopy.voice.interrupted` in `copy.ts` and render the `voice-interrupted` amber `SessionCard` in `VoiceSession.tsx` with "Retry voice" and "Continue in text" (R1, R2, R4).
- [x] T4 `@qa`: Add unit & integration tests in `tests/voice-recovery.test.tsx`, `tests/conversation.test.ts`, `tests/voice-port.test.ts` covering AC1–AC3, score-history fixture / zero score-write assertions, and privacy/source guards (R1–R5).
- [x] T5 `@qa`: Run `npm test`, `npm run typecheck`, `npm run lint`, `ux-language-advocate`, and `critic` (policy & diff review).
