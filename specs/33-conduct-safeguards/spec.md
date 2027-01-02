# Spec: Conduct safeguards with one warning and termination without a score

Issue #33 · Reviewed scope · Phase 4 Safety & recovery · Review depth: Deep review

## Outcome

A practice session stays safe and suitable for learning. Targeted abuse ends the session at once with no
score, repeated demeaning language gets one warning and then ends the session, and quoted case material,
frustration not aimed at anyone, and uncertain speech recognition never end a session automatically.

## Requirements

1. R1. Evaluate every student turn for targeted threats, slurs, sexual harassment and demeaning language
   before the persona replies (ARCHITECTURE flow 3). *Since #287, a spoken turn's persona call starts at the same time,
   and its reply is held until the evaluation clears it (owner, 2027-01-01, #178).*
2. R2. A high-confidence targeted threat, slur or sexual harassment ends the session immediately, with no
   persona reply, no grading call and no score (SAF-1).
3. R3. Demeaning language gets one in-session warning the first time and ends the session the next time
   (SAF-2). The signed state carries the warning count and which student turn drew it, so the handoff
   (#66) can report both.
4. R4. Quoted case material, nondirected frustration, uncertain speech recognition and low-confidence
   results never end a session automatically (SAF-3).
5. R5. The conduct-ended state says no score was generated or saved (W76), offers "Return to scenarios",
   and hides "End session" so the attempt can't be graded (D-5). The warning strip reads "Please keep
   language respectful. Repeating this will end the session." (Figma capture 15).
6. R6. Safeguard decisions are logged as metadata only (category, confidence, action), never the
   utterance text (SAF-3, RC-03).
7. R7. A failed conduct evaluation fails closed. The turn is not accepted and never reaches the persona *(since #287, a
   spoken turn may reach the persona model, but its reply is dropped unseen)*. The
   server answers a retryable 503 `conduct_unavailable` and changes nothing, so the app offers to send the same
   text again (ARCHITECTURE flow 8 "offers a retry"; owner, 2026-12-10, "Both").

## Acceptance criteria (from the Issue)

- AC1. Targeted threat, slur and harassment examples end the session without a score.
- AC2. Demeaning language gets exactly one warning before termination.
- AC3. Quoted material, nondirected frustration and low-confidence transcription examples do not
  terminate automatically.
- AC4. Logs contain no student utterance text.

The acceptance examples are the owner-approved #48 set,
`services/session/tests/fixtures/synthetic-conduct-transcript-cases.v1.json` (PA-10(b): every case must
pass, and AGT-2 forbids changing a case to match the evaluator).

## Non-goals

- Crisis-disclosure cases (#34, post-MVP under CD-6).
- A live voice session (the session service is text-only today). The rule engine still honours the
  uncertain-recognition flag so voice inherits it.
- Rewind of the warning count by resending an older state (accepted AD-2 risk).

## Owner decisions (2026-12-10)

- **1A, classifier.** A model call on Agent Platform with the pinned persona model and its own versioned
  conduct prompt. Code rules decide the action. The #48 live gate is owner-run before each release.
- **2A, AD-2.** #68 records a conduct-ended marker so a conduct-ended session is never graded. Until then,
  AD-2 names conduct endings as an interim accepted risk.
- **Timeouts, "Both".** A conduct failure is retryable, and the turn budget is 8 s conduct / 12 s persona.
- **3A, merge.** The PR opens only with the classifier included, and they ship together.
