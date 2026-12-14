# #224 web e2e and demo harness

Copied from `specs/41-score-history/e2e`. Playwright stays out of the app by owner decision (#24). Run
it from a copy outside the repository, against a deploy-style web export of `apps/student`. The
helpers read the contract fixture five folders up, so the copy keeps the repository's layout:

```bash
B=<scratch>/224-root; H=$B/specs/224-sample-scores/e2e
mkdir -p $H $B/report/fixtures/v1
cp -r specs/224-sample-scores/e2e/. $H/; cp report/fixtures/v1/history.json $B/report/fixtures/v1/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
SHOTS_DIR=<repo>/specs/224-sample-scores/screenshots npx playwright test e2e/224-sample-scores.spec.ts
PR_DEMO=1 npx playwright test e2e/224-sample-scores.spec.ts -g "AC" --config playwright.demo.config.ts
```

All data is synthetic: a mocked accounts service answers `/v1/scenarios` with a synthetic library and
`/v1/scores` with history 1.1.0 documents built from the contract fixture `report/fixtures/v1/history.json`,
its four non-crisis entries marked `sample: true` as `services/grading/tools/sample_scores.py` writes
them. Every other host is aborted. The seed tool itself is proven against the Firestore emulator
(`services/grading/tests/test_sample_scores_emulator.py`), never a live project.
