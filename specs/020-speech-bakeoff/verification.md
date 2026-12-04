# Verification: Speech provider bake-off, PR-A (#20)

> **Phase:** Verify (Q1, Q2) · **Date:** 2026-12-01 · **Branch:** `feature/20-speech-bakeoff` (uncommitted tree)
> Offline only. No real Google or Deepgram call, no `pytest -m live`, no `make_bench_clips.py`, no
> `terraform plan/apply/import` against real state, no `gcloud`. No secret value was read or printed.

## Acceptance criteria

| AC | Test(s) that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. Google and Deepgram adapters both pass the #64 contract tests | `tests/test_google_contract.py` (13), `tests/test_deepgram_contract.py` (13), same shared `tests/speech_contract.py` suite as `test_fake_speech_contract.py` (13). Supporting units: `test_google_speech.py`, `test_google_transport.py`, `test_deepgram_speech.py`, `test_deepgram_transport.py` | `uv run pytest -q tests/test_google_contract.py tests/test_deepgram_contract.py tests/test_fake_speech_contract.py` | PASS | 39 passed: 13 per provider, the same 13 contract cases each. Fake transports only. Demo scene "AC1". Live round trip (A9, `-m live`) is an owner step (O5) |
| AC2. Device + web measurements, ≥ 30 turns each, p50/p95 | Harness built and unit-tested (runner, percentiles, WER, bench API, T-tests below) | n/a | **pending PR-B (owner run)** | Needs O1–O7: clips (O3), dev deploy and the owner's device and web runs |
| AC3. Selected provider meets PA-2, or the ADR records the owner's decision | n/a | n/a | **pending PR-B (owner run)** | Needs AC2 numbers and O9 |
| AC4. ADR records #19 terms status and names the CD-1 alternate | `docs/decisions/speech-provider.md` skeleton exists (C1) | n/a | **pending PR-B (owner run)** | Results table and decision are filled in R1 |
| AC5. Swapping providers needs no change outside the adapters | `test_speech_provider_selection.py` (36 incl. `test_the_selected_provider_is_built_alone`, `test_an_unknown_provider_name_is_refused[...]`, `test_no_vendor_name_or_module_appears_outside_the_adapters`, `test_session_code_reaches_vendors_only_through_the_factory`, `test_vendor_modules_are_imported_only_when_built`), `test_speech_import_boundary.py` (32), `test_domain_import_boundary.py`, `test_session_main.py::test_the_enabled_speech_providers_are_built_once_at_startup` | `uv run pytest -q tests/test_speech_provider_selection.py tests/test_speech_import_boundary.py tests/test_domain_import_boundary.py` | PASS | 89 passed. **Manual swap with fakes:** the same `build_speech_providers(SpeechSettings())` call, with only `CST_SPEECH_PROVIDER` changed, printed `google -> GoogleSpeechProvider` and `deepgram -> DeepgramSpeechProvider` (placeholder key, construction only, no network). Demo scene "AC5" |
| AC6. Owner approves the ADR | n/a | n/a | **pending PR-B (owner run)** | O9 |

## Threat tests (T-IDs from `threat-model.md`)

