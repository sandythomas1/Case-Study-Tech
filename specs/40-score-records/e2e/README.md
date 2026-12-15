# #40 demo harness (QA only)

Copied from #42. Playwright stays out of the repo by owner decision (#24). The spec runs the real #40
checks with `execFile` and shows their output; nothing is typed by hand. All data is synthetic and
lives only in the Firestore emulator.

```
npm ci
firebase emulators:exec --only firestore --project demo-casestudy-tech "npx playwright test"
```

Recording: add `PR_DEMO=1` and `--config playwright.demo.config.ts`, then encode with the pr-demo
skill's `to_gif.py`.
