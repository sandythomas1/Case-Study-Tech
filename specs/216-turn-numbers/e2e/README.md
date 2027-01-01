# #216 web e2e and demo

Two specs (the demo, and QA's edge cases with the printed export), run on top of #68's harness (its mocked session and grading services, synthetic account,
static server and demo config), so nothing is copied here. Playwright stays out of the app by owner
decision (#24).

```bash
H=<scratch>/216-e2e; mkdir -p $H
cp -r specs/068-live-grading/e2e/. $H/ && rm $H/e2e/68-*.ts && cp specs/216-turn-numbers/e2e/e2e/*.ts $H/e2e/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
export REPO=<repo> SHOTS=<repo>/specs/216-turn-numbers/screenshots
npx playwright test
PR_DEMO=1 npx playwright test e2e/216-turn-labels.spec.ts --config playwright.demo.config.ts --grep-invert @not-in-demo
```