| T-ID | Test(s) | Result |
|---|---|---|
| T1 vendor host / key in client | `scripts/ci/tests/test_check_client_vendor_free.py`; `check_client_vendor_free.py` over src + config + `dist/`; Jest `source-guards.test.ts`, `bench-api.test.ts` | PASS |
| T2 bench reachable outside dev | `test_session_main.py::test_t2_the_bench_outside_the_dev_project_stops_startup`, `::test_t2_the_bench_in_the_dev_project_adds_both_guarded_routes`, `::test_t2_with_the_bench_off_its_paths_do_not_exist[None/disabled/'']`; `test_session_access.py::test_t2_with_the_bench_on_both_bench_routes_are_guarded`, `::test_t2_with_the_bench_off_no_bench_route_exists`; `test_deploy_gateway_config.py` (on/off, other envs); `speech_bakeoff.tftest.hcl` runs `bench_and_key_injection_are_off_by_default`, `bench_on_in_development_registers_the_routes`, `bench_is_refused_outside_development` | PASS |
| T3 non-synthetic audio / microphone | `test_speech_bench_api.py::test_t3_audio_outside_the_manifest_is_refused_before_any_provider`, `::test_t3_a_missing_or_altered_clip_is_not_served`, `::test_t3_the_committed_manifest_matches_the_committed_clips`, `::test_t3_an_empty_manifest_serves_and_accepts_nothing`; `test_make_bench_clips.py`; Jest `native-config.test.ts`, `source-guards.test.ts` (no mic permission, no recorder) | PASS |
| T4 unauthorised / bad state reaching a provider | `test_speech_bench_api.py::test_t4_an_unauthenticated_or_unapproved_caller_never_reaches_speech` (5 setups × 2 paths), `::test_t4_a_foreign_expired_or_tampered_state_never_reaches_speech` (3 × 2), **`::test_t4_a_state_at_the_turn_limit_never_reaches_speech` (2, added by QA)**; `test_lifecycle_check.py` | PASS |
| T5 cost / abuse caps | `test_speech_bench_api.py::test_t5_*` (raw PCM only, provider enum, malformed body, clip index, 2 MiB turn-path cap, query string refused); `speech_bakeoff.tftest.hcl` | PASS |
| T6 content / token in logs | `test_speech_bench_api.py::test_a_bench_turn_logs_numbers_and_the_provider_key_only`; `test_google_transport.py::test_the_transport_repr_holds_no_token`, `::test_no_log_record_or_output_carries_the_token_or_content`; `test_session_main.py::test_t6_client_loggers_write_nothing_after_startup_silencing`; `test_content_free_log_copies.py`; Jest `runner.test.ts`; `test_speech_terraform.py` (no Data Access audit config) | PASS |
| T7 key exposure / handling | `test_speech_provider_selection.py::test_the_key_never_shows_in_settings_errors_or_providers`, `::test_the_deepgram_key_is_required_only_when_deepgram_is_enabled`, `::test_a_blank_deepgram_key_is_refused`; `speech_bakeoff.tftest.hcl::deepgram_secret_is_imported_not_replaced`; `test_speech_terraform.py` (no secret version, import + `prevent_destroy`) | PASS |
| T8 IAM over-grant | `speech_bakeoff.tftest.hcl::speech_role_holds_only_recognize_and_only_session_has_it`; `test_speech_terraform.py` (no predefined speech role) | PASS |
| T9 region / endpoint | `test_google_transport.py::test_only_the_pinned_us_hosts_can_be_called`, `::test_both_pinned_urls_are_allowed`; `test_google_speech.py` (closed `us` maps, no batch/operations URL); `test_speech_provider_selection.py::test_a_location_or_host_off_the_pinned_us_endpoints_stops_startup`; `test_session_main.py::test_t9_a_bad_speech_setting_stops_startup_before_any_cloud_client`; `speech_bakeoff.tftest.hcl::speech_hosts_and_location_are_pinned_to_us`; `test_make_bench_clips.py` (probe failure writes nothing) | PASS |
| T10 dependency supply chain | Q2 audit below | PASS with finding F1 |
| T11 TLS / vendor retention | `test_google_transport.py::test_the_default_client_verifies_tls_and_ignores_the_environment`; `test_deepgram_speech.py::test_every_request_on_every_path_carries_mip_opt_out_true`, `::test_both_endpoint_urls_carry_mip_opt_out_true`; grep below | PASS |
| T12 bench in a production build | Jest `bench-export.test.ts` (`export:web` without the flag has no bench marker or route) | PASS |
| T13 crisis scenario on the bench | `test_speech_bench_api.py::test_t13_a_crisis_state_is_refused[clips, turns]`; Jest runner skips crisis scenarios | PASS |

## Checks (Q1)

| Area | Command | Result |
|---|---|---|
| services/session | `uv run pytest` | PASS: 1831 passed, 8 deselected (see "Final session run") |
| services/session | `uv run ruff check .` · `uv run ruff format --check .` · `uv run mypy .` | PASS · PASS · PASS (99 files) |
| services/accounts | `uv run pytest` | PASS: 334 passed, 18 skipped |
| services/accounts | `uv run ruff check .` · `uv run mypy .` | PASS · PASS (16 files) |
| apps/student | `npm test` | PASS: 58/58 suites, 1437/1437 tests (91.6 s, includes the T12 export) |
| apps/student | `npm run lint` · `npm run typecheck` | PASS · PASS |
| infra | `terraform fmt -check -recursive infra` | PASS |
| infra/session-grading, infra/accounts | `terraform validate` | PASS · PASS |
| infra/session-grading | `terraform test` (mock provider, in-memory) | PASS: 10 passed (3 governance + 7 speech) |
| infra/session-grading | `python -m unittest discover -s infra/session-grading -p "test_*.py"` | PASS: 40 tests |
| scripts/ci | `python -m unittest discover -s scripts/ci/tests` | PASS: 217 tests |
| repo | `python scripts/ci/check_synthetic_fixtures.py` | PASS: 838 tracked files, 0 allowlisted (no clips committed yet; O3) |
| repo | `python -I scripts/ci/check_client_vendor_free.py` | PASS: 168 client files (src, config, existing `dist/`) |
| repo | gitleaks | **not run**: gitleaks is not installed on this machine. CI installs and runs it (`ci.yml`) |
| infra/accounts | `test_web_routes.py` | not run: needs Playwright and is unchanged by this PR (pre-existing) |

## Audit (Q2)

