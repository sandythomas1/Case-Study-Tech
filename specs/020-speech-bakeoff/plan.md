# Plan: Speech provider bake-off and ADR (#20)

> **Phase:** Plan · **Status:** validated (owner decisions D-1 to D-6 settled 2026-12-01, `build-log.md` Phase 3;
> `threat-model.md` folded in, cited as T1–T13 / L1–L4) · **Date:** 2026-12-01 · Spec: `spec.md`
> Where the threat model and an earlier draft differed, the threat model won.

## Summary
Add a Google adapter (Speech-to-Text V2 Chirp 3 sync `recognize` plus Cloud TTS `text:synthesize`) over
REST with the existing `httpx` and ADC token code. It adds no new Python dependency (D-1). Add a
config-only provider factory inside `speech/adapters/` (AC5). Add a dev-only benchmark router that wraps
the signed-state text turn (AD-1): verify, then transcribe, then `Sessions.turn`, then synthesize. Only
`main.py` registers it, behind a flag and a dev-project check (D-3, T2). Benchmark audio is synthetic
only. The clips are TTS-generated once, committed with a SHA-256 manifest, and served by the service.
The route refuses any upload not in the manifest before calling a provider (T3). A dev-only harness
in `apps/student/src/bench/`, outside `src/app/` (T12), uploads them one POST per turn through the
gateway (D-2). It times dispatch → playback start with `react-native-audio-api` (D-4) on a physical
device and on web. Persona TTS is a Chirp 3 HD voice on `us-texttospeech.googleapis.com` against
Deepgram Aura-2 (D-5/D-6). The owner applies the Terraform and runs the live benchmark. The ADR
records the results, the per-stage streaming estimate, the #19 terms status and the CD-1 alternate.

## Owner decisions (settled 2026-12-01, verbatim in `build-log.md`)
- **D-1** "Follow the transport": REST/httpx now. A gRPC SDK only if a streaming path is ever approved.
- **D-2** "POST now, stream if it misses": one POST per turn through API Gateway, which has no
  WebSocket support (issuetracker 176472002). If PA-2 misses, the ADR hands the WebSocket and
  new-edge question to the owner with the streaming estimate below.
- **D-3** A dev-only `/v1/sessions/speech-bench/*` wrapping `Sessions.turn`.
- **D-4** `react-native-audio-api` for in-memory PCM playback.
- **D-5/D-6** "lets test with 1": `us-texttospeech.googleapis.com` and one Chirp 3 HD persona voice,
  against Aura-2 `thalia`. **STOP rule:** if `us-texttospeech` can't serve the chosen Chirp 3 HD
  voice, stop and return to the Lead. Never fall back to the global endpoint.

## Architecture
```
Bench harness (device dev build | bench web export on a Hosting preview channel)
  │ POST /v1/sessions                              existing start, text modality, non-crisis scenario
  │ POST /v1/sessions/speech-bench/clips  {state, index}      untimed → committed synthetic PCM
  │ POST /v1/sessions/speech-bench/turns  {state, provider, audio}   timed
  ▼ HTTPS + Firebase ID token → API Gateway (path emitted only if speechBench is on) → session
session: approved guard → body caps → Sessions.check(state) → manifest SHA-256 → transcribe
         → Sessions.turn(state, transcript) [Agent Platform us, re-sign] → synthesize
  ◄ {transcript, reply, state, remaining_ms, audio(b64 24 kHz), timings}
```
- **Why wrap `Sessions.turn`:** the bench pays the real costs of a voice turn: state verify and
  sign, a growing body, the persona call and the gateway hop. Bench sessions stay
  `modality: "text"`. The signed-state and start contracts are unchanged, and adding `voice` is #43's
  job. The harness never ends a session into grading.
- **Ordering (T4):** add a public `Sessions.check(owner_uid, state)` to `lifecycle.py`. It runs the
  existing `_verify`, time-limit and turn-limit checks and raises the existing rejections. Both bench
  routes call it **before** any manifest lookup or provider call. `Sessions.turn` re-verifies, which
  is cheap. Bench routes also refuse a state whose scenario is `crisis_risk` (T13).
