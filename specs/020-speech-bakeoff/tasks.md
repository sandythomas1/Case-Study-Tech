# Tasks: Speech provider bake-off and ADR (#20)

> **Phase:** Tasks · **Status:** ready · **Date:** 2026-12-01
> Derived from `plan.md` (owner decisions D-1 to D-6 settled, `threat-model.md` folded in).
> Owners: `@implementer` · `@devops` · `@qa` · `@owner`. Every task names its AC and any threat IDs it enforces.
> **OFFLINE** = buildable and testable with fakes, no cloud access. **NEEDS-OWNER** = waits for an owner apply, deploy or run.

## Legend
- `[ ]` todo · `[~]` in progress · `[x]` done · **(dep: N)** · **[P]** = disjoint files
- `plan:` = the plan sections the task needs (plus Summary and Owner decisions).

---
## PR-A: code, infra, clips, docs amendments, ADR skeleton

### Batch A: server (@implementer, OFFLINE, services/session)
- [x] A1. Move `TokenSource`/`AdcTokenSource` to `cst_session/gcp_auth.py`, and import them in
  `persona/agent_platform.py`. Done when the persona tests pass unchanged. · plan: Google adapter · AC1
- [x] A2. Google adapter: `speech/adapters/google.py` and `google_transport.py`, plus
  `tests/google_fakes.py`, `test_google_contract.py`, `test_google_speech.py` and
  `test_google_transport.py`. Tests cover:
  - T9: the closed `us` host maps refuse `global`, and no batch or operations URL can be built.
  - Setting 11: the voice allow-list, and no `modelName` in the body.
  - The RIFF parse cases and the 60 s cap.
  - T6/L1: fixed messages, and errors raised `from None`.
  - T6: the token and any content absent from logs and `repr`.
  - T11: TLS verification on.

  Done when the contract suite and unit tests pass. (dep: A1) · plan: Google adapter · AC1 · T6, T9, T11
- [x] A3. Provider factory `speech/adapters/factory.py` (`SpeechSettings` with
  `hide_input_in_errors`, and `build_speech_providers` with lazy imports), plus
  `tests/test_speech_provider_selection.py`. Tests cover env-only selection, refusing unknown
  names, the Deepgram key required only when enabled, and no vendor name or module outside
  `adapters/`. (dep: A2) · plan: Architecture (Provider selection) · AC5 · T7
- [x] A4. `main.py` hardening:
  - Silence the `google`, `google.auth`, `urllib3` and `grpc` loggers with unregistered loggers.
  - Refuse `GOOGLE_SDK_PYTHON_LOGGING_SCOPE`, `GRPC_TRACE` and `GRPC_VERBOSITY` at startup.
  - Wire the factory once.

  Tests use a subprocess with a later `dictConfig`, per the `websockets` lesson. (dep: A3) ·
  plan: Security & Privacy · AC5 · T6
- [x] A5. `lifecycle.py`: add a public `Sessions.check(owner_uid, state)` that uses the existing
  verify, time-limit and turn-limit rejections. Done when unit tests cover each rejection and the
  existing lifecycle tests are unchanged. [P with A2] · plan: Architecture (Ordering) · AC2 · T4
- [x] A6. Bench package `cst_session/bench/`:
  - `script.py`: 32 non-crisis lines.
  - `manifest.py`, plus a loader for `clips/NN.pcm`.
  - `routes.py`: `bench_router(sessions, providers, guard)`. Order: guard, then caps, then
    `Sessions.check`, then the crisis refusal, then the manifest hash, then speech.
  - In `api.py`: a per-path cap map in `RequestLimits`, staying env-free.
  - In `content_free_log.py`: the new allow-listed fields.

  Use a test-only fixture manifest until A8 runs. Tests (`test_speech_bench_api.py`) cover:
  - T4: unauthenticated or unapproved callers are refused before speech, and a
    foreign/expired/limit-hit state never reaches a provider.
  - T3: an unknown hash returns `audio_not_synthetic` with no provider call.
  - T5: body, duration and sample caps, raw PCM only, and the `provider_not_enabled` enum.
  - T13: a `crisis_risk` state is refused.
  - Every error code, a state signed only on success, `timings` present, and content-free logs.

  Add `bench/*` to `CONTENT_HANDLING_MODULES`. (dep: A3, A5) · plan: API Contract, Architecture ·
  AC2 · T3, T4, T5, T6, T13
