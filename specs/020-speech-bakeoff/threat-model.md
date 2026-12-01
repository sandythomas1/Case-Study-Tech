# Threat model: 020 speech bake-off (#20)

Mode: design-time threat model · Author: security-reviewer · Date: 2026-12-01 · Base: origin/dev (f548cba).
Inputs: spec.md, build-log.md, ARCHITECTURE §4–§8, POLICY DAT-1..7 / ACC-7,9 / AGT-6,
`decisions/provider-zero-retention.md`, `decisions/speech-deepgram.md`, `infra/session-grading/main.tf`,
`infra/gateway.yaml.template`, `cst_session/{api,main,content_free_log}.py`, `cst_session/speech/**`,
`tests/test_session_access.py`, `tests/test_speech_import_boundary.py`. The plan is being written in
parallel, so this models the likely shapes: (a) a dev-only voice-turn route, (b) Terraform for APIs, IAM and
the secret import, (c) a Google client dependency, (d) a client benchmark harness.

## Assets

A1 Provider credentials: `deepgram-api-key` (Secret Manager, accessor `cst-session` only, verified
2026-12-01) and the `cst-session` workload identity (ADC). A2 Audio, transcripts and persona text in transit
(synthetic by rule, but handled as session content so #43 inherits safe code). A3 The billing account and
the Deepgram balance (cost abuse). A4 The production boundary: the route and key must never serve real
students. A5 Data residency (`us` / `us-central1`) and the zero-retention settings (9–13).

## Trust boundaries and entry points

- Device or browser (untrusted) → API Gateway (JWT check) → `session` Cloud Run (re-verifies the token,
  `approved` guard). New entry point: the voice-turn route with an audio body or stream.
- `session` → Google Speech V2 (`us`), Cloud TTS, Agent Platform (`us`): Google-internal, ADC.
- `session` → `api.deepgram.com:443` (WSS + HTTPS): cross-cloud egress over the public internet, API key auth.
- Terraform runner (owner) → project IAM, Service Usage and Secret Manager. Deploy path: owner's merge to
  `staging` deploys to dev, and `main` deploys to production (ARCHITECTURE §9).

## Facts verified in code

- `RequestLimits` skips any scope that isn't `http` (`api.py:141`). WebSocket scopes get no body cap and no
  query-string refusal. Starlette `CORSMiddleware` checks Origin only on `http`. `ContentFreeErrors` does cover
  websockets (1011 close).
- The route-walk test fails on a new HTTP or WebSocket route without `approved`, and on a `Mount`.
  `test_t2_no_setting_turns_the_gate_off` pins `create_app`'s parameters and forbids `environ` in `api.py`,
  so a dev-only switch has to live in `main.py` composition, not in `api.py`.
- `main.py` quiets `httpx`/`httpcore` only. No `google.*` or gRPC logger is silenced yet.
- No budget, quota override or Data Access audit config exists in `infra/`. Speech data logging (setting 9)
  is **not applied** per the zero-retention record.

## Threats (STRIDE · likelihood × impact). B = must be designed in before code; A = verify at audit

**T1 CRITICAL (B): A vendor key or a direct vendor call in the client (I, E).** A streaming benchmark
"from the device" makes it tempting to call Deepgram or Google directly from `apps/student`, with the key in
an `EXPO_PUBLIC_*` variable or `eas.json`. That key ships in the public Firebase Hosting web export.
Mitigation: the harness calls only the gateway (RC-06, ARCH §5). No vendor host, SDK or key appears in
`apps/student`. Add a test or CI grep that fails on `deepgram.com`, `speech.googleapis`, `texttospeech` or
`EXPO_PUBLIC_*KEY` in `src/` and in the web `dist/`, and gitleaks stays green.

**T2 HIGH (B): The bake-off route reaches production or outlives the bake-off (E, D).** Code merged to `dev`
flows to `staging` and then `main`. Mitigations: (1) register the route only in `main.py` composition, behind
an explicit setting (such as `CST_SPEECH_BAKEOFF=enabled`) that also requires
`project_id == casestudy-tech-dev-2e03d0`, and fail startup when the flag is set in any other project.
(2) Emit the gateway path only under a template conditional that is off by default (like `SESSION_SERVICE_URL`).
(3) Update the route-walk test deliberately: the bake-off route is in `PROTECTED` and is absent when the flag
is off. (4) A tracked follow-up removes the route and harness before any `staging → main` merge.
`create_app` keeps its four parameters.

**T3 HIGH (B): Real audio reaches Google or Deepgram (I; DAT-6, PA-3; Deepgram is Pending, synthetic-only).**
Someone could speak into the mic, or a teammate could record the script. A real voice is biometric personal
data. Mitigations: enforce this, don't just document it. (1) The harness has no capture path: no microphone
permission in `app.json`/`app.config.ts`, no `expo-av`/`expo-audio` recording API, and no `getUserMedia`,
with a test that asserts this. (2) Commit TTS-generated PCM fixtures with a SHA-256 manifest. The server route
rejects any audio whose hash (or per-chunk hash, if streamed) isn't in the manifest, **before** the provider
call. (3) The route is enabled only in the dev project (T2), and its callers are approved test accounts (ACC-9).

**T4 HIGH (B): Auth bypass or weak auth on the new route (S, E).** Mitigations: the route depends on
`approved`, so it gets the same flow-2 check (re-verified forwarded token, revocation, deletion marker,
approval read on every request, failing closed). If it runs a persona turn, it also needs the signed-state
checks (owner UID, time limit) before any speech call. Prefer **one POST per turn through API Gateway**. A
WebSocket would bypass `RequestLimits` and CORS (verified above). A browser can't set `Authorization` on a
WebSocket, so the token would ride in the query string, where Cloud Run request logs record it (DAT-7).
API Gateway is also believed not to proxy WebSockets [SUSPECTED, verify], which would force direct Cloud
Run exposure and break ARCH §8 ("never expose a service except through the gateway"). Streaming therefore
needs an owner decision (L2/L3), not a design default. If chosen anyway: auth in the first frame or a
subprotocol, never in the URL; an Origin allow-list; frame and total-byte caps; an idle timeout.

**T5 HIGH (B): Cost and abuse (D; A3).** An approved account or a stolen token could loop long audio and
drain Speech/TTS billing and the Deepgram balance. The route could also become a free transcription, TTS or
LLM proxy. Mitigations: (1) Cap duration by sample count: ≤ 30 s of 16 kHz s16le (≤ 960 000 bytes) per turn.
Keep the 1 MiB body cap, and raise it only per route. (2) Accept raw PCM only (the interface contract), with
no container decode and no ffmpeg. (3) Never synthesize client-supplied text, only the server's persona
reply, with a max length. (4) Bound turns with the signed-state time limit or a per-UID turn counter.
(5) Timeouts on every provider call, plus a gateway `deadline` below the Cloud Run timeout. (6) A Speech API
quota override in Terraform [SUSPECTED metric names] and a billing budget alert (owner, billing IAM).
(7) Cap the Deepgram key's balance and set it to expire (T12).

**T6 HIGH (B design, A verify): Audio or text in logs (I; RC-03, DAT-7, IR-5).** New sinks:
(1) `google-api-core` client debug logging logs request and response payloads when
`GOOGLE_SDK_PYTHON_LOGGING_SCOPE` is set, and gRPC tracing does the same with `GRPC_TRACE`/`GRPC_VERBOSITY`.
Silence the `google`/`grpc` loggers the way `websockets` is silenced (outside the registry), and have startup
refuse those env vars. (2) Cloud Audit Data Access logs on `speech.googleapis.com` or
`texttospeech.googleapis.com` may record request fields such as TTS input text [SUSPECTED]. Keep DATA_READ and
DATA_WRITE off for both, and add no `allServices` audit config. (3) Query strings and WebSocket URLs (T4).
(4) The harness must not `console.log` transcripts, replies or audio. Its results file holds timings and
codes only. (5) Adapter errors stay fixed strings. Wrap google exceptions `from None` or rely on
`ContentFreeErrors`, and never put `str(exc)` in an error or log. Extend `CONTENT_HANDLING_MODULES` and the
"no key, transcript or synthesis text in any log record" test to the Google adapter.

**T7 HIGH (B): The secret import destroys or exposes the Deepgram key (T, I, D; A1).** If the import config
doesn't match the console-created secret exactly (for example its replication), Terraform plans a
**replace**, which deletes the secret and its versions. Mitigations: `import` only the
`google_secret_manager_secret`, with `lifecycle { prevent_destroy = true }`. The owner checks the plan shows
"1 to import, 0 to destroy, 0 to replace". Add no `google_secret_manager_secret_version`/`secret_data`, so the
value never enters config or state. Use an authoritative `secret_iam_binding` for `secretAccessor` =
`[cst-session]` only. Inject the key behind a default-false flag, like `inject_state_signing_key`, and read it
as a `SecretStr` with `hide_input_in_errors`.

**T8 MEDIUM (B): Over-broad Speech/TTS IAM (E).** Mitigations: a custom role (such as `cstSpeechRecognize`)
holding `speech.recognizers.recognize` only. No `roles/speech.editor`/`admin`, no `roles/editor`, and no
recognizer create, update or delete at runtime: use the implicit `_` recognizer with inline config. TTS needs
no data-plane role in-project [SUSPECTED, confirm in the plan]. Grant nothing "just in case". No service
account key is ever created (ADC only). Enable `speech.googleapis.com` and `texttospeech.googleapis.com`
through `local.services`.

**T9 MEDIUM (B): Region or retention drift (I; ARCH §6, settings 9–12).** Speech V2 accepts `global`
recognizers. Mitigations: pin location `us` and endpoint `us-speech.googleapis.com` as Terraform locals, and
use a closed host map that refuses `global` at startup (mirror the Agent Platform check). Add a code test
that the adapter never calls `BatchRecognize` (IAM likely can't block it [SUSPECTED]). Voices: standard or
Chirp 3 HD only, never Gemini-TTS. The TTS endpoint's region (global vs `us` regional) is an owner residency
call if it isn't `us`.

**T10 MEDIUM (A; owner decision): A new dependency (supply chain).** `google-cloud-speech`/`texttospeech`
pull in `grpcio`, `protobuf` and `google-api-core`. Sync Recognize and TTS synthesize work over REST with the
existing `httpx` plus `AdcTokenSource` and no new dependency. Streaming V2 needs gRPC. If an SDK is added:
lock it in `uv.lock`, keep pip-audit and Dependabot green, keep it inside `adapters/` (the import-boundary
list already names `google.cloud.speech*`/`texttospeech*`, so add `grpc`), and record it like the Deepgram
client choice.

**T11 MEDIUM (A; owner): Deepgram egress (I, S).** Mitigations: constant hosts only (no URL from input, so no
SSRF), TLS verification on (the httpx/websockets defaults, never `verify=False`), `mip_opt_out=true` on
every request (existing test). The owner scopes the key to usage only, with an expiry and a balance cap, and
revokes it if Deepgram isn't selected. No VPC egress change is needed.

**T12 MEDIUM (B): The harness ships to students (E, I).** Expo Router turns every file under `src/app/` into
a public web route. Mitigations: keep the harness out of `src/app/`, or gate it on `__DEV__` and exclude it
from production export, with a test that the `dist/` export has no harness route. It holds no tokens beyond
the normal auth module, and writes only numeric results to device storage.

**T13 MEDIUM (B): Crisis content in benchmark scripts (I; terms).** Deepgram's permission for simulated
self-harm role-play isn't requested yet, and Google ToS §4.3 abuse logging (up to 90 days, human review) is
unresolved. Mitigation: benchmark scripts use non-crisis scenarios (`routine_intake`, `resistant_client`).

## LOW

- L1 Map provider errors to fixed client codes (such as `speech_unavailable`, `audio_unsupported`). Never pass vendor bodies through.
- L2 Don't add a `localhost` origin to the dev `allowed_origins` for web runs. Benchmark from the hosted dev web export.
- L3 The ADR records aggregate p50/p95, cost and availability only. No raw transcripts or audio.
- L4 Bounded memory: 20 concurrent × (≤ 1 MiB body + base64/PCM copies) fits 512 MiB. Re-check if caps rise.

## Owner actions (AGT-6, project "stop and ask")

1. Approve and run `terraform apply`: API enablement, the custom Speech role, and the secret import (T7, T8).
2. Merge to `staging` to deploy the flagged route to dev, and decide when it's removed, before any `main` merge (T2).
3. Before the first Google call: apply setting 9 (STT data logging off) with a dated screenshot (T9).
4. Scope, expire and cap the Deepgram key, and create a billing budget alert (T5, T11).
5. Decide: per-turn POST vs WebSocket (T4), REST vs gRPC SDK (T10), and the TTS endpoint region (T9).
