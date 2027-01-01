# #245 web e2e and demo

One spec, run on top of #42's harness (synthetic fixtures, mocked services). Follow
`specs/42-report-export/e2e/README.md` to copy that folder to a scratch `$H` and build its preview export, then:

```bash
rm $H/e2e/42-*.ts && cp specs/245-export-score-size/e2e/e2e/*.ts $H/e2e/
cd $H && SHOTS_DIR=<repo>/specs/245-export-score-size/screenshots npx playwright test
PR_DEMO=1 npx playwright test --config playwright.demo.config.ts --grep-invert @not-in-demo
```
