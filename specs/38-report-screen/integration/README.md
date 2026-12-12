# Producer integration check (#38 deliverable 2: FR-13, AC5, AC6)

Proves that the reports the live #35 grading producer writes are read and drawn by the student app,
before any route or handoff exists (#68 owns that). Nothing here touches a network, and no generated
report is ever committed: the reports go to a folder outside the repository.

1. **Produce.** `produce_reports.py` drives the real producer (`cst_grading/application.py`,
   `reporting.py`, `calibration.py`) on the synthetic #66 handoff fixtures, with the fake grader, #37
   crisis assessor, #36 evidence validator and #40 receipt from `services/grading/tests/fakes.py`. It
   runs 12 cases twice:
   - `production-defaults`: the rubric as it is (not approved), an empty #47 approval registry, no
     evidence validator and no receipt. Only the crisis assessor is injected (and one case leaves it
     out, which fails as `grading`).
   - `test-approval`: a test-only approved rubric and one exact-configuration #47 approval per
     scenario, with the fake evidence validator and receipt.
2. **Read and draw.** `apps/student/tests/report/producer-integration.test.tsx` reads every report
   with a deploy build's reader (synthetic reports refused), opens it on the real `/library/report`
   route, and searches the screen for any number. It is skipped unless `REPORT_INTEGRATION_DIR` is
   set. It prints one row per report: file, state, accepted or refused, numbers shown.

It fails if any report is refused, if numbers show on a report without an overall, or if any
`production-defaults` report shows a number.

## Run (PowerShell, from the repository root)

```powershell
$out = Join-Path $env:TEMP 'cst-producer-reports'   # any folder outside the repository
Push-Location services/grading
uv run python ../../specs/38-report-screen/integration/produce_reports.py $out
Pop-Location
Push-Location apps/student
$env:REPORT_INTEGRATION_DIR = $out
npx jest --selectProjects native --testPathPatterns producer-integration
Remove-Item Env:REPORT_INTEGRATION_DIR
Pop-Location
Remove-Item -Recurse -Force $out
```

The producer script refuses an output folder inside the repository. The grading service writes its
own content-free log lines (event names and synthetic session ids only) while it runs; the table
follows them.

## States the producer can't reach

`pending` is the app's own state while it waits, and the failure reasons `lost_content`, `speech`,
`conduct`, `persona` and `connectivity` come from the session service or the app, not the grader
(contract §6, §9). The contract fixtures and `tests/report/report-screen.test.tsx` cover them.
