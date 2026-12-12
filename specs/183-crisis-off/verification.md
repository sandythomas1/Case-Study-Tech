# Verification: 183 crisis-risk off for the MVP (#183)

QA ran this on 2026-12-09 against the uncommitted working tree on `feature/183-crisis-off` (base
`origin/dev` 4f7f5b2), including the Lead's three comment-only edits (`catalogue.py` docstring,
`apps/student/tests/support/scenarios.ts` header, the session README re-release sentence). The final
checks below were re-run after those edits.

## Checks

| Component | Command | Result |
|---|---|---|
| services/session | `uv run pytest -q` | PASS: 2013 passed, 3 skipped, 8 deselected, 0 failed. The 3 skips are `test_session_firestore_audit.py` (Firestore emulator required), unrelated to #183. The 8 deselected are the owner-run live tests |
| services/session | `uv run ruff check .` | PASS: "All checks passed!" |
| services/session | `uv run mypy .` | PASS: no issues in 108 source files |
| apps/student | `npm test` | PASS: 72/72 suites, 1706/1706 tests (no app code changed, FR-5) |
| apps/student | `npm run lint` | PASS, no problems |
| apps/student | `npm run typecheck` | PASS, `tsc --noEmit` clean |
| Web export + local session API | `npx playwright test e2e/183-crisis-off.spec.ts` (out of repo, see AC4) | PASS: 4/4, plain and recorded (`PR_DEMO=1 --config playwright.demo.config.ts`) |

Coverage was not measured.

## Acceptance criteria

