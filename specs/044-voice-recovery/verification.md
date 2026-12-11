# Verification — 044-voice-recovery (#44)

## Acceptance Criteria Evidence
- **AC1 (Interruption with conversation intact continues in text / Retry voice resumes):**
  - Proven in `apps/student/tests/voice-recovery.test.tsx`:
    - `stops listening, shows the intact recovery card with Retry voice and Continue in text, and keeps turns when continuing in text`
    - `stays on the recovery card if Retry voice finds voice still unavailable, and resumes voice once ready`
    - `recovers cleanly if takeTurn rejects after onSent, keeping End session enabled and text editable`
    - `does not re-pull focus to the interrupted heading on timer ticks`
- **AC2 (Lost content ends attempt unscored, no history entry, offers new text session):**
  - Proven in `apps/student/tests/voice-recovery.test.tsx` & `apps/student/tests/conversation.test.ts`:
    - `ends the attempt unscored with no end/grader/score call and offers a fresh text session when content is lost`
    - `ends unscored with no end/score calls when server returns 503 persona_unavailable after onSent`
    - `clears the voice-continuation notice if the session is later lost in text mode and restarted`
    - `drops the conversation when a voice turn reports lost before sending`
- **AC3 (No partial attempt is scored or saved):**
  - Proven with controlled `scoreHistoryFixture` and `testApi` assertions (`expectNoScoringOrHistoryCalls()`): zero calls to `/v1/sessions/end`, `/v1/scores`, `/v1/grade`, or any grader/score-write endpoint; `scoreHistoryFixture` remains unchanged. (#40 score records is not built yet; real #40 integration evidence remains separate.)

## Checks
- `apps/student`: `npm run typecheck`, `npm run lint`, and `npm test` (73 suites, 1716 tests) — run after final edit.
- Playwright demo GIF: no live session/demo server or Playwright script exists for `/library/session` recovery states without #40/#68; documented in PR per `pr-demo` policy.
