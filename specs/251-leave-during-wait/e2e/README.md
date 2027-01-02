# #251 browser checks (going back during the wait)

One spec that runs in the #45 harness (`specs/45-a11y-audit/e2e`), which holds the mocked services. Playwright
stays out of the app by owner decision (#24), so run it from a copy outside the repository. Follow the steps in
that harness's README, then:

```bash
cp specs/251-leave-during-wait/e2e/251-leave-during-wait.spec.ts <harness copy>/e2e/
cd <harness copy> && npx playwright test e2e/251-leave-during-wait.spec.ts
PR_DEMO=1 npx playwright test e2e/251-leave-during-wait.spec.ts --config playwright.demo.config.ts --grep @demo
```
