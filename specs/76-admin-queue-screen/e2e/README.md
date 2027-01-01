# #76 web e2e and demo harness

Copied from `specs/41-score-history/e2e`. Playwright stays out of the app by owner decision (#24). Run
it from a copy outside the repository, against a deploy-style web export of `apps/student`:

```bash
H=<scratch>/76-e2e; mkdir -p $H; cp -r specs/76-admin-queue-screen/e2e/. $H/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
SHOTS_DIR=<repo>/specs/76-admin-queue-screen/screenshots npx playwright test e2e/76-admin-queue.spec.ts --workers=3 --fully-parallel
WEB_PORT=8177 PR_DEMO=1 npx playwright test e2e/76-demo.spec.ts --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py <repo>/specs/76-admin-queue-screen/demo/76-admin-queue-screen.gif \
  --from-report test-results/pr-demo/report.json --keep-video <repo>/specs/76-admin-queue-screen/demo/76-admin-queue-screen.webm
```

Export again after any change to the app: the tests run the exported build, not the source.

`e2e/support/admin.ts` is a small stateful stand-in for the #73 admin API. Every name is synthetic, every
email is under example.com, and every host other than the local server, the mocked API and the Google stub
is aborted. On web the sign-in lives in memory, so a "direct visit" while signed in is a history navigation
inside the running app; a full page load while signed out is a separate test.
