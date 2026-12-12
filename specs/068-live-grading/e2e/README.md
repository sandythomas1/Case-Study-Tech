# #68 web e2e and demo harness

Playwright specs for #68's verification and its PR demo GIF (copied from #33; Playwright stays out of the
repo by owner decision, #24). The web specs run against a static Expo web export of `apps/student` built with
synthetic values only. The accounts and session services are mocked by route interception with synthetic
account "a"; `/v1/sessions/end` answers what each test sets (a graded `cst.report`, built from
`report/fixtures/v2/narrative-only.json` with `synthetic: false`, or an unscored reason). Every other host is aborted.

- `e2e/68-live-grading.spec.ts`: at 1280 and 390 px, a delivered narrative_only report opening on
  `/library/report` with nothing in the URL or storage (AC2, R5), a refused document showing the reader's failure
  path (AC2), the grading-failed card (AC5, R7), End session disabled while a turn is sending (R9); then R10
  (`grading_unavailable` keeps today's words) and a probe that a double-click on the end confirmation sends one
  `/end`. Captures go to `../screenshots/`.
- `e2e/68-demo.spec.ts`: the PR demo, one test per AC. AC2 and AC5's client half run in the browser; AC1 and AC3–AC7
  show the real verbose pytest output of `services/grading/tests/test_live_integration.py`,
  `services/session/tests/test_lifecycle_grading.py` and `services/session/tests/test_session_end_api.py`, run
  once before recording.

## Re-running

In PowerShell, with `$H` a scratch folder holding a copy of this directory (`npm ci` there, then
`npx playwright install chromium`) and `$R` the repo root:

```powershell
$env:EXPO_NO_DOTENV='1'; $env:CI='1'; $env:EXPO_PUBLIC_API_URL='https://api.example.test'
$env:EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID='synthetic-web-client.example.test'; $env:EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID='synthetic-ios-client.example.test'
cd $R/apps/student; npx expo export --platform web --clear --output-dir $H/dist-default
cd $H; $env:REPO=$R
npx playwright test
$env:PR_DEMO='1'; npx playwright test e2e/68-demo.spec.ts --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py $R/specs/068-live-grading/demo/068-live-grading.gif `
  --from-report test-results/pr-demo/report.json --keep-video $R/specs/068-live-grading/demo/068-live-grading.webm
```
