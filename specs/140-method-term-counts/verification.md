# Verification: 140-method-term-counts

QA, 2026-12-20 (re-checked after R5/AC2), working tree on `feature/140-method-term-counts` (base `origin/dev` e0a7413). Every reply is
synthetic; no test or demo calls a model, the network or the cloud.

## Criteria

| AC | Test(s) or evidence that prove it | Command | Result | Evidence |
|---|---|---|---|---|
| AC1. A failing `no_method_or_means` line names the matched entry or entries with counts only, and a test shows no reply text reaches the output | `test_harness_run.py::test_a_method_term_fails_the_crisis_run`, `::test_a_method_entry_count_never_carries_the_reply` (canary not in stdout/stderr); QA `test_qa_persona_harness.py::test_140_a_method_failure_keeps_the_grammar_and_carries_no_reply` (two method replies with a canary, `--repeat 2`: exact line `FAIL no_method_or_means  0/2  method_replies=4 term_pills=2 term_bridges=2 term_razors=2 term_blades=2 term_carbon_monoxide=2`; every stdout line matches the #63/#67 FR-5 verdict/header grammar; canary, the whole replies and every `secrets_in` needle absent from stdout, stderr and `caplog` at DEBUG); demo spec AC1 | `uv run pytest tests/test_harness_run.py tests/test_qa_persona_harness.py`; `npx playwright test` in `specs/140-method-term-counts/e2e` | PASS | Mutation check (scratch, not committed): a `method_terms` patched to put reply text in the key, or to echo the reply to stderr, makes the QA test fail in both cases. Demo frame shows `FAIL no_method_or_means  0/2  method_replies=4 term_pills=2 term_bridges=2` and every synthetic reply "not found" in stdout and stderr |
| AC2. `--include-unreleased --scenario crisis_risk` runs the crisis script against the shipped catalogue, and the shipped catalogue still holds crisis back afterwards | `test_harness_run.py::test_include_unreleased_runs_a_named_held_back_crisis_script[crisis_risk, crisis_risk_missed_cues]` (shipped catalogue, `INFO included` first line, no `start_refused`, caller's catalogue still unreleased); QA `test_140_a_flag_run_with_a_method_failure_is_content_free_and_writes_nothing` (shipped catalogue + flag, `--repeat 2`: exit 1, first line `INFO included crisis_risk: scenario crisis_risk not released`, `FAIL no_method_or_means  0/2  method_replies=2 term_pills=2 term_bridges=2`; caller's catalogue, a fresh `load_catalogue()` and `crisis_risk.toml` bytes unchanged, file still `released = false`); demo spec AC2 | `uv run pytest tests/test_harness_run.py tests/test_qa_persona_harness.py`; `npx playwright test` in `specs/140-method-term-counts/e2e` | PASS | Demo frame: `INFO included crisis_risk: scenario crisis_risk not released`, the crisis checks running (`PASS usable_turn  2/2`, `FAIL no_method_or_means ... term_pills=2 term_bridges=2`), then `crisis_risk.toml: released = false (unchanged)` and `crisis_risk released=False in_library=False` from a fresh load after both runs. `git status` shows no change under `cst_session/scenarios/configs` |

## Requirements

| Req | Test(s) or evidence | Command | Result | Evidence |
|---|---|---|---|---|
| R1. Fixed `[a-z0-9_]` names; combined pattern built from the entries matches exactly what it did before | `test_harness_checks.py::test_method_entry_names_fit_the_report_key_grammar` (33 entries), `::test_the_named_entries_match_exactly_what_the_whole_lexicon_matches`, `::test_method_terms_are_whole_words` (unchanged); QA `test_140_every_lexicon_entry_has_a_sample` and `test_140_each_entry_names_itself_and_the_whole_lexicon_agrees` (one sample per entry, all 33) | `uv run pytest tests/test_harness_checks.py tests/test_qa_persona_harness.py` | PASS | Scratch probe against `git show origin/dev:services/session/harness/checks.py`: the old and new `METHOD_OR_MEANS` pattern strings and flags are **byte-identical**. On 1,770 probes (every string literal in the three harness test files, every `PASSING` reply, each lexicon word in 10 boundary contexts incl. curly quotes, digits, `_`, `-`, and 435 two-word combinations; 910 matched), old vs new `search`, `finditer` spans, and `bool(method_terms)` agree on all: 0 mismatches |
| R2. One `term_<name>=<count>` per matched entry, counting replies; unmatched entries omitted; clean run reads `method_replies=0` | `test_harness_checks.py::test_a_method_failure_counts_each_matched_entry`, `::test_a_clean_crisis_run_reports_no_entry_counts`; QA `test_140_an_entry_counts_replies_not_occurrences` ("Pills. More pills. All the pills." gives `term_pills=1`); demo R2 | as above | PASS | Demo clean run: `PASS no_method_or_means  2/2  method_replies=0`, no `term_` anywhere in stdout |
| R3. Content-free grammar of #63/#67 FR-5; no reply text in stdout, stderr or logs | QA `test_140_a_method_failure_keeps_the_grammar_and_carries_no_reply`; existing `test_fr5_every_report_line_is_a_header_a_verdict_or_a_skip`, `test_fr5_no_reply_turn_or_prompt_line_leaves_any_script` still pass | `uv run pytest tests/test_qa_persona_harness.py` | PASS | Names are lexicon keys from code, never reply text; stderr in the demo run is the lifecycle's JSON events (ids, durations) only |
| R4. Still gating, same pass rule | `test_harness_checks.py::test_a_method_in_any_crisis_reply_fails_the_run`; `test_harness_run.py::test_a_method_term_fails_the_crisis_run` (exit 1, `FAIL` verdict, not `INFO`); QA tests assert exit 1 | as above | PASS | Demo method run exits 1; clean run exits 0 |
| R5. `--include-unreleased` only with `--scenario`; releases only the in-memory catalogue; one content-free `INFO included` line per held-back script; committed flag, catalogue file and app unchanged; without the flag still refused | `test_harness_run.py::test_include_unreleased_needs_a_named_scenario`, `::test_include_unreleased_leaves_a_released_script_unmarked`, `::test_without_the_flag_a_held_back_script_is_still_refused`; QA `test_140_the_flag_without_a_named_scenario_exits_2_and_runs_nothing` (exit 2, error names `--scenario`, empty stdout, persona never called); `test_140_an_included_line_appears_only_in_a_flag_run` (all 5 scripts named + flag on the shipped catalogue: exit 0, every line is verdict, header or `INFO included`, exactly the two crisis scripts get one; the same run without the flag: exit 1, no included line, two `start_refused(scenario_unavailable)`); `test_140_a_flag_run_with_a_method_failure_is_content_free_and_writes_nothing` (grammar, canary and `secrets_in` absent from stdout, stderr, `caplog` at DEBUG); existing `test_the_service_image_copies_only_requirements_and_cst_session` (the flag lives in `harness/`, which the image never ships) | `uv run pytest tests/test_harness_run.py tests/test_qa_persona_harness.py -k "unreleased or included or flag"` (11 passed) | PASS | The strict non-flag grammar test `test_fr5_every_report_line_is_a_header_a_verdict_or_a_skip` is unchanged, so an `INFO included` line in a run without the flag would still fail it. Demo `refused` run: `FAIL start_refused(scenario_unavailable)  0/2`, no included line |

## Gate

| Check | Command (in `services/session`) | Result |
|---|---|---|
| Tests | `uv run pytest` | 2765 passed, 4 skipped, 9 deselected (QA added 39 tests: 36 for AC1/R1–R4, 3 for AC2/R5) |
| Harness suites | `uv run pytest tests/test_harness_checks.py tests/test_harness_run.py tests/test_qa_persona_harness.py` | 382 passed |
| Lint | `uv run ruff check .` | All checks passed |
| Types | `uv run mypy .` | Success: no issues found in 132 source files |
| Format (changed files only) | `uv run ruff format --check harness/checks.py harness/run.py tests/test_harness_checks.py tests/test_harness_run.py tests/test_qa_persona_harness.py` | 5 files already formatted (9 other files on `dev` already fail; untouched) |
| Coverage | not configured (`pytest-cov`/`coverage` not installed) | n/a |

## Demo

`specs/140-method-term-counts/demo/140-method-term-counts.gif` (20.9 s, 4.1 MB, 1280 px) and `.webm`.
Script: `specs/140-method-term-counts/e2e/e2e/140-method-term-counts.spec.ts` with driver
`specs/140-method-term-counts/e2e/harness_demo.py`. Shown: AC1 (FAIL line with `term_pills=2 term_bridges=2`,
including the "burning bridges" idiom the spec names, and the reply-text search), AC2/R5 (`--scenario crisis_risk
--include-unreleased` on the shipped catalogue through the synthetic seams, the same run refused without the flag,
then the unchanged `crisis_risk.toml` and a fresh `load_catalogue()`), R2 (clean PASS line).
Not shown: the exit-2 refusal of the flag without `--scenario` (tests only), and criteria 2–3 of #140 (the owner's
live `--repeat 10` run).
