# #253 browser checks ("Time is up" is said once)

One spec that runs in the #45 harness (`specs/45-a11y-audit/e2e`), which holds the mocked services and the
live-region recorder. Playwright stays out of the app by owner decision (#24), so run it from a copy
outside the repository. Follow the steps in that harness's README, then:

```bash
cp specs/253-time-up-once/e2e/253-time-up-once.spec.ts <harness copy>/e2e/
cd <harness copy> && npx playwright test e2e/253-time-up-once.spec.ts
PR_DEMO=1 npx playwright test e2e/253-time-up-once.spec.ts --config playwright.demo.config.ts
```
