# #240 web e2e and demo

One spec, run on top of #76's harness (its mocked APIs, synthetic accounts, static server and demo
config), so nothing is copied here. Playwright stays out of the app by owner decision (#24).

```bash
H=<scratch>/240-e2e; mkdir -p $H
cp -r specs/76-admin-queue-screen/e2e/. $H/ && cp specs/240-keyboard-crisis-link/e2e/e2e/*.ts $H/e2e/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_REPORT_PREVIEW=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --output-dir $H/dist-preview
cd $H && npm ci && npx playwright install chromium
export DIST=dist-preview WEB_PORT=8240 SHOTS_DIR=<repo>/specs/240-keyboard-crisis-link/screenshots
npx playwright test e2e/240-links.spec.ts
PR_DEMO=1 npx playwright test e2e/240-links.spec.ts --config playwright.demo.config.ts --grep-invert @not-in-demo
```

The preview flag opens the app's own synthetic crisis report. The 988 site is never contacted: the test
answers for it with a placeholder page.

The new 988 tab gets its own video, listed before the app's. The GIF joins only each test's last video, the app's.
