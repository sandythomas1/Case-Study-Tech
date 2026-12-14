# #41 web e2e and demo harness

Copied from `specs/42-report-export/e2e`. Playwright stays out of the app by owner decision (#24). Run
it from a copy outside the repository, against a deploy-style web export of `apps/student`:

```bash
H=<scratch>/41-e2e; cp -r specs/41-score-history/e2e/. $H/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
SHOTS_DIR=<repo>/specs/41-score-history/screenshots npx playwright test e2e/41-score-history.spec.ts
PR_DEMO=1 npx playwright test e2e/41-score-history.spec.ts -g "AC" --config playwright.demo.config.ts
```

All data is synthetic: a mocked accounts service answers `/v1/scenarios` with a synthetic library and
`/v1/scores` with the contract fixture `report/fixtures/v1/history.json`. Every other host is aborted.
