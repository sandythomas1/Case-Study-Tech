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

## QA retest after fix round 1 (2026-12-11, 0b4c16e plus QA test additions)

QA ran the 40 regressions from round 1 and they pass, so G1–G4 are closed for every spelling reported in round 1. The one-character-quote observation is also closed: `e`, `I` and `Th` fail, and `in` and `Thanks` pass.

QA then probed `GradingApplication.grade` with no contextual validator, using 41 new bypass attempts and 32 ordinary sentences of counseling feedback. Real new cases became round-2 tests in `tests/test_qa_grounding_gaps.py`. Those tests are plain, not xfail, and fail until fixed.

| Item | Evidence | Result |
| --- | --- | --- |
| **AC1** A fabricated turn reference rejects the report | Structured citations: 40 tests in `test_grounding.py` and `test_citation_only.py`, plus Playwright AC1. Prose, round 1: 16 of 16 rejected. Prose, round 2: `test_round2_fabricated_prose_turn_reference_rejects_the_report` has 6 cases that still ship as `narrative_only`: `turn (47)`, `(T 47)`, `turn n° 47`, `message forty-seven`, an Armenian `ս` for u and a Cyrillic `г` for r. Circled, superscript and full-width digits and the full-width word "turn" are rejected. | PASS for structured citations and the common prose spellings. **6 residual prose bypasses (Low).** |
| AC1/AC2 Invented inline quotation | Round 1: 7 of 7 rejected. `test_round2_invented_inline_quotation_rejects_the_report` has 5 marks that still pass: `ˮ` U+02EE, `ʻ` U+02BB, `〃` U+3003, `ʹ` U+02B9, and the ornament quotes U+1F676/7. `⹂` and `﹁﹂` are rejected. `ˈ` U+02C8 also passes, but it is a stress mark rather than a plausible quotation mark, so it has no test. | **5 residual (Low).** |
| **AC2** Every example in a valid report links to an existing turn | `test_traceable_citations_without_verdict_deliver_narrative_without_numbers` (3 scenarios), the word-edge excerpt tests and Playwright AC2. Observation: an excerpt may begin or end at an apostrophe, so `t your idea` and `wasn` trace from "wasn't your idea". The text is verbatim, so nothing is fabricated. | PASS |
| **AC3** MITI never appears as a score label | Score labels come only from the rubric (Playwright AC3: Beginning–Advanced). Prose round 1: 9 of 9 rejected. Dotless `ı`, math bold and spaced lowercase are also rejected. `test_round2_instrument_name_variants_reject_the_report` has 5 that pass: small-capital `ɪ`, Cherokee lookalikes, plural `MITIs`, glued prefix `theMITI`, and `Treatment-Integrity` with a hyphen. | PASS for labels. **5 residual prose variants (Low).** |
| Owner decision, no numbers | Report fields: PASS, by `test_numbers_never_appear_without_an_affirmative_verdict` and the Playwright owner-decision test. Prose round 1: 4 of 4 rejected. `test_round2_citation_only_narrative_never_carries_a_numerical_result` has 4 that still ship: "Your empathy was a 4.", "You earned a 4 on reflections.", "Empathy: 4." and "You earned 3.5 points for empathy." | **4 residual (Low–Medium):** a score can still appear in narrative prose. |
| Over-rejection | `test_round2_ordinary_feedback_wording_still_delivers_the_narrative` has 11 cases that pass: an open question, reflections, ambivalence, sustain talk, MI spirit, OARS, a scaling question, "an average of two", "three of your five", developing rapport, and a consistent level of warmth. `test_round2_ordinary_feedback_wording_is_not_rejected` has **5 that fail the whole report**: "Your first response to the client's frustration was calm." and "In the first exchange you built rapport." (ordinals, `evidence_check`), "Try to turn one closed question into an open question." (the verb *turn*, `evidence_check`), "Use an importance rating to explore the client's motivation." (an MI importance ruler, `grading`, from the existing `rating` deny-list), and "Help the client enact one small change this week." (the bare word `enact` is in `BANNED_LABEL_TERMS`; "enacted" passes). | **5 false rejections (Medium for the first three, Low for the pre-existing two).** |

The 106 tests in `test_prose_grounding.py` and the round-1 QA regressions all pass. `fold` closes the Cyrillic and Greek gap, but other scripts such as Armenian, Cherokee and IPA small capitals are not in `_CONFUSABLES`. The detectors remain deny-lists. Each residual above is improbable model output, except the "was a 4" and "earned a 4" phrasings.