- [x] A7. T2 registration in `main.py`: include the router only when `CST_SPEECH_BENCH=enabled`, and
  fail startup with a fixed message if the flag is set and `project_id != casestudy-tech-dev-2e03d0`.
  Update `tests/test_session_access.py` so both routes are in `PROTECTED` when on and absent when
  off. Keep `create_app`'s four parameters and the no-`environ` check in `api.py` green.
  (dep: A4, A6) · plan: API Contract (Registration) · AC2 · T2, T4
- [x] A8. `services/session/scripts/make_bench_clips.py` (owner-run). It first probes the chosen
  Chirp 3 HD persona voice on `us-texttospeech` and exits non-zero with "STOP: voice not served in
  us" on failure. Then it writes the 16 kHz Standard-voice clips, `manifest.py`, and the
  `.github/synthetic-fixtures.allow` entries. Unit tests use a fake transport: probe failure means
  no files are written, the RIFF header is stripped, and the manifest matches. Also add a
  repository test that the committed manifest matches the committed clips. (dep: A2, A6) ·
  plan: Architecture (Clips) · AC2 · T3, T9
- [x] A9. `tests/live/test_live_speech.py` (`-m live`): one round trip per enabled provider. It
  asserts shape and timing only and prints no content. It confirms `cst-session` can synthesize
  with no IAM role. Done when the default `uv run pytest` stays green. (dep: A3) [P] ·
  plan: Testing Strategy · AC1 · T8

### Batch B: client harness (@implementer, OFFLINE except B2's device check, apps/student)
- [x] B1. `src/bench/` logic: `script.ts` (mirrors the server lines for WER), nearest-rank
  `percentiles.ts`, `wer.ts`, `runner.ts` and `benchApi.ts` (the existing protected `call`, gateway
  only). The runner covers the protocol: non-crisis scenarios, warm-up, ≥ 30 timed turns, the
  alternating order, a 2 s gap, rollover when < 60 s remain, and `t0`/`t_resp`/`t1`. Jest tests use
  a fake API and player. Results hold numbers and codes only, with no `console.*` of content.
  Done when `npm test`, `lint` and `typecheck` pass. (dep: A6 contract) ·
  plan: Architecture (Measurement protocol) · AC2 · T6, T13
- [x] B2. D-4: add `react-native-audio-api` and its config plugin (`package.json`, `app.config.ts`).
  Build `pcmPlayer.ts` (native) and `pcmPlayer.web.ts` (Web Audio, records `outputLatency`). They
  play 24 kHz s16le from memory and write nothing to storage. Jest tests use a mocked module.
  **NEEDS a dev build:** the owner, or an agent with a device, confirms a tone plays. (Code and Jest
  tests done; the device tone check is still open as an owner step.) (dep: B1) ·
  plan: Stack & Dependencies · AC2 · T3
- [x] B3. `src/bench/BenchScreen.tsx`, mounted from the student layout only through
  `if (process.env.EXPO_PUBLIC_SPEECH_BENCH === '1') require(...)`. Nothing goes under `src/app/`.
  It shows progress, the p50/p95 table and selectable JSON (numbers and codes only). Tests:
  - T12: `export:web` without the flag produces a `dist/` with no bench marker or route.
  - T3: no microphone permission in `app.json`/`app.config.ts`, and no
    `getUserMedia`/`expo-av`/`expo-audio`/recorder use in `src/`.

  (dep: B1, B2) · plan: Security & Privacy (T3, T12) · AC2 · T3, T12

### Batch C: docs (@implementer, OFFLINE, docs/)
- [x] C1. Draft `docs/decisions/speech-provider.md` from the plan's ADR outline, with an empty
  results table and the streaming-estimate method. Link it from `speech-deepgram.md`. (dep: A2) ·
  plan: ADR outline · AC4