- **Clips (T3, DAT-6).** `services/session/scripts/make_bench_clips.py` (owner-run once,
  owner ADC) synthesizes the 32 fixed non-crisis lines in `cst_session/bench/script.py`. It uses a
  Google Standard voice via `us-texttospeech` at 16 kHz LINEAR16, strips the RIFF header and writes
  `cst_session/bench/clips/NN.pcm` plus `cst_session/bench/manifest.py` (a SHA-256 per index).
  This is about 4 MB, ships in the service image, not the app bundle, and gets a
  `.github/synthetic-fixtures.allow` entry. A unit test checks the manifest matches the files.
  The same run also probes the chosen Chirp 3 HD persona voice on `us-texttospeech`, and a
  failure there is the **STOP** above. `…/clips` returns committed bytes, so it never runs TTS
  (T5-3). `…/turns` hashes the decoded upload and refuses any hash outside the manifest with 422
  `audio_not_synthetic` before any provider call. One deterministic set serves both providers and
  both clients. Trade-off: Google-voiced clips may favour Google STT accuracy (WER), not latency.
  The ADR states it.
- **Measurement protocol** (`apps/student/src/bench/runner.ts`): non-crisis scenarios
  `routine_intake`/`resistant_client` only (T13). One untimed warm-up turn, then ≥ 30 timed turns per
  provider per client. Order alternates (device: Google then Deepgram; web: Deepgram then Google).
  Each reply plays in full, then a 2 s gap. A new session starts when `remaining_ms` < 60 s.
  `t0` = just before `fetch`, `t_resp` = response parsed, and `t1` = the player start call plus
  output latency where exposed. The harness records network type (`expo-network`) and failure
  codes. It reports p50/p95 of `t1 − t0` (nearest-rank), the server stage p50s, `t_resp − t0 −
  total_ms` (network plus gateway), WER against the script, failures, audio seconds in and
  characters out. Results hold numbers and codes only (T6-4, L3). End of speech = the student's
  stop action, and a client VAD would add its trailing-silence window. The ADR says so.
- **Streaming estimate (D-2).** `timings` = `{stt_ms, persona_ms, tts_first_chunk_ms, tts_ms,
  total_ms}`. The ADR estimates the post-speech saving of streaming as client upload time + (STT
  time beyond a finalization tail, using Deepgram's forced-end time as the proxy) + (`tts_ms −
  tts_first_chunk_ms`, using Deepgram's streamed first chunk as the proxy for Google
  `StreamingSynthesize`).
- **Provider selection (AC5).** `speech/adapters/factory.py` owns `SpeechSettings`
  (`env_prefix="CST_SPEECH_"`, `hide_input_in_errors`). Fields: `provider` (unset = none),
  `bench_providers`, `google_voice`, `deepgram_voice`, and the `CST_DEEPGRAM_API_KEY` SecretStr,
  required only when Deepgram is enabled. It also owns `build_speech_providers(settings) ->
  Mapping[str, SpeechProvider]` with lazy vendor imports. `main.py` calls it once. A swap is an env
  change, and a new vendor touches only `adapters/`. A test checks that no vendor name or module
  appears outside `adapters/`.

## Google adapter (D-1)
- **Files:** `adapters/google.py` (settings, request builders, parsing, error mapping and a
  `GoogleTransport` Protocol `post_json(url, body) -> (status, bytes)`) and
  `adapters/google_transport.py` (`httpx.AsyncClient`, connection reuse, a response size cap and a
  `TokenSource` seam). Move `TokenSource`/`AdcTokenSource` from `persona/agent_platform.py` to
  `cst_session/gcp_auth.py`.
- **Pinned hosts (T9):** a closed host map `{"us": "https://us-speech.googleapis.com"}` and the TTS
  host `https://us-texttospeech.googleapis.com`. Settings refuse any other location (`global`
  included), and startup fails, mirroring `endpoint_url` in the persona adapter. No URL comes from
  input (T11). TLS verification stays at its default.
- **STT:** `POST {host}/v2/projects/{p}/locations/us/recognizers/_:recognize` with `model: "chirp_3"`,
  `languageCodes: ["en-US"]` and `explicitDecodingConfig` LINEAR16/16000/1, so no resampling. Audio is
  base64 `content`. The adapter buffers the stream, makes one call and yields one final event (zero
  partials is allowed). A URL builder is the only way to make a URL, and a test checks no
  `batchRecognize` or `operations` path can be built (setting 10, T9). Sync limit: past 60 s the
  adapter raises `UnsupportedAudioError`. Bench clips are ≤ 20 s for both providers, and the max
  turn length goes to #43.
- **TTS:** `POST {tts_host}/v1/text:synthesize`. `voice.name` must match
  `^en-US-(Chirp3-HD-[A-Za-z]+|Standard-[A-Z])$`, and the body never has a `modelName`, so Gemini-TTS
  is unreachable (setting 11). `audioConfig` is LINEAR16 at `sampleRateHertz: 24000`. The adapter
  strictly parses the RIFF/`fmt `/`data` header (PCM, mono, 16-bit, 24 000 Hz, or
  `ProviderUnavailableError`) and yields `data` in 100 ms chunks. Persona reply length is already
  bounded by `valid_turn_text` (T5-3).
