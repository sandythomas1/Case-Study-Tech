# #69 web e2e harness (web PDF export parity)

Copied from `specs/60-figma-fidelity/e2e`. Playwright stays out of the app by owner decision (#24), so run
it from a copy outside the repository, against a deploy-style web export of `apps/student`. Every service is
mocked by route interception (synthetic account "a"), and every other host is aborted. The report is
the `report/fixtures/v2/scored-standard.json` contract fixture. Port 8160 (`WEB_PORT` overrides).
`pdftoppm` (poppler) is optional: when it's on PATH, each PDF page is also saved as a PNG.

```bash
B=<scratch>/69-root; H=$B/specs/69-release-parity/e2e; R=<repo root>
mkdir -p $H $B/report/fixtures && cp -r specs/69-release-parity/e2e/. $H/ && cp -r report/fixtures/v1 report/fixtures/v2 $B/report/fixtures/
cd apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
REPO=$R SHOTS_DIR=$R/specs/69-release-parity/evidence npx playwright test e2e/69-web-pdf.spec.ts
```

Results and the P1–P5 write-up are in `../evidence/web-pdf.md`.

## PR demo (transcript mode)

`e2e/69-demo.spec.ts` has one test per acceptance criterion. Each test runs the real commands with argument
arrays from the repo root: the release-build checker on a locally built unsigned AAB and on a signed APK
(negative control), its unit tests, zizmor `--offline` on the release workflow, and a re-run of
`69-web-pdf.spec.ts` on port 8161. `RELEASE_AAB`, `SIGNED_APK`, `ZIZMOR` and `NESTED_WEB_PORT` override the
defaults.

```bash
cd $H && REPO=$R SHOTS_DIR=$R/specs/69-release-parity/evidence npx playwright test e2e/69-demo.spec.ts   # must pass first
PR_DEMO=1 REPO=$R SHOTS_DIR=$R/specs/69-release-parity/evidence npx playwright test e2e/69-demo.spec.ts --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py $R/specs/69-release-parity/demo/69-release-parity.gif \
  --from-report test-results/pr-demo/report.json --keep-video $R/specs/69-release-parity/demo/69-release-parity.webm
```
