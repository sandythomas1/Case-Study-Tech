# Verification

All tested handoffs and grader responses are synthetic. The acceptance tests call the same `GradingApplication.grade` entry point consumed by the future live integration.

| #36 criterion | Evidence |
| --- | --- |
| Fabricated turns reject the report | Grading integration tests cover missing citations, fabricated turn indices, wrong speakers, invented excerpts, and numeric references in feedback prose. The failure carries `evidence_check` without report content or a score, and the score receipt stays uncalled. Playwright AC1 demonstrates the rejection. |
| Every reported example links to an existing turn | Grading integration and Playwright AC2 check the turn index, speaker, and exact substring on every strength and next step returned by the grader. |
| MITI never labels a score | Grading integration rejects literal, casing, Unicode, and separator variants. Playwright AC3 checks the developmental scale on a synthetic resistant-client report and shows the attempted instrument label rejected. |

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