- **Errors (T6-5, L1):** fixed messages. Vendor bodies are never read on failure. `httpx` errors are
  raised `from None` as `ProviderTimeoutError`/`ProviderUnavailableError`. The token goes only in the
  `Authorization` header and is excluded from `repr`.

## Stack & Dependencies
- Python 3.12 / FastAPI. No new Python dependency (D-1, T10 not triggered). Expo client.
- **New client dependency:** `react-native-audio-api` (D-4) plus its Expo config plugin, owner
  approved. Use Web Audio on web, the same API. The lockfile is committed, and `npm audit`/Dependabot
  stay green. A spike task proves 24 kHz s16le plays from memory in a dev build before the
  harness depends on it. It adds no capture, so no microphone permission (T3-1).

## Deployment Target
- **Cloud:** the GCP development project `casestudy-tech-dev-2e03d0` only (AD-5), synthetic data only.
  Cloud Run `session` (`us-central1`). Speech V2 and TTS run in `us` (the §6 exception, amended by
  this feature).
- **IaC/CI:** Terraform `infra/session-grading` (the owner applies). The gateway template is
  rendered by `scripts/ci/deploy/gateway_config.py` and rolled by the deploy workflow on the
  owner's `staging` merge (#105). Skill: `gcp_architecture.md`.

## Terraform delta, `infra/session-grading/main.tf` (T5, T7, T8, T9)
- `local.services` += `speech.googleapis.com`, `texttospeech.googleapis.com`. `local.speech` =
  `{location = "us", stt_host = "us-speech.googleapis.com", tts_host = "us-texttospeech.googleapis.com"}`,
  passed to Cloud Run env as `CST_SPEECH_LOCATION` etc. The adapter still refuses anything else.
- Custom role `cstSpeechRecognize` = `["speech.recognizers.recognize"]` (implicit `_` recognizer),
  bound to `cst-session` only. No `roles/speech.*` role and no recognizer CRUD. TTS has no data-plane
  permission to grant. The live smoke test confirms `cst-session` can synthesize with no role, and
  the README IAM table records that any project identity could.
- Deepgram secret (T7): `import { to = google_secret_manager_secret.deepgram_api_key, id =
  "projects/${var.project_id}/secrets/deepgram-api-key" }` and the resource with replication
  matching `gcloud secrets describe` and `lifecycle { prevent_destroy = true }`. No
  `google_secret_manager_secret_version` and no secret data. An authoritative
  `google_secret_manager_secret_iam_binding` gives `secretAccessor` = `[cst-session]`.
  `var.inject_deepgram_api_key` (default `false`) gates the `CST_DEEPGRAM_API_KEY` `secret_key_ref`,
  like `inject_state_signing_key`.
- Bench (T2): `var.speech_bench_enabled` (default `false`) sets `CST_SPEECH_BENCH=enabled` and
  `CST_SPEECH_BENCH_PROVIDERS`. A `validation`/`precondition` refuses `true` unless `project_id ==
  "casestudy-tech-dev-2e03d0"`. `CST_SPEECH_PROVIDER` stays unset until the ADR is approved.
- Audit logs (T6-2): no `google_project_iam_audit_config` for the speech or TTS services or
  `allServices`. tftest asserts none exists.
- Quota (T5-6): a `google_service_usage_consumer_quota_override` for the Speech V2 recognize
  requests-per-minute, **only if** the metric and limit names are verified in the Service Usage
  API. Otherwise the owner sets the quota in the console and records it. The billing budget alert
  is owner-only (billing IAM).
- tftest: bench and key injection off by default, the bench refused outside dev, speech hosts and
  location pinned, the accessor is only `cst-session`, the role has exactly one permission, no audit
  config, and no secret version resource.
- **Who applies:** the owner, after `gcloud secrets describe`. The plan must read "1 to import,
  0 to destroy, 0 to replace" (T7). Agents run only `fmt -check`, `validate` and offline
  `terraform test`.

## API Contract (dev-only, D-3, T2, T4, T5)
- **Registration (T2):** `api.py` stays env-free and `create_app` keeps its four parameters.
  `main.py` reads `SpeechSettings`. If `bench == "enabled"` and `project_id` isn't the dev project,
  startup fails with a fixed message. Otherwise `app.include_router(bench_router(sessions,
  providers, guard=app.state.approval_guard))`. With the flag off the routes don't exist.
  `tests/test_session_access.py` adds both routes to `PROTECTED` when on and asserts they're absent
  when off.
