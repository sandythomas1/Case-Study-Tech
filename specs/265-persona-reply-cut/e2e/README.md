# #265 demo harness

A transcript demo, copied from `specs/264-grading-deadline/e2e`. Playwright stays out of the app by
owner decision (#24). `reply_demo.py` drives `AgentPlatformPersona` against a fake model
(`httpx.MockTransport`) with synthetic replies: it prints the `generationConfig` the adapter sends, what
the student is shown for replies cut off at the cap (`MAX_TOKENS`) and for a finished one (`STOP`), and
the failure for a cut-off reply with no full sentence. No model, no network, no cloud call. The spec also
runs the session suite, ruff and mypy. It needs `uv` and `services/session` synced.

```bash
cd specs/265-persona-reply-cut/e2e
npm ci && npx playwright install chromium
npx playwright test
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py ../demo/265-persona-reply-cut.gif \
  --from-report test-results/pr-demo/report.json --keep-video ../demo/265-persona-reply-cut.webm
```
