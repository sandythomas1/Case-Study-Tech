# Open-source speech: research note (#20, owner context 2026-12-02)

> Owner context, verbatim: "look into open source speech model I could use becasue if a GEAP model is
> chosen it might be hard to configure the crisis persona due to regulations, ill get the rest to you later"
> Status: research only. Nothing is built. The decision is in `build-log.md` (2026-12-02).

## 1. Where the crisis-content risk actually sits

| Layer | Product today | Google terms category | Crisis-content risk |
|---|---|---|---|
| Persona text (crisis_risk) | Gemini on Agent Platform | **Generative AI Services** | **High.** Classifier-flagged prompts may be logged up to 90 days with human review on online terms (Cloud ToS §4.3; #19 research §1). Already "NEEDS AGREEMENT OR WRITTEN EXCEPTION". |
| Gemini-TTS / Gemini Live audio | Not used (excluded by #20 FR-1) | Generative AI Services | **High.** Gemini TTS returns `PROHIBITED_CONTENT` as silence from core harm protections that `safetySettings` can't turn off (Google developer forum, 2026). |
| STT: Chirp 3 | #20 primary | **Pre-Trained APIs** ("Speech-to-Text") | Low on paper. Not a Generative AI Service by name. |
| TTS: Cloud TTS Chirp 3 HD | #20 primary | **Pre-Trained APIs** ("Text-to-Speech") | **Unknown.** The catch-all "Generative AI Services also includes any generative AI features or functionality of a Service" may cover HD voices. No refusal behavior is documented, and none was found in search. |
| Deepgram Flux / Aura-2 | #20 alternate | Third party | Unknown until #101 AC4 (written permission for simulated self-harm role-play). |

Source: cloud.google.com/terms/services, read in a browser on 2026-12-02. Speech-to-Text and
Text-to-Speech appear under "AI/ML Services → Pre-Trained APIs". Gemini Agent Platform API and Gemini
Live API appear under "Generative AI Services".

**Implication.** Self-hosted speech removes the speech layer's exposure. It does **not** remove the
larger one, because the crisis persona's words come from Gemini. Only a written Google exception, a
Master Agreement (#19), or a self-hosted open-weight LLM closes that.

**Gap in the current bench.** Threat-model T13 keeps crisis lines out of the bench, so the baseline
can't show whether Chirp 3 HD or Deepgram refuses, silences or alters crisis-persona speech.

## 2. Open-source candidates (licenses allow commercial use)

| Role | Model | License | Hardware | Notes |
|---|---|---|---|---|
| STT | NVIDIA Parakeet TDT 0.6B v2/v3 | CC-BY-4.0 (check the card) | GPU | Native chunked streaming (NeMo). About 6–7% average English WER on Open ASR. |
| STT | Whisper large-v3-turbo (faster-whisper) | MIT | GPU (CPU is slow) | Most tooling. Not streaming-native, and hallucinates on silence, so it needs VAD. |
| STT | Moonshine v2 streaming | MIT | CPU | Built for streaming on CPU. Not on the Open ASR board, so accuracy is unproven. |
| TTS | Kokoro-82M | Apache 2.0 | CPU | Cheapest path (Cloud Run CPU, no GPU). Limited emotional range, which matters for the crisis and resistant personas. |
| TTS | Chatterbox / Chatterbox-Turbo | MIT | GPU | Has an emotion-intensity control. Reported 75–200 ms, self-reported. |
| TTS | Qwen3-TTS, CosyVoice 3 | Apache 2.0 | GPU | Best reported streaming latency (about 100–150 ms), self-reported. |
| Excluded | XTTS-v2 (Coqui CPML), Fish Audio S2, F5-TTS weights | Non-commercial | — | Licenses don't fit. |

Latency and WER figures come from 2026 vendor-adjacent blogs. None are verified here. Our own bench
(the same 32-line script and PA-2 timing) would be the evidence.

## 3. Hosting on our stack

- **Cloud Run GPU:** NVIDIA L4 is offered in **us-central1** (docs, 2026-12-02), which matches §6. It
  needs no new region exception. An instance starts in about 5 s before the model loads.
  Instance-based billing applies, and **minimum instances are billed at full rate while idle**.
  - Scale-to-zero: the first turn of a session pays the cold start, plus a model load of about
    10–30 s (estimated), which breaks PA-2. A warm-up at session start would hide it.
  - Always-on: one L4 costs roughly $0.67/h (about $490 a month) at the non-zonal list rate
    (unverified for us-central1; the pricing page didn't render).
- **Cloud Run CPU** is enough for Kokoro or Moonshine, at a much lower cost.
- **Fit:** a self-hosted adapter is a fourth `SpeechProvider` behind the #64 interface. Under AC5 that
  changes nothing outside the adapters. It does add a new service, a new image and a model supply
  chain (pinned weights, licenses, CVE patching). That is ARCHITECTURE §5–§8 territory and an owner
  decision.
- **Privacy:** audio never leaves our project, so AG-3 zero-retention holds by construction. There's
  no vendor terms request, and no third party sees crisis content.

## 4. Recommendation

1. Keep the Google + Deepgram baseline as planned. It's built and merged (PR #157).
2. Close the evidence gap first. Add a **synthetic crisis-line probe**: about 6 scripted
   crisis-persona lines, with no method terms (#140), sent to each TTS and STT, recording refusal,
   silence or alteration. Google runs at once; Deepgram only after #101 AC4.
3. Open a separate Issue for a self-hosted adapter: Kokoro on Cloud Run CPU first, with Parakeet on an
   L4 only if STT needs it. Build it when the probe or PA-2 shows a Google gap, so it has a reason to
   exist.
4. Treat the Gemini persona exposure as the main regulatory item (#19 written exception), separate from
   speech.
