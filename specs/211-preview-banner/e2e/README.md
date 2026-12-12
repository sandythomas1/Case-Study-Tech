# #211 web e2e and demo harness

One Playwright spec for #211's AC1 and its PR demo GIF, copied from the #38 harness. It runs against the
deploy-style static export of `apps/student` (`npm run export:web`, served from `apps/student/dist/web`).
Install with `npm ci` here, then `npx playwright install chromium`.

- `e2e/211-demo.spec.ts`: AC1, the sign-in card's Preview banner. Plain runs save
  `../screenshots/sign-in-card-preview-banner.png`; `PR_DEMO=1 npx playwright test e2e/211-demo.spec.ts --config playwright.demo.config.ts` records the demo.

No account and no API: Google's sign-in script is replaced by a labelled stub, and every other host is aborted.
