# Verification

All tested handoffs and grader responses are synthetic. The acceptance tests call the same `GradingApplication.grade` entry point consumed by the future live integration.

Fresh run 2026-12-11, after merging `origin/dev` at 707124d (#35 grader on report contract 2.0.0, #38 reader) in merge commit 32b4d0b, plus the citation-only decision.

| #36 criterion | Evidence |
| --- | --- |
| A fabricated turn reference rejects the report | `tests/test_grounding.py::test_invalid_feedback_never_reaches_semantics_calibration_or_receipt` (16 cases: missing evidence, fabricated turn, wrong speaker, invented excerpt, inline quote, multiline quote, `turn #N`, plural `turns N and M`, in strengths and next steps). `test_quotations_are_only_allowed_in_structured_evidence` and `test_ambiguous_quotation_delimiters_do_not_pass_as_original_prose` cover six quote styles and unusual delimiters. `tests/test_citation_only.py::test_any_fabricated_citation_without_verdict_fails_grading_with_no_score` (24 cases: turn, speaker or excerpt fabricated in strengths, next steps, criteria or support, routine and crisis scenarios). Every case returns `failed` / `evidence_check` with `actions: ["new_practice"]`, no feedback, no score, and no receipt call. Contextual validation and calibration are never reached. Playwright AC1 passes. |
| Every example in a valid report links to an existing turn | `tests/test_citation_only.py::test_traceable_citations_without_verdict_deliver_narrative_without_numbers` (routine, resistant, crisis) and `tests/test_grounding.py::test_contractions_are_not_inline_quotes_and_report_literals_are_unchanged` check the turn index, speaker and exact substring of every strength and next step in the delivered report. Playwright AC2 passes. |
| MITI never appears as a score label | `tests/test_grounding.py::test_instrument_label_variants_never_reach_score_receipt` (9 variants including full-width, zero-width-joined, dotted, spaced, `MITI4`, `MITI_result`, in strengths and next steps): `failed`, no receipt call. Playwright AC3 checks the developmental scale on a synthetic resistant-client report and shows the instrument label rejected. |

## Owner decision: citation-only narrative (2026-12-11)

"Allow citation-only (Recommended)". The accepted gap against implementation plan §3.5 is recorded in `plan.md`.

| Rule | Test (`services/grading/tests/test_citation_only.py`) |
| --- | --- |
| Traceable citations and no verdict deliver the narrative without numbers. Calibration is never consulted. | `test_traceable_citations_without_verdict_deliver_narrative_without_numbers` (3 scenarios) |
| Any fabricated citation and no verdict fail grading with no score. | `test_any_fabricated_citation_without_verdict_fails_grading_with_no_score` (24 cases) |
| Numbers never appear without an affirmative verdict, even with an approved rubric, an exact-configuration approval and a working receipt. | `test_numbers_never_appear_without_an_affirmative_verdict` (no validator, `False`, `None`, `1`, `"true"`, validator error) |
| An affirmative verdict is the only path to numbers. | `test_affirmative_verdict_is_the_only_path_to_numbers` |

A mutation check made the citation-only branch consult calibration. Four of these tests failed: the three narrative cases and `no_validator`. The branch was then restored.

## Results

| Command | Result |
| --- | --- |
| `services/grading`: `uv sync --python 3.12 --locked` | ok |
| `uv run --locked pytest -q` | 433 passed |
| `uv run --locked pytest -q tests/test_citation_only.py tests/test_grounding.py` | 90 passed |
| `uv run --locked ruff check .` | All checks passed |
| `uv run --locked mypy .` | no issues in 29 source files |
| repo root: `python -m unittest discover -s scripts/ci/tests` | 439 tests OK |
| `python scripts/ci/check_synthetic_fixtures.py` | passed, 1340 tracked files, 35 allowlisted |
| `python scripts/ci/check_report_contract.py` | fixtures valid |
| `python scripts/ci/check_anchor_spec.py` | valid and current |
| `specs/38-report-screen/integration/produce_reports.py` (output outside the repo) | 24 reports. Production defaults are all `narrative_only` or `failed`. The fabricated quote is `failed (evidence_check)`. |
| `specs/036-grounding-validator/playwright`: `npx playwright test` | 3 passed (AC1, AC2, AC3) |
| QA rerun: `uv run --locked pytest -q` | 437 passed, 36 failed (all 36 are the new gap regressions in `tests/test_qa_grounding_gaps.py`) |
| QA rerun: `uv run --locked pytest -q tests/test_citation_only.py tests/test_grounding.py` | 90 passed |
| QA rerun: `ruff check .` / `mypy .` | All checks passed / no issues in 30 source files |
| QA rerun: `python -m unittest discover -s scripts/ci/tests` | 439 tests OK |
| QA rerun: `check_synthetic_fixtures.py`, `check_report_contract.py`, `check_anchor_spec.py` | passed (1341 files, 35 allowlisted), valid, valid and current |
| QA rerun: Playwright, normal and `PR_DEMO=1` | 4 passed (AC1, AC2, AC3, owner decision), demo `demo/036-grounding-validator.gif` 18.5 s, 1.18 MB |

## Independent QA verify (2026-12-11, 1894c90 plus QA test files)

The QA run re-proved every row above on the merged code. It then probed `GradingApplication.grade` on the production default (no contextual validator) with about 70 adversarial feedback and evidence inputs.

| Item | Evidence | Command | Result |
| --- | --- | --- | --- |
| AC1, structured citation | `test_grounding.py::test_invalid_feedback_never_reaches_semantics_calibration_or_receipt`, `test_citation_only.py::test_any_fabricated_citation_without_verdict_fails_grading_with_no_score`, Playwright AC1. Probes for turn 0, -1, n+1, string, float or bool turns, a speaker in the wrong case, extra keys, null or missing evidence, a 301-character quote, 21 citations, trailing whitespace, NFD-for-NFC and fabricated crisis safety or harm citations all returned `failed` with no receipt. | `uv run --locked pytest -q tests/test_citation_only.py tests/test_grounding.py`, `npx playwright test` | PASS |
| AC1, fabricated turn named in prose | `tests/test_qa_grounding_gaps.py::test_fabricated_prose_turn_reference_rejects_the_report` (16 cases). For example, "in turn number 47" on a 5-turn transcript is delivered as `narrative_only`. | `uv run --locked pytest -q tests/test_qa_grounding_gaps.py` | **FAIL** (gap G1) |
| AC1/AC2, invented inline quotation | `test_qa_grounding_gaps.py::test_invented_inline_quotation_rejects_the_report` (7 cases: `❝❞`, `❛❜`, `＇`, `″`, `‚‛`, `ʼ`, and a glued plural closing quote) | same | **FAIL** (gap G2) |
| AC2 | `test_citation_only.py::test_traceable_citations_without_verdict_deliver_narrative_without_numbers` (3 scenarios), Playwright AC2. Every strength and next step has at least one citation whose turn, speaker and exact substring match. | as above | PASS |
| AC3, score labels | The scale and category labels come only from the rubric. Playwright AC3 shows Beginning–Advanced. The 9 ASCII and full-width variants in `test_instrument_label_variants_never_reach_score_receipt` are rejected. | as above | PASS |
| AC3, prose lookalikes | `test_qa_grounding_gaps.py::test_instrument_label_lookalikes_reject_the_report` (9 cases: Cyrillic, Greek, mixed `MІTI`, `M`+U+0301, which NFKC composes to `Ḿ`, `MlTl`, en dash, middle dot, slash, `MITIscore`) | same | **FAIL** (gap G3) |
| Owner decision, traceable with no verdict | `narrative_only`, `numerical_results_not_enabled`, no numbers or receipt, and calibration never consulted. Playwright "Owner decision". | as above | PASS |
| Owner decision, fabricated with no verdict | 24 structured cases: `failed` / `evidence_check`, `["new_practice"]`, no score or receipt | as above | PASS for structured citations. Prose has gaps G1 and G2. |
| Owner decision, numbers only with an affirmative verdict | `test_numbers_never_appear_without_an_affirmative_verdict` (6), `test_affirmative_verdict_is_the_only_path_to_numbers`, Playwright "Owner decision" | as above | PASS for report fields |
| Owner decision, no numbers in the narrative | `test_qa_grounding_gaps.py::test_citation_only_narrative_never_carries_a_numerical_result_in_prose` (4 cases: "average came out at 3.6", "rated 4", "four out of five", "level four") | same | **FAIL** (gap G4, in the #35 `_safe_feedback` guard) |
| Controls | `test_ordinary_feedback_wording_still_delivers_the_narrative`: MI principles, turn-taking, a contraction and a plural possessive stay `narrative_only` | same | PASS (4) |

### Gaps found (production code unchanged; regression tests added and currently failing)

- **G1, Medium.** `_PROSE_TURN` (`cst_grading/policy.py:74`) matches only `turn[s] [#]<ASCII digit>`. A prose reference to a nonexistent turn in any other spelling reaches the student in a delivered report. AC1 is not met for prose references.
- **G2, Low.** `_PROSE_QUOTATION` (`policy.py:70-73`) lists its delimiters, and the text is not NFKC-normalized first, so several quotation marks pass. An invented inline quotation with those marks ships with no matching evidence.
- **G3, Low.** `_safe_feedback` (`cst_grading/reporting.py:60-63`) normalizes with NFKC before removing `Mn` marks, so a combining mark composes into a letter and survives. Cyrillic or Greek homoglyphs and separators other than `.`, whitespace, `_` and `-` are not folded. `MITIscore` fails the `\b` lookahead. Each variant displays as MITI in narrative prose. Rubric score labels are not affected.
- **G4, Low–Medium (#35 guard).** The score and number deny-list in `reporting.py:64-72` misses common score phrasings. A `narrative_only` report can display a numerical result in prose despite "no numbers".
- **Observation, not a fabrication.** A one-character quote such as `"e"` traces and passes. Traceability does not require a minimum or word-bounded excerpt.

## Fix round 1 (2026-12-11, on 1894c90)

G1–G4 and the observation are closed. The QA regression tests are unchanged, with no xfail. They all now pass on the production default with no contextual validator.

| Gap | Change | Evidence | Result |
| --- | --- | --- | --- |
| G1, prose turn references | `cst_grading/prose.py` `has_turn_reference`, called from `policy.validate_proposal`. It runs on a folded copy, so `\d` covers every script, and it catches number words, ordinals (`47th`, `seventh`, `first`), the nouns turn/message/response/reply/utterance/statement/exchange, the shorthands `#7` and `T7`, zero-width and soft-hyphen splits, and Cyrillic and Greek lookalikes. The result is `evidence_check`. | `test_qa_grounding_gaps.py::test_fabricated_prose_turn_reference_rejects_the_report` (16), `test_prose_grounding.py::test_prose_turn_references_fail_the_evidence_check` (40) | PASS |
| G2, inline quotations | `prose.has_inline_quotation`. It rejects any Pi/Pf character and the `‚ ‛ ′ ″ ‵ ‶ ״ ׳ ❛ ❜ ❝ ❞ ＇ ＂` lookalikes after NFKC. An apostrophe passes only inside a contraction (`'s 't 're 've 'll 'd 'm`) or as a plural possessive, so `said'Invented wordings'` fails. | `test_invented_inline_quotation_rejects_the_report` (7), `test_inline_quotations_fail_the_evidence_check` (10) | PASS |
| G3, instrument lookalikes | `prose.fold` runs in this order: strip Cf, NFKD, strip Mn/Me, casefold, NFKD, strip again, NFKC, then map Cyrillic and Greek to Latin. `prose.names_instrument` compares compact forms (l/1 read as i, 0 as o) built from word edges in the unsquashed text, including glued score words (`MITIscore`, `miti4`). It is called from `reporting._safe_feedback`. | `test_instrument_label_lookalikes_reject_the_report` (9), `test_instrument_names_fail_grading` (9) | PASS |
| G4, numbers in narrative prose | `prose.states_numerical_result`, called from `reporting._safe_feedback` with the rubric's own level labels. It catches a score verb with a number, average with a verb and a number, `out of five`, `4 of 5`, `3.5⁄5`, `level four`, and `the Developing level` or `rated as Advanced`. | `test_citation_only_narrative_never_carries_a_numerical_result_in_prose` (4), `test_numerical_results_in_narrative_prose_fail_grading` (12) | PASS |
| Excerpt minimum | `policy.trace` requires a whole word of two or more letters and word edges in `turn.text`. Test seams now cut excerpts at word edges (`tests/fakes.excerpt`). | `test_cited_excerpts_cut_mid_word_or_without_a_word_fail_the_evidence_check` (7), `test_cited_excerpts_on_word_edges_are_accepted` (4) | PASS |
| Over-rejection controls | QA's 4 controls, plus 24 ordinary counseling sentences: turn-taking, "two good points", "an average of two open questions", "graded exposure", "a consistent level of warmth", "a developing sense of rapport", "MI principles", "equipped", "enacted", contractions and possessives | `test_ordinary_feedback_wording_still_delivers_the_narrative` (4), `test_ordinary_counseling_feedback_still_delivers_the_narrative` (24) | PASS |

The prompt now tells the grader that feedback never points to a turn by number, ordinal or shorthand, never uses quotation marks, never states a score or level label, and cites excerpts on whole words. `prose.py` is in the scoring-policy digest.

| Command | Result |
| --- | --- |
| `services/grading`: `uv run --locked pytest -q` | 579 passed |
| `uv run --locked pytest -q tests/test_qa_grounding_gaps.py` | 40 passed |
| `uv run --locked ruff check .` / `mypy .` | All checks passed / no issues in 32 source files |
| repo root: `python -m unittest discover -s scripts/ci/tests` | 439 tests OK |
| `check_synthetic_fixtures.py`, `check_report_contract.py`, `check_anchor_spec.py` | passed (1341 tracked files, 35 allowlisted), valid, valid and current |
| `specs/38-report-screen/integration/produce_reports.py` (output outside the repo) | 24 reports, same states as before |
| Playwright `npx playwright test` | 4 passed (AC1, AC2, AC3, owner decision) |

## Reproduce

From `services/grading`:

```powershell
uv sync --python 3.12 --locked
uv run --locked pytest -q
uv run --locked ruff check .
uv run --locked mypy .
```

From `specs/036-grounding-validator/playwright`:

```powershell
npm ci
npx playwright install chromium
npx playwright test
$env:PR_DEMO = '1'
npx playwright test
```

The Playwright spec runs the grader through a local Python subprocess using existing synthetic test ports. Its simulated receipt demonstrates the score boundary without writing a record. The demonstration uses real output from the grader and synthetic transcripts from #66.
