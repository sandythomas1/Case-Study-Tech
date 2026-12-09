# Review — 044-voice-recovery (#44)

- **UX Language Reviewer (`ux-language-advocate`)**:
  - Round 1: 2 blocking (`PracticeSession.tsx` `continuedFromVoice` reset on lost from text mode; `VoiceSession.tsx` retry focus & `StatusText` announcement), 2 non-blocking (`voice-interrupted` phase guard after `onSent`, `stillUnavailable` wording). All 4 fixed.
  - Round 2: 1 blocking (`[interrupted, controller]` re-focusing every 1s timer tick), 1 non-blocking (reconnect focus to `muteButton` & web announcement via `Announcer` reset). Both fixed.
- **Policy & Diff Reviewer (`critic`)**:
  - Checked `docs/POLICY.md` (§3 REC-1..REC-4, §4 SCO-1/SCO-3, §5 DAT-1/DAT-7, §8) and `docs/ARCHITECTURE.md` (§5, §7).
  - Verified protected paths (`services/grading/`, `calibration/`, `scripts/ci/`) untouched, no storage/logging/URL leaks, and no end/grader/score calls on lost/partial attempts.
  - C1 (`sent` guard on `takeVoiceTurn` rejection/cancellation after `onSent`), C2 (`focusWhenFree` dependency instead of `controller`), C3 (`showInterrupted = interrupted && !outOfTime(conversation)` + disabled during `ending`), C4 (regression tests for post-`onSent` rejection, `503 persona_unavailable`, and timer-tick focus stability), C5 (copy provenance comment in `copy.ts`) all fixed/addressed.
  - **Open blocking findings:** None.