- **Caps (T5):** strict `_Body` (extra forbid). `RequestLimits` takes a per-path cap map in code:
  2 MiB for `/v1/sessions/speech-bench/turns`, 1 MiB everywhere else. Audio is raw 16 kHz s16le
  only, with no container decode (T5-2). It must be non-empty, whole samples and ≤ 20 s (640 000
  bytes, under T5-1's 30 s). Provider calls have deadlines (STT 10 s, TTS 10 s). Gateway
  `deadline: 30.0` is above the client's 25 s timeout and below Cloud Run's 180 s (T5-5).
- `POST /v1/sessions/speech-bench/clips` takes `{state, index: 0–31}` and returns `{audio: b64,
  words: int}`.
- `POST /v1/sessions/speech-bench/turns` takes `{state, provider: Literal[bench_providers], audio:
  b64}` and returns `{transcript, reply, state, remaining_ms, audio: b64 24 kHz, timings}`.
- **Errors (L1):** the existing fixed envelope. New: `invalid_audio` 422, `audio_not_synthetic` 422,
  `provider_not_enabled` 422, `speech_unavailable` 503, `speech_timeout` 504. Nothing is signed on
  failure.
- **Gateway (T2-2):** `infra/gateway.yaml.template` emits both paths (OPTIONS, JWT, session backend)
  only under `%{ if SPEECH_BENCH ~}`, default off. `gateway_config.py` reads
  `speechBench` from `infra/environments/development.json` (`true` in PR-A, removed in PR-B). Its
  tests cover on and off.
- **Web origin (L2):** no localhost origin. The owner deploys a bench web export
  (`EXPO_PUBLIC_SPEECH_BENCH=1`) to a Firebase Hosting **preview channel** with an expiry, and adds
  that exact HTTPS origin to `allowed_origins` for the run only.

## Security & Privacy (threat-model mitigations by ID)
- **T1:** the harness calls only the gateway. `scripts/ci/check_client_vendor_free.py` (with tests)
  fails on `deepgram.com`, `speech.googleapis`, `texttospeech` or `EXPO_PUBLIC_*KEY` in
  `apps/student/src` and the built `dist/web`. gitleaks stays green.
- **T2:** flag plus dev-project startup check, gateway conditional and route-walk test as above.
  A follow-up Issue removes the routes, clips and harness before any `staging → main` merge.
- **T3:** manifest gate before the provider call. No capture path: a jest test asserts no
  microphone permission in `app.json`/`app.config.ts` and no `getUserMedia`, `expo-av`/`expo-audio`
  recording or `react-native-audio-api` recorder use under `src/`.
- **T4:** the approved guard and `Sessions.check` on both routes before speech. POST only, no WebSocket.
- **T5:** caps, raw PCM only, no client text synthesized, the signed-state time limit, deadlines,
  quota override (verified or console), the owner's budget alert and Deepgram key cap/expiry.
- **T6:** `main.py` silences `google`, `google.auth`, `urllib3` and `grpc` with unregistered loggers
  (the `websockets` pattern). Startup refuses `GOOGLE_SDK_PYTHON_LOGGING_SCOPE`, `GRPC_TRACE` and
  `GRPC_VERBOSITY`. `google.py`, `google_transport.py` and `bench/*` join `CONTENT_HANDLING_MODULES`.
  The "no key/transcript/synthesis text in any log record" test is extended to the Google transport
  and the bench routes. The harness has no `console.*` of content (lint rule plus a test).
- **T7–T9:** Terraform section. **T10:** not triggered (no SDK), and QA confirms `uv.lock` is
  unchanged. **T11:** QA audit, plus the owner scopes, expires and caps the Deepgram key.
- **T12:** the harness lives in `src/bench/`. It is mounted from the student layout only through
  `if (process.env.EXPO_PUBLIC_SPEECH_BENCH === '1') require('../bench/BenchScreen')`, and
  nothing goes under `src/app/`. A test runs `export:web` without the flag and asserts `dist/` has
  no bench marker or route. Results are never written to device storage.
- **T13:** non-crisis scripts and scenarios only. The server refuses `crisis_risk` states on bench routes.

## Observability
`log_event("speech_bench_turn", provider, stt_ms, persona_ms, tts_first_chunk_ms, tts_ms,
audio_ms, chars)` and `log_error("speech_bench_failed", …, code=…)` go through `content_free_log`,
with the new fields added to its allow-list. No text, audio, UID or hash is logged.

## Testing Strategy
- **AC1:** `test_google_contract.py` (on `tests/google_fakes.py`) and the existing
  `test_deepgram_contract.py`. `test_google_speech.py` covers request shapes, host pins and `global`
  refusal, no batch path, the voice allow-list, no `modelName`, RIFF edge cases, the 60 s cap and
  fixed messages. `test_google_transport.py` covers `httpx.MockTransport` timeouts, and the token and
  content absent from logs and `repr`. `tests/live/test_live_speech.py` (`-m live`, owner).
- **AC5:** `test_speech_provider_selection.py` (env-only selection, unknown names refused, key
  required only for Deepgram, no vendor names outside `adapters/`). The import boundary stays green.
- **AC2 harness correctness:** `test_speech_bench_api.py` (T2 absent-when-off and the startup failure
  outside dev; T4 auth and state before speech; T3 manifest refusal before the provider; T5 caps;
  T13 crisis refusal; error codes; signing only on success; content-free logs) and the manifest/file
  test. Jest covers percentiles, WER, runner ordering, warm-up exclusion, failure counting, rollover,
  T3 no-capture, T12 export and the T1 script tests.
- **AC2–AC4, AC6:** the owner's live runs, then the ADR, then approval. Evidence goes in the PRs and on #20.

## ADR outline: `docs/decisions/speech-provider.md`
1. Status and owner approval (date, verbatim quote) for AC6.
2. Context: OQ-01, PA-2, RC-16, CD-1, IR-3. Candidates: Google (Chirp 3 + the named Chirp 3 HD voice
   via `us-texttospeech`) and Deepgram (Flux + Aura-2 `thalia`). Azure is parked and OpenAI dropped.
3. Method: routes, one-POST transport, clips with their manifest and bias, clients (device and OS,
   browser, preview channel), network, dates, pacing, warm-up, order, cold starts (`min_instances=0`).
4. Results, one row per provider × client: n, p50, p95, stage p50s, network share, failures, WER,
   quality (1–5, owner), cost per 10-minute session (units × dated price page), availability (run
   errors plus SLA). Aggregates only (L3).
5. Streaming estimate per stage (D-2). Decision on provider and transport (closes OQ-01), or the
   owner's PA-2 exception (AC3). If PA-2 misses, the WebSocket and new-edge question goes to the
   owner with these numbers.
6. #19 terms status of the selected provider (AC4). Google: settings 9/10/12 evidence and the §4.3
   answer. Deepgram: written terms Pending.
7. The CD-1 alternate and its PA-2 result (AC4).
8. Consequences: ARCHITECTURE §3/§6/§10, bench removal (T2), the #43 max turn length, the playback
   dependency, the gRPC SDK as the streaming escape hatch (D-1).

## Owner-only vs agent-buildable
- **Agents (offline with fakes):** adapter, factory, bench routes, the clip generator script (not its
  run), gateway template and config, Terraform and tftest, harness and players, CI checks, docs, ADR.
- **Owner:** see the ordered steps in `tasks.md` (O1–O9).
- **PRs `Refs #20`:** PR-A (code, infra, clips and manifest, docs amendments, ADR skeleton) deploys
  before measuring. PR-B (results, decision, `CST_SPEECH_PROVIDER`, `speechBench` off) closes the
  Issue after approval.

## Risks & Trade-offs
- **Risk:** Google sync STT plus full TTS misses PA-2 → **Mitigation:** the stage timings and the
  streaming estimate go to the owner (D-2), and CD-1 swaps to Deepgram.
- **Risk:** `us-texttospeech` lacks the Chirp 3 HD voice → **Mitigation:** the clip generator probes it
  first, and it's a STOP to the Lead, never global.
- **Risk:** the secret import replaces the key → **Mitigation:** describe first, `prevent_destroy`,
  and the plan must read 0 destroy and 0 replace (T7).
- **Risk:** about 4 MB of synthetic PCM in git needs an owner-reviewed fixtures allowlist entry
  (`.github/`) → **Accepted:** it's the price of the T3 manifest. The clips go in the image, not the app.
- **Risk:** the PCM reply (48 KB/s) dominates p95 on cellular → **Mitigation:** the ADR records the
  network share, and compression or streaming are #43 levers.
- **Risk:** the bench code reaches `main` → **Mitigation:** T2 flag, dev check, gateway conditional
  and the follow-up removal before `staging → main`.
- **Trade-off:** honest client numbers with no new server dependency and no edge change, at the cost
  of partials and streamed audio, which the gateway can't carry today.

## Skills Consulted
`system_design.md`, `gcp_architecture.md`, and the lessons index (streaming partial output, the
`websockets` logger, total deadlines).
