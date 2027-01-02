# #241 web e2e harness (keyboard focus after a button that waits)

Copied from the #45 harness. Playwright stays out of the app by owner decision (#24), so run this from a
copy outside the repository against a deploy-style web export. Port 8241. Every service is mocked by route
interception with synthetic account "a", and every other host is aborted.

```bash
B=<scratch>/241-root; H=$B/specs/241-busy-button-focus/e2e
mkdir -p $H $B/report/fixtures && cp -r specs/241-busy-button-focus/e2e/. $H/ && cp -r report/fixtures/v1 report/fixtures/v2 $B/report/fixtures/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
npx playwright test                # the checks
PROBE=1 npx playwright test        # only prints where focus lands; used to reproduce the cases on `dev`
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts --grep @demo
```
