# Speech provider and turn transport

**Status:** Proposed, 2026-12-01, #20. **Not approved.** It settles OQ-01 (ARCHITECTURE §10) once the
owner approves it. Until then OQ-01 stays open, no provider is selected and `CST_SPEECH_PROVIDER` stays
unset. Development uses synthetic audio and scripted text only (PA-3, POLICY DAT-6).

**Rules this record applies:** settles OQ-01 · RC-05, RC-16 · RISK-02 · POLICY DAT-4, DAT-5, DAT-6 ·
plan PA-2, PA-3, IR-3, CD-1.

**Evidence:** `specs/020-speech-bakeoff/` (`plan.md`, `threat-model.md`, and `build-log.md` Phase 3, which
has the owner's answers verbatim). The live results will be posted on #20 as numbers and codes only.

## Approval

> **Pending (O9).** The owner's approval, its date and the verbatim quote go here. The Lead copies the
> same quote to #20 (AC6).

## Context

- **OQ-01:** which speech vendor, and whether a voice turn is one request or a stream.
- **PA-2:** p50 ≤ 2.0 s and p95 ≤ 3.5 s from the end of the student's speech to the first persona audio,
  over at least 30 scripted synthetic turns.
- **IR-3:** measure from a development build on a physical device and from web, not from the server
  only.
- **RC-16, CD-1:** speech sits behind the replaceable #64 interface. If the selected provider's written
  terms are missing at the release gate, speech swaps to the alternate, provided its terms are on file
  and it meets PA-2. Otherwise the release is held.
- **Candidates:**
  - **Google:** Speech-to-Text V2 Chirp 3, sync `recognize`, on `us-speech.googleapis.com`. Text-to-Speech
    with one Chirp 3 HD persona voice on `us-texttospeech.googleapis.com`. Persona voice: the code
    default is `en-US-Chirp3-HD-Aoede` (set by `CST_SPEECH_GOOGLE_VOICE`). **Pending (O3 probe):**
    confirmation that the `us` endpoint serves it.
  - **Deepgram (#101, `speech-deepgram.md`):** Flux STT and Aura-2 TTS, voice `thalia`.
  - Not compared: Azure (#102), parked by owner decision 2026-12-01, and OpenAI, dropped by owner
    decision 2026-11-22.

## Owner decisions already made

All five were settled on 2026-12-01 and are quoted verbatim from `build-log.md` Phase 3.

| ID | Question | Owner's answer | What it means |
|---|---|---|---|
| D-1 | Google client: REST or SDK | "Follow the transport (Recommended)" | REST over the existing `httpx` and ADC token code now, with no new Python dependency. The Google gRPC SDK is used only if a streaming path is ever approved. |
| D-2 | Turn transport | "POST now, stream if it misses (Recommended)" | One POST per turn through API Gateway. Streaming is not measured. This record estimates its saving from the per-stage timings (see "Streaming estimate"). If PA-2 is missed, the owner decides on a WebSocket path and a new edge, because API Gateway can't carry WebSockets (Google issuetracker 176472002). |
| D-3 | Benchmark route | Settled by the D-2 answer | A dev-only `/v1/sessions/speech-bench/*` route that wraps the signed-state text turn, gated to the development project (threat model T2). |
| D-4 | Client audio playback | "react-native-audio-api (Recommended)" | In-memory PCM playback on device and web, with no file written and no microphone capture. |
| D-5, D-6 | TTS endpoint and voices | "lets test with 1" | `us-texttospeech.googleapis.com` with one Chirp 3 HD persona voice, against Deepgram Aura-2 `thalia`. If the `us` endpoint can't serve the chosen voice, work stops and goes back to the Lead. It never falls back to the `global` endpoint. The `us` exception in ARCHITECTURE §6 is standing, not benchmark-only: "Permanent exception (Recommended)" (2026-12-01). |

## Method

- **Route:** `POST /v1/sessions/speech-bench/turns`, one request per turn. The server checks the caller
  and the signed state, transcribes, runs the real persona turn (`Sessions.turn`), then synthesizes. It
  returns the reply audio and per-stage `timings`.
- **Audio:** 32 fixed, non-crisis lines, synthesized once with a Google Standard voice at 16 kHz and
  committed with a SHA-256 manifest. The route refuses any upload whose hash isn't in the manifest, so
  only synthetic audio reaches a provider.
- **Bias caveat:** the clips are Google-voiced. That may favour Google's transcription accuracy (WER).
  It doesn't affect latency.
- **Clients:** an Expo development build on a physical device, and the web export on a Firebase Hosting
  preview channel. **Pending (O7):** device model and OS, browser and version, network type, run dates.
- **Protocol:** scenarios `routine_intake` and `resistant_client` only. One untimed warm-up turn, then
  at least 30 timed turns per provider per client. Order alternates: device runs Google then Deepgram,
  web runs Deepgram then Google. Each reply plays in full, then a 2 s gap. A new session starts when
  less than 60 s remain.
- **What is timed:** `t0` just before the request, `t_resp` when the response is parsed, and `t1` when
  playback starts, plus output latency where the platform exposes it. Latency is `t1 − t0`, reported as
  nearest-rank p50 and p95. Network plus gateway share is `t_resp − t0 − total_ms`.
- **End of speech:** the student's stop action. A client voice-activity detector would add its
  trailing-silence window on top.
- **Cold starts:** the session service runs with `min_instances=0`. **Pending (O7):** how cold starts
  were counted or excluded.

## Results

> **Pending (R1, after O7).** No measurement has been run. Fill in aggregates only (no transcripts, no
> audio, no per-turn content).

| Provider | Client | n | p50 (s) | p95 (s) | STT p50 (ms) | Persona p50 (ms) | TTS first chunk p50 (ms) | TTS p50 (ms) | Network share | Failures | WER | Quality (1–5, owner) | Cost per 10-min session | Availability |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Google | Device | | | | | | | | | | | | | |
| Google | Web | | | | | | | | | | | | | |
| Deepgram | Device | | | | | | | | | | | | | |
| Deepgram | Web | | | | | | | | | | | | | |

- **Cost:** measured audio seconds in and characters out, multiplied by the vendor price page, with the
  page URL and the date read. **Pending (R1).**
- **Availability:** errors during the runs, plus the vendor's published SLA. **Pending (R1).**

## Streaming estimate (D-2)

The server returns `timings` = `{stt_ms, persona_ms, tts_first_chunk_ms, tts_ms, total_ms}`. The saving
streaming would give after the student stops speaking is estimated as the sum of:

1. the client upload time;
2. the STT time beyond a finalization tail, using Deepgram's forced-end time as the proxy;
3. `tts_ms − tts_first_chunk_ms`, using Deepgram's streamed first chunk as the proxy for Google
   `StreamingSynthesize`.

> **Pending (R1).** The estimate per provider and client goes here.

## Decision

> **Pending (O9).** The selected provider and turn transport, or the owner's recorded PA-2 exception
> (AC3). If PA-2 is missed, the WebSocket and new-edge question goes to the owner with the numbers above.

**CD-1 alternate:** if Google is selected, Deepgram is the CD-1 alternate. If Deepgram is selected,
Google is. **Pending (R1):** the alternate's PA-2 result.

## Terms status of the selected provider (#19)

> **Pending (R1).** Copy the selected provider's row from `provider-zero-retention.md`. Today both rows
> are **Pending**:
> - **Google:** dated evidence for settings 9, 10 and 12, and the ToS §4.3 answer from the Agent
>   Platform support case.
> - **Deepgram:** written terms not yet requested (#101 AC4). Approved for synthetic data only.

## Consequences

- ARCHITECTURE §3, §6 and §10: OQ-01 closes when the owner approves this record (R2).
- The benchmark is removed before any `staging → main` merge (T2). #156 (blocked by #20)
  removes:
  - `cst_session/bench/` (routes, clips, manifest, script), `scripts/make_bench_clips.py`, the bench
    wiring in `main.py` and `PATH_BODY_CAPS` in `api.py`;
  - the client harness in `apps/student/src/bench/`, its flag branch in `(student)/_layout.tsx`, the
    exported `call` in `sessionApi.ts` and, unless #43 keeps it, `react-native-audio-api` and its
    `app.config.ts` plugin (they ship in every native build);
  - `speechBench` in `infra/environments/development.json`, the gateway template block and the
    `SPEECH_BENCH` key in `gateway_config.py` and `infra/accounts/main.tf`, and the bench flags in
    Terraform;
  - the bench log fields (`provider`, stage timings, `chars`) if nothing else uses them, and the clip
    entries in `.github/synthetic-fixtures.allow`.
- #43 sets the maximum turn length. Google sync recognition refuses audio over 60 s.
- `react-native-audio-api` is a new client dependency (D-4).
- The Google gRPC SDK is the escape hatch if streaming is approved (D-1).
- If Deepgram is neither selected nor kept as the CD-1 alternate, the owner revokes its key (T11).