| AC | Test(s) or screenshot that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. The library lists exactly `routine_intake` and `resistant_client` | `test_scenarios.py::test_the_shipped_library_lists_only_the_two_mvp_scenarios`, `test_scenario_library_api.py::test_an_approved_student_gets_every_released_scenario_in_library_order`, `test_scenario_library_api.py::test_the_library_matches_what_session_start_accepts`. e2e `AC1 ·` (a real `GET /v1/scenarios` against this branch's session API) | `uv run pytest -v <tests>`; `npx playwright test` | PASS | 3 passed. The live API answered HTTP 200 with `routine_intake` (Jordan) and `resistant_client` (Alex), in that order, and nothing else. **Negative control:** with the QA server switched to `crisis_released_catalogue()` (`QA_CRISIS_RELEASED=1`), the e2e AC1 check failed (3 items), so the check is not vacuous |
| AC2. Starting `crisis_risk` gets the unreleased-scenario 404 | `test_session_api.py::test_the_shipped_crisis_scenario_is_the_same_404_as_an_unknown_one[True]` and `[False]`, `test_session_api.py::test_unknown_and_unreleased_scenarios_are_the_same_404`, `test_scenarios.py::test_held_back_and_unknown_scenarios_fail_the_same_way`. e2e `AC2 ·` | `uv run pytest -v <tests>`; `npx playwright test` | PASS | 4 passed. Live: `POST /v1/sessions` with `crisis_risk` and `crisis_opt_in: true` returned HTTP 404 `{"detail":"scenario_unavailable"}`, byte-identical to the reply for the unknown id `free_chat`. No new error code |
| AC3. Crisis persona and safeguard tests still pass (built, not deleted) | Whole files: `test_safeguard_cases.py` (44), `test_prompts.py` (74), `test_lifecycle_start.py` (17), `test_harness_run.py` (51), `test_qa_persona_harness.py` (23), `test_speech_bench_api.py` (60), plus `test_scenarios.py::test_the_shipped_crisis_scenario_is_built_but_not_released`. 30 of those 270 test names mention crisis, opt_in or safeguard | `uv run pytest -v <files>` | PASS | 270 passed, 0 failed, 0 skipped. Across the full suite, `-k "crisis or opt_in or safeguard or riley"` selects 186 tests and all pass. **Deleted-test audit:** the diff removes 3 `def test_` lines, and each is replaced: `test_all_three_start_released` became `test_the_shipped_library_lists_only_the_two_mvp_scenarios` (AC1) plus `test_with_every_scenario_released_the_library_lists_all_three_in_order`; `test_held_back_and_unknown_scenarios_fail_the_same_way` lost its `tmp_path` parameter and now uses the shipped config; `test_fr5_every_report_line_is_a_header_or_a_verdict` became `..._a_header_a_verdict_or_a_skip`. Crisis-path tests now run on `crisis_released_catalogue()` (FR-3) |
| AC4. A screenshot of the library on the dev web app shows two scenario cards | `screenshots/library-two-cards.png`. e2e `AC4 ·` | `npx playwright test e2e/183-crisis-off.spec.ts` | PASS | At 1280 × 800: h1 "What would you like to practice?", intro "Two guided scenarios, designed for rehearsal. Scenarios cannot be created or edited.", exactly two cards, Jordan (Routine intake) and Alex (Resistant client), and exactly two "View scenario" actions. No "Riley", "Crisis-risk", "explicit opt-in" or "self-harm" text anywhere on the page. The library read was forwarded to this branch's session API and returned 2xx. **Negative control:** with the QA server serving the crisis-released catalogue, the same test failed with 3 cards |

**Score:** 4 of 4 ACs proven.

## How AC4 ran (no credentials, synthetic data only)

The `apps/student` web app needs Google sign-in and the accounts service, so it cannot run against
real services without credentials. QA used the out-of-repo harness from #28, #29 and #32 (owner
decision #24 keeps Playwright out of the repo) and added this branch's real session service:

- **Web app:** `npx expo export --platform web` from this worktree, with `EXPO_NO_DOTENV=1`,
  `EXPO_PUBLIC_API_URL=https://api.example.test` and fake Google client ids. A grep of the bundle found
  no real API host, `run.app`, `appspot` or `googleusercontent` id. It was served statically on
  127.0.0.1:8142.
- **Session service:** a QA script ran this branch's `cst_session.api.create_app` with the shipped
  `load_catalogue()` under uvicorn on 127.0.0.1:8184. Only the seams the unit tests already fake were
  faked: `FakeAuth` (token `synthetic-id-a` maps to the synthetic UID `synthUid001`), `FakeStore`
  (approved) and `FakePersona` (no model call). There was no cloud project and no emulator.
- **Accounts service and Google Identity Services:** mocked by Playwright route interception. The
  synthetic account `a` signs in through a stub button. `GET /v1/scenarios` and its CORS preflight are
  **forwarded** to the local session service by `route.fetch`, so the cards come from the real response
  the service built from the shipped TOML configs. Nothing about the library is mocked.
- Traces, HARs and failure screenshots were off. Playwright started and stopped both servers. After the
  runs, no process was listening on 8142 or 8184.

## Demo

- `demo/183-crisis-off.gif`: 24.0 s, 4.36 MB (4,355,111 bytes), 1280 px wide, 10 fps.
- `demo/183-crisis-off.webm`: 0.46 MB (460,558 bytes).
- Recorded from `e2e/183-crisis-off.spec.ts` (out of repo, in the QA scratchpad). It has four
  captioned tests, in AC order:
  1. **AC1:** a transcript of the real `GET /v1/scenarios` (2 items: routine_intake/Jordan and
     resistant_client/Alex) and the 3 AC1 pytest tests PASSED.
  2. **AC2:** the real `POST /v1/sessions` replies for `crisis_risk` and `free_chat` (both 404
     `scenario_unavailable`, byte-identical) and the 4 AC2 pytest tests PASSED.
  3. **AC3:** per-file pass counts from one real `pytest -v` run over the crisis, safeguard, prompt,
     harness and speech-bench files (270 passed).
  4. **AC4:** sign-in with the test stub, then the library with exactly two cards.
- QA extracted frames every 3 s and looked at frames 2, 4, 6, 7 and 8. Each caption matches its
  criterion, the outcome is on screen, and there are no real names, emails, tokens or error overlays.
  The first take had a grey band on the AC4 frames because the spec resized the viewport in demo mode.
  QA fixed the spec and re-recorded.
- Not published. The Lead publishes to `pr-media`.

## Not proven

- **Native iOS and Android.** Only the web export was run. FR-5 needs no app change, and the Jest
  suites (1706 tests) still pass. The app renders whatever list it is served (#28's
  `parseScenarioLibrary`).
- **Deployed dev environment.** The "dev web app" here is the local web export against the local
  session service, not a deployed Cloud Run revision or gateway.
- **Live persona checks.** `tests/live/test_live_personas.py` is owner-run and deselected. With this
  change it skips the two crisis scripts while `crisis_risk` is unreleased, so the live crisis persona
  is not re-checked until CD-6 is lifted. The offline crisis persona, prompt and safeguard tests run in
  the normal suite (AC3).
- **`python -m harness`** against the real model was not run (it needs the owner's gcloud login). Its
  default-skip behaviour is proven offline by `test_harness_run.py` and `test_qa_persona_harness.py`.
- **Known open edge** (from the build log, not an AC): a default harness run that skips every script
  exits 0.