- **T10, Python:** `git diff --name-only origin/dev -- '*uv.lock'` is empty. No new Python package. The
  only `pyproject.toml` change is the `live` marker text.
- **T10, npm:** the lockfile diff adds one package only, `react-native-audio-api@1.0.2` (+26 lines).
  `npm audit` reports no advisory for it. The 22 existing advisories (21 moderate, 1 high in `ws`) are in
  transitive packages this PR does not change. Finding F1 covers the release age.
- **T11:** hosts are module constants (`google.py:54-55` `us-speech` / `us-texttospeech`,
  `deepgram.py:50-51`). The factory refuses any override that is off the pinned host. No `verify=False` or
  `trust_env=True` anywhere in `cst_session/` or `scripts/`. The Google client sets `verify=True` and
  `trust_env=False` (`google_transport.py:51-52`). The `mip_opt_out` tests pass.
- **T6, bench path:** `bench/routes.py` makes one `log_event("speech_bench_turn")` with the provider key
  (from configuration, regex-checked), stage timings, `audio_ms` and `chars` (a count). Failures go through
  `log_error`, which logs the class name and a fixed code, never the message. Transcript, reply and audio
  are never passed to a logger. Both services' `content_free_log.py` copies match
  (`test_content_free_log_copies.py`).
  **Cloud Run request logs** hold method, path, status, latency, size, user agent and IP, and never the
  body. Both bench paths are constant. A query string is refused with 400 (`api.py:157`), but Cloud Run
  logs the request URL before the app sees it. The harness never sends one, so this is accepted (F4).

## Findings

- **F1 (Low, T10):** `apps/student/package.json` takes `react-native-audio-api` as `~1.0.2`. That version
  was published 2026-11-30, one day before this check, and the range is not an exact pin. Consider holding
  it at an exact version and waiting until it is at least two weeks old before the device build (O6).
- **F2 (Low, coverage in CI):** CI doesn't run `terraform test` or
  `python -m unittest discover -s infra/session-grading`. `.github/workflows/ci.yml:168` runs only
  `scripts/ci/tests`. So the T2/T5/T7/T8/T9 infra proof here is local only. The same gap already applies
  to the existing `agent_platform_governance` tests.
- **F3 (fixed, test gap):** no route-level test proved that a state at the turn limit never reaches a
  provider. QA added `test_t4_a_state_at_the_turn_limit_never_reaches_speech` to
  `tests/test_speech_bench_api.py`.
- **F4 (Info, T6):** Cloud Run's request log would record a query string if a caller sent one, even
  though the app refuses it. No content travels in the URL by design.

## Demo

- `specs/020-speech-bakeoff/demo/020-speech-bakeoff.gif`: 19.2 s, 1280 px, 10 fps, 3.7 MB (3,706,581 bytes).
  The full-quality video is `demo/020-speech-bakeoff.webm`.
- Recorder: `specs/020-speech-bakeoff/demo-recording.py` (Python Playwright 1.58.0, following the #27
  precedent, because the repo has no Playwright and e2e stays out of the repo). It runs the real offline
  commands, asserts they pass, then replays their output in six captioned scenes:
  1. T2: bench off, no routes.
  2. T2: startup refused outside dev.
  3. T3: `audio_not_synthetic` before any provider.
  4. T13/T4: refused states.
  5. AC5: env-only swap plus the boundary tests.
  6. AC1: both contract suites.

  QA opened the frames for scenes 1, 3, 5 and 6. Every line is PASSED, each caption matches its scene,
  and no path, name or credential appears.

```
uv run --no-project --python 3.12 --with playwright==1.58.0 python specs/020-speech-bakeoff/demo-recording.py <OUT_DIR>
python ~/.claude/skills/pr-demo/scripts/to_gif.py specs/020-speech-bakeoff/demo/020-speech-bakeoff.gif <OUT_DIR>/*.webm --keep-video specs/020-speech-bakeoff/demo/020-speech-bakeoff.webm
```

## Final session run

This ran at 14:29, after the implementer's last edits: `routes.py` at 14:27 (24 s turn deadline and
concurrency cap), `make_bench_clips.py` at 14:28 (quota project pinned to dev), and their tests at 14:28.

| Command (services/session) | Result |
|---|---|
| `uv run pytest` | PASS: 1831 passed, 8 deselected (`live`), 1 warning (Starlette `httpx` deprecation, pre-existing) |
| `uv run pytest -q tests/test_speech_bench_api.py tests/test_make_bench_clips.py` | PASS: 88 passed |
| `uv run ruff check .` · `uv run ruff format --check .` | PASS · PASS (101 files) |
| `uv run mypy .` | PASS: no issues in 99 source files |

The run in the middle, before the implementer's fixes were in, gave 1822 and then 1826 passed. One
mid-edit ruff I001 in `test_speech_bench_api.py` cleared once the implementer finished.