| Command | Result |
| --- | --- |
| `services/grading`: `uv run --locked pytest -q` | 590 passed, 25 failed. All 25 are QA round-2 regressions. |
| `uv run --locked pytest -q tests/test_prose_grounding.py tests/test_citation_only.py tests/test_grounding.py` | 196 passed |
| `uv run --locked pytest -q tests/test_qa_grounding_gaps.py` | 51 passed (40 from round 1 and 11 round-2 controls), 25 failed (round 2) |
| `uv run --locked ruff check .` / `mypy .` | All checks passed / no issues in 32 source files |
| repo root: `python -m unittest discover -s scripts/ci/tests` | 439 tests OK |
| `check_synthetic_fixtures.py`, `check_report_contract.py`, `check_anchor_spec.py` | passed (1344 files, 35 allowlisted), valid, valid and current |
| Playwright, normal and `PR_DEMO=1` | 4 passed. The owner-decision summary was compacted so that the receipt line sits above the caption bar, confirmed on the last frame. |
| Demo | `demo/036-grounding-validator.gif` (18.5 s, 1.05 MB, 1280 px, 10 fps) plus `.webm` |

## Fix round 2 (2026-12-11, on 0b4c16e)

Final round. All 76 tests in `test_qa_grounding_gaps.py` pass, including the 25 round-2 regressions and 11 round-2 controls. No test is marked xfail. I didn't delete or loosen any QA test or control. The residuals left on purpose are listed in `review.md` under "Accepted residuals".

| Priority | Change | Evidence | Result |
| --- | --- | --- | --- |
| P1, false rejections | Ordinal words are prose again. A number word counts as a turn only after "turn" with a determiner or preposition before it. #35's ban on bare "score" or "rating" applies only with a nearby digit outside a range. ENACT and EQUIP count only as capitalized acronyms or in a score context. The prompt allows ordinal wording. | `test_round2_ordinary_feedback_wording_is_not_rejected` (5), `test_round2_ordinary_feedback_wording_still_delivers_the_narrative` (11), and `test_prose_grounding.py::test_ordinary_counseling_feedback_still_delivers_the_narrative` (45, including counts, ranges, "one of five siblings", "a consistent level" and "a 4-minute pause") | PASS |
| P2, excerpt cuts that change meaning | `policy._in_word`: an apostrophe or hyphen between letters is inside the word. | `test_excerpts_cut_at_an_apostrophe_or_hyphen_change_meaning_and_fail` ("suicidal", "t want to hurt myself", "wasn", "m feeling non", "non") and `test_whole_words_with_apostrophes_and_hyphens_are_citable` (4) | PASS |
| P3, numbers in narrative prose | New rules: "was a 4", "earned a 4", category stem plus colon plus value ("Empathy: 4"), decimal points, "rate you a 4", capitalized "at an Emerging level", "at Developing level", "level-4", "level IV", "four of five", a five-point scale, "four stars". | `test_round2_citation_only_narrative_never_carries_a_numerical_result` (4), `test_numerical_results_in_narrative_prose_fail_grading` (26) | PASS |
| P4, low-severity spellings | Turn references: `turn (47)`, `(T 47)`, `n°`, `number:`, `numbered`, `line N`, compound number words. Blank characters become spaces. Quote marks are matched by Unicode name, plus `<<`/`>>`. Lookalikes from small capitals, dotless i, Greek `υ`→u, Armenian and Cherokee. Instrument plural, version and glued-prefix forms, and the long names. | `test_round2_*` turn, quote and instrument tests (16), `test_prose_grounding.py` turn (30×2), quote (20), instrument (20), `test_every_anchor_banned_instrument_term_fails_grading_in_prose` (15) | PASS |

The security recheck script (`recheck36.py`) runs 33 bypass candidates. All of them now fail except `*just keep it a secret*`, which is an accepted residual. Its four trace probes are all rejected. The slowest worst-case 500-character input takes 36 ms per detector pass: U+FDFA, which NFKC expands 18 times.

| Command | Result |
| --- | --- |
| `services/grading`: `uv sync --python 3.12 --locked` | ok |
| `uv run --locked pytest -q` | 717 passed |
| `uv run --locked pytest -q tests/test_qa_grounding_gaps.py` | 76 passed, 0 xfail |
| `uv run --locked pytest -q tests/test_prose_grounding.py` | 208 passed |
| `uv run --locked ruff check .` / `mypy .` | All checks passed / no issues in 32 source files |
| repo root: `python -m unittest discover -s scripts/ci/tests` | 439 tests OK |
| `check_synthetic_fixtures.py`, `check_report_contract.py`, `check_anchor_spec.py` | passed (1344 tracked files, 35 allowlisted), valid, valid and current |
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
