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
