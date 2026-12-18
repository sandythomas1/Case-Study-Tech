# #45 web accessibility audit harness

Copied from `specs/224-sample-scores/e2e`, `specs/068-live-grading/e2e` and `specs/33-conduct-safeguards/e2e`
(same mocks and contracts; nothing new). Playwright stays out of the app by owner decision (#24). Run it from a
copy outside the repository, against a deploy-style web export of `apps/student`. The helpers read the contract
fixtures five folders up, so the copy keeps the repository's layout.

- `e2e/45-keyboard-flow.spec.ts`: R1. The core flow with the keyboard only (desktop, phone width, access
  states). Every Tab stop is checked for a visible focus indicator, 3:1 ring contrast and 2.4.11; dialogs must
  trap Tab, close on Escape and return focus. Tab paths go to `results/tab-order-*.md`.
- `e2e/45-announcements.spec.ts`: R3 and R4. Timer warnings, conduct warning and ending, client replies and every
  error state reach a live region or take focus (`results/announced-*.txt`); text practice works with no audio
  and with the microphone refused.
- `e2e/45-wcag-axe.spec.ts`: R2 and R5. axe-core (wcag2a/2aa/21a/21aa/22aa + best practice) on 29 states at
  1280x800 and 390x844, 2.5.8 target sizes, the Chromium accessibility tree per state (`results/aria/`), and
  320 px reflow, 200% zoom and text-spacing spot checks. Writes `AXE_MD` (the raw results summary).
- `e2e/45-a11y-audit.spec.ts`: the PR demo, one test per AC (AC3 reads the axe spec's results, so run that first).

```bash
B=<scratch>/45-root; H=$B/specs/45-a11y-audit/e2e; R=<repo>
mkdir -p $H $B/report/fixtures
cp -r $R/specs/45-a11y-audit/e2e/. $H/; cp -r $R/report/fixtures/v1 $R/report/fixtures/v2 $B/report/fixtures/
cd $R/apps/student
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
npx expo export --platform web --clear --output-dir $H/dist-default
cd $H && npm ci && npx playwright install chromium
export SHOTS_DIR=$R/specs/45-a11y-audit/screenshots RESULTS_DIR=$R/specs/45-a11y-audit/results AXE_MD=$R/specs/45-a11y-audit/axe-results.md
npx playwright test e2e/45-wcag-axe.spec.ts e2e/45-keyboard-flow.spec.ts e2e/45-announcements.spec.ts e2e/45-a11y-audit.spec.ts
PR_DEMO=1 npx playwright test e2e/45-a11y-audit.spec.ts --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py $R/specs/45-a11y-audit/demo/45-a11y-audit.gif \
  --from-report test-results/pr-demo/report.json --keep-video $R/specs/45-a11y-audit/demo/45-a11y-audit.webm
```

All data is synthetic: synthetic accounts `a`/`b`/`c`, the two shipped scenarios, the v2 narrative-only
report sent as a live grader would (#68), and the v1 history fixture (#41). Google's sign-in script is replaced
by a stub button, so Google's own iframe button is not judged. Every other host is aborted; traces, HARs and
failure screenshots are off. The microphone is refused or audio removed with init scripts (no device prompts).
