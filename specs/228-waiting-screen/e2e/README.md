# #228 web e2e and demo

One spec on top of #68's harness. Set it up as `specs/216-turn-numbers/e2e/README.md` says, copying this folder's spec instead, then:

```bash
SHOTS=<repo>/specs/228-waiting-screen/screenshots npx playwright test
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts --grep-invert @not-in-demo
```
