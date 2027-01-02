# Speech provider and turn transport

**Status:** Accepted, 2026-12-06, #20. Proposed 2026-12-01. It settles OQ-01 (ARCHITECTURE §10):
Google speech, one request per turn, for the MVP. `CST_SPEECH_PROVIDER=google` is set in
`infra/session-grading` for the owner to apply. Real session content still waits for the Google terms
rows (#19, #115). Until then, development uses synthetic audio and scripted text only (PA-3, POLICY DAT-6).

**Rules this record applies:** settles OQ-01 · RC-05, RC-16 · RISK-02 · POLICY DAT-4, DAT-5, DAT-6 ·
plan PA-2, PA-3, IR-3, CD-1.

**Evidence:** `specs/020-speech-bakeoff/` (`plan.md`, `threat-model.md`, and `build-log.md` Phase 3, which
has the owner's answers verbatim). The live results will be posted on #20 as numbers and codes only.

## Approval

Approved by the owner on 2026-12-06, after the O7 web run. The Lead copied these quotes to #20 (AC6).

| Question | Owner's answer |
|---|---|
| MVP scope and provider | "Just for the sake of my MVP and for my class project to hit the class requirement, would it just maybe be a little bit more viable to go for the first two scenarios and add the crisis risk later outside of an MVP version? Because if that's the case then we can just use only the Google model for now." |
| Deepgram | "Drop it, keep the code (Recommended)" |
| Device measurement (IR-3) | "Web now, phone later (Recommended)". #20 closes on the web numbers, and #177 measures Google on a device from 2026-12-14. |
| Latency (PA-2) | "Accept for MVP (Recommended)". It's a recorded PA-2 exception for the MVP and class demo, and #178 designs streaming before any real-student release. |
| Voice quality | "Both 4" |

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
    default is `en-US-Chirp3-HD-Aoede` (set by `CST_SPEECH_GOOGLE_VOICE`). The O3 STOP probe (owner,
    2026-12-04) confirmed that `us-texttospeech.googleapis.com` serves Chirp 3 HD, so there's no
    `global` fallback.
  - **Deepgram (#101, `speech-deepgram.md`):** Flux STT and Aura-2 TTS, voice `thalia`.
  - Not compared: Azure (#102), parked by owner decision 2026-12-01, and OpenAI, dropped by owner
    decision 2026-11-22.

## Owner decisions already made

All five were settled on 2026-12-01 and are quoted verbatim from `build-log.md` Phase 3.

| ID | Question | Owner's answer | What it means |
|---|---|---|---|
| D-1 | Google client: REST or SDK | "Follow the transport (Recommended)" | REST over the existing `httpx` and ADC token code now, with no new Python dependency. The Google gRPC SDK is used only if a streaming path is ever approved. |
| D-2 | Turn transport | "POST now, stream if it misses (Recommended)" | One POST per turn through API Gateway. Streaming is not measured. This record estimates its saving from the per-stage timings (see "Streaming estimate"). If PA-2 is missed, the owner decides on a WebSocket path and a new edge, because API Gateway can't carry WebSockets (Google issuetracker 176472002). *Out of date since October 2026: a gateway created for streaming can, in preview (`voice-latency.md`).* |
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
  preview channel. **Web (2026-12-06):** Chrome 158.0.8127.108 on Windows 11, owner's home network
(the browser reports the network type as `unknown`). **Device:** not run, by the IR-3 exception above;
#177 runs Google on a device from 2026-12-14.
- **Protocol:** scenarios `routine_intake` and `resistant_client` only. One untimed warm-up turn, then
  at least 30 timed turns per provider per client. Order alternates: device runs Google then Deepgram,
  web runs Deepgram then Google. Each reply plays in full, then a 2 s gap. A new session starts when
  less than 60 s remain.
- **What is timed:** `t0` just before the request, `t_resp` when the response is parsed, and `t1` when
  playback starts, plus output latency where the platform exposes it. Latency is `t1 − t0`, reported as
  nearest-rank p50 and p95. Network plus gateway share is `t_resp − t0 − total_ms`.
- **End of speech:** the student's stop action. A client voice-activity detector would add its
  trailing-silence window on top.
- **Cold starts:** the session service runs with `min_instances=0`. Each provider block starts with one
  untimed warm-up turn, which absorbs a cold start. Any later cold start stays in the timed turns and
  is not removed. On web the slowest turns were Google 11.1 s (p95 7.4 s) and Deepgram 14.7 s, its first
  timed turn (p95 13.8 s). Either may include a cold start.

## Results

Web rows from the O7 web run, 2026-12-06 (`specs/020-speech-bakeoff/build-log.md`). Aggregates only:
no transcripts, no audio and no per-turn content. The cost and availability columns are filled in below the table.

| Provider | Client | n | p50 (s) | p95 (s) | STT p50 (ms) | Persona p50 (ms) | TTS first chunk p50 (ms) | TTS p50 (ms) | Network share | Failures | WER | Quality (1–5, owner) | Cost per 10-min session | Availability |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Google | Device | Not run: IR-3 exception, measured in #177 | | | | | | | | | | | | |
| Google | Web | 30 | 5.75 | 7.42 | 604 | 3220 | 1263 | 1263 | p50 357 ms | 0 | 0.0028 | 4 | $0.20 | 0 failures; 99.9% SLA |
| Deepgram | Device | Not run: dropped 2026-12-06 | | | | | | | | | | | | |
| Deepgram | Web | 30 | 9.85 | 13.79 | 3040 | 3237 | 231 | 3025 | p50 432 ms | 0 | 0.0028 | 4 | $0.14 | 0 failures; no SLA on pay as you go |

- **Cost:** measured audio seconds in and characters out, multiplied by the unit prices below (pages read
  2026-12-06). The web run's units, scaled from each provider's block (Google 525 s, Deepgram 682 s) to
  10 minutes at bench pace:

  | Provider | Audio in per 10 min | Characters out per 10 min | STT | TTS | Total per 10-min session |
  |---|---|---|---|---|---|
  | Google | 118.5 s | 5,552 | $0.032 | $0.167 | **$0.20** (TTS is free for the first 1M characters a month, about 180 such sessions) |
  | Deepgram | 91.2 s | 4,263 | $0.010 | $0.128 | **$0.14** |

  Deepgram's block was slower, so fewer turns fit in 10 minutes. A real session has longer student
  turns and thinking time, so these are upper-pace figures.

  | Service (as the adapter calls it) | List price, first tier | Billing unit | Page (read 2026-12-06) |
  |---|---|---|---|
  | Google Speech-to-Text V2, Chirp 3, sync `recognize` | $0.016 per minute (standard models, 0–500k min/month) | Audio processed, per second | https://cloud.google.com/speech-to-text/pricing |
  | Google Text-to-Speech, Chirp 3 HD | $30 per 1M characters (the first 1M characters a month are free) | Input characters | https://cloud.google.com/text-to-speech/pricing |
  | Deepgram Flux STT, English (`/v2/listen`) | $0.0065 per minute, pay as you go | Audio streamed | https://deepgram.com/pricing |
  | Deepgram Aura-2 TTS (`/v1/speak`) | $0.030 per 1,000 characters, pay as you go | Input characters | https://deepgram.com/pricing |

  Per 1,000 reply characters, that's $0.030 for Google (once past the free tier) and $0.030 for Deepgram, so TTS
  costs the same. STT differs by about 2.5×. The 10-minute cap (owner decision, 2026-12-03, #27) bounds both.
- **Availability:** 0 failures in 60 timed web turns (30 per provider), plus the published SLAs:
  - **Google:** Speech-to-Text and Text-to-Speech each commit to ≥ 99.9% monthly uptime, with credits
    from 10%, capped at 50%. Read 2026-12-06: https://cloud.google.com/speech-to-text/sla,
    https://cloud.google.com/text-to-speech/sla.
  - **Deepgram:** no uptime commitment published for pay as you go. Deepgram's own pages cite
    99.9% and 99.99% for Dedicated/Enterprise, and only a written enterprise agreement binds.
    That ties to the #101 AC4 terms request.

## Streaming estimate (D-2)

The server returns `timings` = `{stt_ms, persona_ms, tts_first_chunk_ms, tts_ms, total_ms}`. The saving
streaming would give after the student stops speaking is estimated as the sum of:

1. the client upload time;
2. the STT time beyond a finalization tail, using Deepgram's forced-end time as the proxy;
3. `tts_ms − tts_first_chunk_ms`, using Deepgram's streamed first chunk as the proxy for Google
   `StreamingSynthesize`.

Web, from the p50 stage timings. These are estimates, not measurements:

| Provider | Measured p50 | Upload (≤ network share) | STT beyond a finalization tail | TTS after the first chunk | Estimated streamed p50 |
|---|---|---|---|---|---|
| Google | 5.75 s | ≤ 0.36 s | ≤ 0.60 s (all of STT) | ≈ 1.03 s (1,263 − 231 ms, Deepgram's first chunk as the proxy) | ≈ 3.8–4.7 s |
| Deepgram | 9.85 s | ≤ 0.43 s | ≤ 3.04 s | 2.79 s (3,025 − 231 ms) | ≈ 3.6–4.6 s |

Both converge near 4 s because the persona turn takes about 3.2 s at p50 for either provider. Speech
streaming alone can't reach PA-2's 2.0 s. The persona's output would also have to stream into
text-to-speech. #178 takes this up.

## Decision

**Owner direction, 2026-12-06 (after the O7 web run):** Google for the MVP, and Deepgram dropped.
The owner's words were "then we can just use only the Google model for now" and "Drop it, keep the
code (Recommended)". The MVP ships without `crisis_risk` (plan CD-6). The owner rated both voices 4.
The Deepgram adapter stays in the code behind the #64 interface, so it could return later. Self-hosted
open models (for example Parakeet and Kokoro on a Cloud Run GPU) were considered as a path for
the crisis scenario. They were left out of the MVP on cost: a warm L4 GPU costs about $490 a month for
the GPU alone.

- **Provider:** Google (Speech-to-Text V2 Chirp 3 sync `recognize`, Text-to-Speech Chirp 3 HD
  `en-US-Chirp3-HD-Aoede`, both on the `us` endpoints), for all MVP scenarios.
- **Transport:** one POST per turn through API Gateway (D-2). **Changed by the owner on 2027-01-01** (#178,
  "Overlap and stream"): the conduct check and the persona run together on spoken turns (built in #287), and the
  reply will stream back as server-sent events through a second, streaming gateway (not built yet). See
  `voice-latency.md`.
- **PA-2:** missed on web (p50 5.75 s, p95 7.42 s). It's accepted for the MVP and class demo as a
  recorded owner exception (AC3). #178 designs streaming and a new edge before any real-student release. *Done 2027-01-01: `voice-latency.md`. The
  target itself is decided after #289 measures it.*
- **IR-3:** web only for now, by owner exception. Device numbers come from #177 (Google only: cancel
  the run when the Deepgram block starts; a cancel keeps what was measured).

**CD-1 alternate:** none for the MVP. Deepgram is not kept as the alternate, so a Google speech terms
gap at the release gate holds the release (CD-1). Per T11, the owner revokes the Deepgram key at O8.

## Terms status of the selected provider (#19)

Copied from `provider-zero-retention.md` on 2026-12-06. Google Speech-to-Text V2 Chirp 3 and
Text-to-Speech Chirp 3 HD are both **Pending**: dated evidence for settings 9, 10 and 12, and the
ToS §4.3 answer from the Agent Platform support case. They're approved for synthetic-data benchmarking
only, and no session content goes to them until #115 turns the rows Confirmed. With no CD-1 alternate, a
gap here holds the release.

## Consequences

- **Live voice in development (#219, owner, 2026-12-13).** "Dev + test accounts only (Recommended)":
  `POST /v1/sessions/voice-turns` runs only in the development project, for test accounts speaking
  scripted, made-up lines, until #115 confirms the Google terms rows. It narrows D-4's "no microphone
  capture" and the #20 T3 "no capture" guard to one file, `apps/student/src/voice/liveVoice.ts`.
- **Conduct on spoken turns (#219, owner, 2026-12-13).** "Warn only on voice (Recommended)": the route
  can't yet tell when recognition was unsure (SAF-3), so a would-be immediate SAF-1 ending on a spoken
  turn becomes the session's one warning, and a later offence ends it as usual
  (`conduct/policy.decide(spoken=True)`). Revisit with the #43 S6 confidence flag.
- ARCHITECTURE §3, §6 and §10: OQ-01 closes when the owner approves this record (R2).
- The benchmark is removed before any `staging → main` merge (T2). #156 (blocked by #20)
  removes:
  - `cst_session/bench/` (routes, clips, manifest, script), `scripts/make_bench_clips.py`, the bench
    wiring in `main.py` and the bench entry in `PATH_BODY_CAPS` in `api.py` (keep the
    `/v1/sessions/voice-turns` entry: #219 needs its 2 MiB cap);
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
- The Google gRPC SDK is the escape hatch if streaming is approved (D-1). The approved design doesn't need it: speech
  stays on REST, one short call per sentence.
- If Deepgram is neither selected nor kept as the CD-1 alternate, the owner revokes its key (T11).
