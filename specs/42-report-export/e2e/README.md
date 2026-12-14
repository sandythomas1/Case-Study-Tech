# #42 web e2e and demo harness

Copied from `specs/38-report-screen/e2e`. Playwright stays out of the app by owner decision (#24). Run
it from a copy outside the repository, against a synthetic preview export of `apps/student`:

```bash
H=<scratch>/42-e2e; cp -r specs/42-report-export/e2e/. $H/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
EXPO_PUBLIC_REPORT_PREVIEW=1 npx expo export --platform web --clear --output-dir $H/dist-preview
cd $H && npm ci && npx playwright install chromium
SHOTS_DIR=<repo>/specs/42-report-export/screenshots PDF_DIR=$H/pdf npx playwright test e2e/42-report-export.spec.ts
PR_DEMO=1 npx playwright test e2e/42-report-export.spec.ts -g "PR demo" --config playwright.demo.config.ts
```

All data is synthetic: a mocked accounts service and the app's own report fixtures. Every other host
is aborted.