- [x] C2. Amend the docs:
  - ARCHITECTURE §6: add Cloud TTS via `us-texttospeech.googleapis.com` to the `us` exception
    (D-5). §3 speech row: "candidates built, ADR pending". §10 OQ-01: "pending #20 ADR".
  - `provider-zero-retention.md` settings 9–12: TTS on the `us` endpoint, the Chirp 3 HD voice
    named, and REST sync only. Fix the stale OpenAI/Azure wording (line 41 candidates list, the
    2026-11-22 decision-log entries at lines ~120–121). Azure is parked (2026-12-01), and the CD-1
    alternate is Deepgram.
  - `docs/lab3/implementation-plan.md` ~line 204 (adapters) and ~line 238 (Issue title):
    Google + Deepgram instead of OpenAI.

  Changes to these owner-reviewed docs go through PR-A review. [P] · plan: Owner decisions · AC4

### Infra (@devops, OFFLINE)
- [x] D1. Terraform delta in `infra/session-grading/main.tf`:
  - APIs and `local.speech` pins, passed to the Cloud Run env.
  - `cstSpeechRecognize` and its `cst-session` binding.
  - The `deepgram-api-key` import, `prevent_destroy`, an authoritative accessor binding, and
    `inject_deepgram_api_key` (default false).
  - `speech_bench_enabled` (default false), with a dev-only validation.
  - No audit config.
  - A quota override only if the metric names are verified. If not, it goes to the owner list.

  The tftest asserts every plan item under "tftest". Update the README IAM table (including TTS has
  no role). Done when `terraform fmt -check`, `validate` and `terraform test` pass. [P] ·
  plan: Terraform delta · AC1, AC2 · T5, T6, T7, T8, T9
- [x] D2. Gateway: put both bench paths in `infra/gateway.yaml.template` under a
  `%{ if SPEECH_BENCH ~}` conditional (default off; turn `deadline: 30.0`). In
  `scripts/ci/deploy/gateway_config.py`, read `speechBench` from
  `infra/environments/development.json` (set `true`). Extend `test_deploy_gateway_config.py` for on
  and off, and confirm no other environment emits the paths. (dep: A6 paths) [P] ·
  plan: API Contract (Gateway) · AC2 · T2
- [x] D3. Add `scripts/ci/check_client_vendor_free.py` with tests, wired into CI. It fails on
  vendor hosts or `EXPO_PUBLIC_*KEY` in `apps/student/src` and the built `dist/web`. CI wiring under
  `.github/` waits for owner review. [P] · plan: Security & Privacy (T1) · AC2 · T1

### Verification before PR-A (@qa, OFFLINE)
- [~] Q1. Collect the evidence (2026-12-01: all green except gitleaks, which is not installed on this machine; CI runs it. See `verification.md`):
  - AC1: both contract suites green.
  - AC5: selection by env only, the import boundary green, and a manual swap with fakes.
  - Every Batch A/B/D threat test listed by ID.
  - Full output of `uv run pytest`/`ruff`/`mypy`, `npm test`/`lint`/`typecheck`, `terraform test`,
    `check_synthetic_fixtures.py`, `check_client_vendor_free.py` and gitleaks.

  (dep: A1–A9, B1–B3, C1–C2, D1–D3) · AC1, AC5
- [x] Q2. Audit (2026-12-01, findings in `verification.md`):
  - T10: `uv.lock` has no new Python package. The `react-native-audio-api` lockfile has no
    advisories.
  - T11: constant hosts only, no `verify=False`, `mip_opt_out` test still green.
  - T6 log review of the bench path, including Cloud Run request logs, which carry no query string.

  Report findings to the Lead. (dep: Q1) · AC1, AC2 · T6, T10, T11

---
## Owner steps, in order
- [x] O1. Before any live call (done 2026-12-04; quotas and data logging moved after O2, see build-log):
  - Scope the Deepgram key to usage, with an expiry and a balance cap (T5-7, T11).
  - Create a billing budget alert (T5-6).
  - Cap the Speech-to-Text and Text-to-Speech request quotas in the console (owner decision S1, 2026-12-01: "You set caps first (Recommended)").
  - Turn off setting 9 (STT data logging) and save a dated screenshot (T9).

  @owner · AC2
