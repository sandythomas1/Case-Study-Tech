# #264 demo harness

A transcript demo, copied from `specs/140-method-term-counts/e2e`. Playwright stays out of the app by
owner decision (#24). `deadline_demo.py` prints the AD-3 timeout chain from the code constants and
`infra/session-grading/main.tf`, and runs real grades through `GradingApplication` and
`AgentPlatformGrader` at their production deadlines, with a fake model (`httpx.MockTransport`) on the
virtual clock from `services/grading/tests/test_qa_deadline_virtual_clock.py`. No model, no network,
no cloud call. The spec also runs the grading suite, ruff and mypy. It needs `uv` and
`services/grading` synced.

```bash
cd specs/264-grading-deadline/e2e
npm ci && npx playwright install chromium
npx playwright test
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts
python ~/.claude/skills/pr-demo/scripts/to_gif.py ../demo/264-grading-deadline.gif \
  --from-report test-results/pr-demo/report.json --keep-video ../demo/264-grading-deadline.webm
```
