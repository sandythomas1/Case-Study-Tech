# Voice mode presentation slice (#43)
Branch: feature/43-voice-ui · Lead run: 2026-12-03 · Status: verifying (PR open)
Intent: voice check, microphone-denied state and voice session screen on a controlled voice adapter. Proves Issue AC2 in full. Live speech waits for OQ-01 / the #20 ADR.
Change surfaces: student app UI (new screens and copy), a client voice port and fake, session screen hand-off between voice and text.
Likely touch points: apps/student/src/session/*, src/app/(student)/library/session.tsx, src/preparation/StartButtons.tsx, src/components (status pill, voice check card).
Coordination: #39 (feature/39-…) follows once this PR is in Agent Review; it audits persistence and touches tests and services, not these screens.