- [x] O2. Run `gcloud secrets describe deepgram-api-key` and confirm replication matches D1. Run
  `terraform plan` from the PR-A branch. Expect 2 APIs, 1 role, the bindings, "1 to import, 0 to
  destroy, 0 to replace", and both flags still false. Then `apply`. If the quota override was
  deferred, set the Speech quota in the console. (dep: D1) @owner · NEEDS-OWNER · AC1, AC2 · T7, T8
- [x] O3. Run `uv run python scripts/make_bench_clips.py` (owner ADC). **If it prints "STOP: voice
  not served in us", stop and tell the Lead. Never use global.** The Lead commits the clips,
  manifest and allowlist entry to PR-A. (dep: A8, O2) @owner · NEEDS-OWNER · AC2 · T3, T9
- [x] O4. Review PR-A. It touches `.github/` and owner-reviewed docs. Merge it into `dev`, then
  `dev → staging`, which is the dev deploy. (dep: Q1, Q2, O3) @owner · NEEDS-OWNER · AC1, AC5
- [x] O5. Apply with `speech_bench_enabled=true` and `inject_deepgram_api_key=true`. Run
  `uv run pytest -m live` (A9). (dep: O4) @owner · NEEDS-OWNER · AC1, AC2
- [x] O6. Deploy the bench web export (`EXPO_PUBLIC_SPEECH_BENCH=1`) to a Firebase Hosting preview
  channel with an expiry, and add that exact origin to `allowed_origins`, then apply (L2). Build
  the physical-device dev build with the flag. (dep: B3, O5) @owner · NEEDS-OWNER · AC2 · T12
- [x] O7. Run the harness, ≥ 30 timed turns each: device (Google, then Deepgram) and web (Deepgram,
  then Google). Rate voice quality 1–5. Paste the JSON (numbers only) on #20. (dep: O6) @owner · AC2
- [x] O8. Clean up: set both flags false, remove the origin and apply, delete the preview channel.
  (dep: O7) @owner · NEEDS-OWNER · AC2 · T2

  **2026-12-06:** O6 and O7 are done on web. The device build and run moved to #177 (IR-3 exception,
  owner: "Web now, phone later (Recommended)"). O8 was run by the Lead as an AG-9 one-off; the owner
  revokes the Deepgram key in the Deepgram console (T11).

---
## PR-B: results, decision, close-out
- [x] R1. Fill in the ADR:
  - p50/p95, stage p50s, the network share, WER, failures and quality.
  - Cost per 10 minutes from the measured units and dated price pages, and availability.
  - The per-stage streaming estimate (D-2), the #19 terms status, and the CD-1 alternate.

  (dep: O7) @implementer · OFFLINE · plan: ADR outline · AC2, AC3, AC4
- [x] O9. Choose the provider and transport, or record a PA-2 exception. If PA-2 is missed,
  decide the WebSocket and new-edge question with the R1 numbers. Approve the ADR. The Lead quotes
  the approval in the ADR and on #20. Revoke the Deepgram key if Deepgram isn't selected or kept as
  the CD-1 alternate (T11). (dep: R1) @owner · AC3, AC6
- [x] R2. Close out the docs and config:
  - ARCHITECTURE §3/§6/§10: OQ-01 closed.
  - Terraform: `CST_SPEECH_PROVIDER` set to the choice, for the owner to apply.
  - `infra/environments/development.json`: `speechBench` kept until #177's device run; #156 removes it.
  - Done 2026-12-01 by the Lead: follow-up Issue #156 removes the bench routes, clips and harness
    before any `staging → main` merge (T2-4).

  (dep: O9) @implementer (Issue via Lead) · OFFLINE · AC4, AC5 · T2
- [ ] Q3. Final check: every AC has evidence (test output, the ADR table, the approval quote), T1–T13
  are covered, and the board matches. Open PR-B. (dep: R2) @qa · AC1–AC6
