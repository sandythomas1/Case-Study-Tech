# Spec: Speech provider bake-off and ADR (#20)

> **Phase:** Specify · **Status:** clarified · **Owner:** Sandy · **Date:** 2026-12-01
> Issue: https://github.com/sandythomas1/Case-Study-Tech/issues/20 (Ready, Human Review Reviewed 2026-12-01).
> The Issue's acceptance criteria are the scope. This file restates them and adds nothing.

## Problem
Voice practice (#43) can't start until a speech provider is chosen on measured evidence (OQ-01, RISK-02).
The choice must meet the PA-2 latency target, measured end to end from real clients, and must stay
swappable behind the #64 interface (RC-16, CD-1).

## Goals
- Measure Google (primary) and Deepgram (CD-1 alternate) against PA-2 from a device client and from web.
- Record the provider and turn-transport choice in an ADR that the owner approves (settles OQ-01).

## Non-Goals
- The voice UI (#43), voice failure recovery (#44), and the interface and its fake (#64).
- Azure (#102, parked by owner decision 2026-12-01) and OpenAI (dropped 2026-11-22).
- Any real student data or session content (PA-3, DAT-6). Synthetic scripts and test accounts only.

## Functional Requirements
1. A Google adapter MUST implement `SpeechProvider`: Speech-to-Text V2 Chirp 3 (streaming or sync only,
   never `BatchRecognize`, `us` multi-region) and Cloud Text-to-Speech standard or Chirp 3 HD voices,
   not Gemini-TTS (`docs/decisions/provider-zero-retention.md` settings 9–12).
2. Vendor SDKs or clients MUST live only in adapter modules (import-boundary test stays green).
3. The same scripted synthetic session (≥ 30 turns) MUST run for each provider on an Expo development
   build on a physical device and on web, reporting p50/p95 end-of-speech → first persona audio
   latency, voice quality, cost per 10-minute session and availability.
4. The ADR in `docs/decisions/` MUST record the measurements, the choice, the selected provider's terms
   status from #19 and the CD-1 alternate.
5. Swapping providers MUST need no change outside the adapters.

## Non-Functional Requirements
- **Performance:** PA-2: p50 ≤ 2.0 s, p95 ≤ 3.5 s, end of student speech to first persona audio.
- **Security:** keys only in Secret Manager, readable only by `cst-session`; nothing in the client
  (RC-06). Audio and text in memory only, never logged (RC-03, DAT-7). Synthetic data only.
- **Region:** Chirp 3 in `us` multi-region (ARCHITECTURE §6 exception); everything else `us-central1`.

## Acceptance Criteria (from #20)
- [ ] AC1: The Google and Deepgram adapters both pass the #64 contract tests.
- [ ] AC2: Measurements cover the device client and web, with at least 30 turns each, reported as p50 and p95.
- [ ] AC3: The selected provider meets PA-2, or the ADR records the owner's decision.
- [ ] AC4: The ADR records the selected provider's terms status from #19 and names the CD-1 alternate.
- [ ] AC5: Swapping providers needs no change outside the adapters.
- [ ] AC6: The owner approves the ADR.

## Open Questions
Resolved during Consult; recorded in `build-log.md`.

## References
- `docs/ARCHITECTURE.md` §4 flow 3, §5, §6, §10 OQ-01 · `docs/lab3/implementation-plan.md` PA-2, PA-3, IR-3, CD-1
- `docs/decisions/provider-zero-retention.md`, `docs/decisions/speech-deepgram.md`
- `services/session/cst_session/speech/` (interface, fake, Deepgram adapter), `services/session/tests/speech_contract.py`
