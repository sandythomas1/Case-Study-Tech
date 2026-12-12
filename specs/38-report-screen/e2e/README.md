# #38 web e2e and demo harness

Playwright specs used for #38's verification and its PR demo GIF. They run against a static Expo web
export of `apps/student` (see `playwright.config.ts`): `dist-preview` is built with
`EXPO_PUBLIC_REPORT_PREVIEW=1`, and `dist-default` is the deploy-style export. Install with `npm ci`
here, then `npx playwright install chromium`.

- `e2e/38-report-screen.spec.ts`: AC1–AC4 and AC7 for every preview state at 1280 and 390 px, with axe.
- `e2e/38-default-export.spec.ts`: AC6 on the default export (`DIST=dist-default`).
- `e2e/38-demo.spec.ts`: the PR demo (`PR_DEMO=1 npx playwright test e2e/38-demo.spec.ts --config playwright.demo.config.ts`).
- `e2e/38-report-v2.spec.ts`: deliverable 2 (FR-11): the three contract v2 crisis previews at 1280 and 390 px,
  with axe.
- `e2e/38-report-live.spec.ts`: deliverable 2's PR demo (FR-11, AC5, AC6). It runs the real #35 producer and
  the Jest integration check (`integration/README.md`) and shows their output. Needs `uv` and the app's
  `node_modules`; set `REPO_ROOT` when this harness runs from a copy outside the repository.

Run from a copy outside the repository with `SHOTS_DIR=<repo>/specs/38-report-screen/screenshots` so captures
land here.

All data is synthetic: a mocked accounts service and the app's own report fixtures.
