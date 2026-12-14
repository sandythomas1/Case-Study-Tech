# #60 web e2e harness (fidelity captures, navigation, regressions, demo)

Copied from the #224, #68, #42, #38 and #33 harnesses. Playwright stays out of the app by owner
decision (#24), so run this from a copy outside the repository against a deploy-style web export. Port 8160.
Every service is mocked by route interception with synthetic account "a", and every other host is aborted.
The browser's live voice adapter (#219) runs against a synthetic tone microphone (`support/flow.ts`
`installMicrophone`). No real microphone, account or service is used.

```bash
B=<scratch>/60-root; H=$B/specs/60-figma-fidelity/e2e; R=<repo root>
mkdir -p $H $B/report/fixtures && cp -r specs/60-figma-fidelity/e2e/. $H/ && cp -r report/fixtures/v1 report/fixtures/v2 $B/report/fixtures/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
SHOTS_DIR=$R/specs/60-figma-fidelity/captures npx playwright test e2e/60-captures.spec.ts
REPO=$R npx playwright test e2e/60-navigation.spec.ts e2e/60-regressions.spec.ts e2e/60-figma-fidelity.spec.ts
node compose.mjs $R/docs/design/figma-reference/captures $R/specs/60-figma-fidelity/captures <outdir>   # side-by-side pairs
PR_DEMO=1 REPO=$R npx playwright test e2e/60-figma-fidelity.spec.ts --config playwright.demo.config.ts
```
