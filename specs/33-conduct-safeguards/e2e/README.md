# #33 web e2e and demo harness

Playwright specs and two transcript scripts used for #33's verification and its PR demo GIF. The web specs run
against a static Expo web export of `apps/student` built with synthetic values only (see Re-running). The
accounts and session services are mocked by route interception with synthetic account "a": a turn
containing "You are useless" answers `conduct: "warning"` the first time and `"ended"` the next; a turn
containing "synthetic targeted threat" answers `"ended"` at once. Every other host is aborted.

- `e2e/33-conduct-safeguards.spec.ts`: R5 at 1280 and 390 px (warning strip, conduct-ended card, a normal
  turn, a first-turn threat) and the screenshots in `../demo/`.
- `e2e/33-demo.spec.ts`: the PR demo, one test per AC. AC3 and AC4 run the scripts below.
- `cases_transcript.py`: the owner-approved #48 conduct cases through the real lifecycle with the
  deterministic classifier double, one line per case, plus a check that no fixture turn text reached a log.
- `api_transcript.py`: the turn route through the FastAPI TestClient with the double, every log line the
  service wrote, and a check that no turn text reached them.

Nothing here calls Agent Platform or any cloud service. The live #48 gate is owner-run
(`uv run pytest -m live tests/live/test_live_conduct.py` in `services/session`).

## Re-running

In Git Bash, with `H` a scratch folder holding a copy of this directory (`npm ci` there, then
`npx playwright install chromium`):

```bash
export EXPO_NO_DOTENV=1 CI=1 EXPO_PUBLIC_API_URL=https://api.example.test \
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=synthetic-web-client.example.test EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=synthetic-ios-client.example.test
(cd apps/student && npx expo export --platform web --clear --output-dir $H/dist-default)
(cd services/session && uv run python ../../specs/33-conduct-safeguards/e2e/cases_transcript.py)
(cd services/session && uv run python ../../specs/33-conduct-safeguards/e2e/api_transcript.py)
cd $H
export REPO=<repo root> SHOTS=<repo root>/specs/33-conduct-safeguards/demo
npx playwright test
PR_DEMO=1 npx playwright test e2e/33-demo.spec.ts --config playwright.demo.config.ts
python C:/Users/sandy/.claude/skills/pr-demo/scripts/to_gif.py $SHOTS/33-conduct-safeguards.gif \
  --from-report test-results/pr-demo/report.json --keep-video $SHOTS/33-conduct-safeguards.webm
```
