# #42 Export the feedback report to the device — verification

Branch `feature/42-report-export`, from `dev` c9bd779. Owner decision 2026-12-13: "expo-print + print
dialog (Recommended)". One HTML layout serves every platform. iOS and Android print it to a PDF with
`expo-print` and open the share sheet (`expo-sharing`). The web prints it from a hidden, script-free
frame, and the student saves it with "Save as PDF".

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC1 The exported report matches the displayed report | `tests/report/report-export-document.test.tsx` renders all 15 preview reports that carry written feedback through the app's route. Every text node in the report body must appear in the export page, in order. The exceptions are the action card and the score ring, which repeats the score as a picture. The browser check `e2e/42-report-export.spec.ts` does the same on the web export for 4 states, against the page Chromium prints to a real PDF. Captures: `screenshots/42-*-export-page.png` |
| AC2 No server-side retention | The page is built from the report in memory (`useReportExport`). The browser check counts **0 network requests** from pressing Export to the hand-off. Native deletes the app's cache copy after the share sheet closes, and also when sharing fails (`tests/report/export-native.test.ts`). The web frame is removed after printing and when the report closes, and nothing reaches web storage (`tests/web/report-export.test.ts`). The guards `tests/data-audit-guards.test.ts` and `tests/report/report-privacy.test.tsx` allow the file system and the print/share packages in `report/exportReport.ts` only |
| AC3 The leave confirmation appears and offers export first | `tests/report/report-screen.test.tsx` "offers export first in the leave dialog". The browser check confirms Export is the dialog's first button and that exporting keeps the dialog open. Capture: `screenshots/42-leave-dialog-desktop.png` |

## Checks

- `apps/student`: `npm test` 88 suites passed, 1 skipped; 2181 tests passed, 2 skipped (both skips predate this change). `npm run typecheck` and `npm run lint` are clean.
- Browser (`e2e/`, preview export, synthetic data): 5 passed.

## Review

- Policy review: ESCALATE, with no blocking finding. The owner settled both items on 2026-12-13.
  (1) The three Expo packages are accepted as on-device libraries, not data processors, so no DAT-5
  record is needed ("Accept as on-device libs (Recommended)"). (2) Leftover PDFs from a killed app
  are swept ("Sweep it on report open (Recommended)"). The native build deletes the renamed PDF and
  every `<cache>/Print/*.pdf` when a report screen opens and closes, and before each export
  (`tests/report/export-native.test.ts`).
- Security review: Low findings only. The sweep fixes the killed-app residue. The safety class
  attribute is now escaped. Focus no longer moves into the hidden print frame. The Android timing note
  stays with #69.

## Not covered here

- Native iOS and Android were not run on a device. Their PDF path is verified in #69 (PA-6). The
  native module is unit-tested with mocked `expo-print`, `expo-sharing` and `expo-file-system`.
- Android: `shareAsync` may resolve before the target app has finished reading the file, and the copy
  is deleted right after. If a target app fails to save it in #69, keep the copy until the next export
  instead.
- The web print dialog itself can't be driven from Playwright. The check records the page handed to
  the print frame and prints that page to a PDF with Chromium.
