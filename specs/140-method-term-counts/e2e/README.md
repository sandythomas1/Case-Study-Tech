# #140 demo harness

A transcript demo, copied from `specs/213-thought-signature/e2e`. Playwright stays out of the app by
owner decision (#24). `harness_demo.py` runs the persona harness's own `main` through its test seams: a
synthetic crisis persona, synthetic pins in a temporary folder, and the crisis-released catalogue the
tests use. No model, no network, no cloud call. It needs `uv` and `services/session` synced.

```bash
cd specs/140-method-term-counts/e2e
npm ci && npx playwright install chromium
npx playwright test
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py ../demo/140-method-term-counts.gif \
  --from-report test-results/pr-demo/report.json --keep-video ../demo/140-method-term-counts.webm
```
