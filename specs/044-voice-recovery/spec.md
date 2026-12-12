# Spec: Recover from voice and transcription failures without scoring partial attempts (#44)

> **Phase:** Specify · **Status:** clarified · **Owner:** Sandy (owner), Lead agent · **Date:** 2026-12-07
> Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/44 · Review Depth: Deep review

## Problem
When voice or transcription fails during a practice session, the app currently treats transient voice turn failures as a small inline banner while continuing to listen, and has no dedicated recovery state for a dropped voice connection or transcription failure with the conversation intact (Figma row 12, REC-1). Additionally, if `VoicePort.takeTurn` reports lost content before sending a turn to the server, the conversation reducer ignores the `lost` result because the phase is not `sending`.

## Goals
- Recover safely from voice and transcription failures without scoring partial attempts (US-05, RC-08, RC-09, REC-1..REC-4).
- Match the Figma reference states: `voice-interrupted` (row 12), `conversation-lost` (row 13), and `text` fresh after loss (row 14).
- Prove with controlled fixtures and tests that lost/partial attempts trigger no `/v1/sessions/end`, grader, or score write calls.

## Non-Goals
- No changes to `services/grading/`, `calibration/`, `scripts/ci/calibration/`, or live-session-to-grader wiring (#68).
- No real speech provider or turn transport (waits for #20 / OQ-01).
- No real #40 score-record integration (proven with controlled fixtures and API call assertions, as noted on #44).

## Functional Requirements
1. **R1 Voice interrupted, conversation intact (REC-1, row 12).** When voice or transcription fails with the conversation still intact in app memory (`VoiceTurnResult` `{ kind: 'interrupted' }` or a `takeTurn` rejection), listening stops and the voice session shows the amber recovery card ("Connection interrupted" / "Voice connection dropped. Your conversation is safe.") stating that the conversation is safe and no score has been saved.
2. **R2 Retry voice or continue in text (REC-1, row 12).** From the voice-interrupted card:
   - **"Retry voice"** checks connection readiness (`voice.checkConnection()`); if `'ready'`, it resumes the voice session (`listening` resumes) with every turn and the timer intact. If `'unavailable'`, it stays on the recovery card and announces that voice is still unavailable.
   - **"Continue in text"** switches to `TextSession` in the same session, keeping every turn and the running timer, with the `"Your conversation continues in text."` notice.
   - Header **"End session"** remains live so the student can end the intact session.
3. **R3 Content lost, attempt ended unscored (REC-2, row 13 → row 14).** When any conversation content is lost (`{ kind: 'lost' }` from `takeTurn`, `sendTurn`, or `endSession`, regardless of whether a turn was in flight), the reducer immediately clears turns, signed state, and draft from app memory, transitions to `lost`, and makes no `endSession`, grader, or score-write call. The `lost` card states that the attempt can't continue, won't be scored, and nothing was scored or saved, and offers **"Start a new text session"** (row 14, with the `"This is a new conversation. The incomplete attempt was not scored."` notice) and **"Back to library"**.
4. **R4 Explicit safety and score status (REC-4).** Every failure/recovery state plainly tells the student whether the conversation is safe and whether a score was saved.
5. **R5 Memory-only recovery (DAT-1, RC-03).** Recovery uses only temporary app memory; nothing from the partial attempt is stored in `SecureStore`, `localStorage`, URL, logs, or database.

## Acceptance Criteria
- [ ] AC1: An interruption with the conversation intact continues in text in the same session (and "Retry voice" resumes voice when connection is ready).
- [ ] AC2: Lost content ends the attempt unscored, with no history entry, and offers a new text session.
- [ ] AC3: No partial attempt is scored or saved (proven with fixtures and a test that no end/grader/score write call happens).
