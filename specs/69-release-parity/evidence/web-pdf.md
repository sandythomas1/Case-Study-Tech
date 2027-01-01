# #69 · Web PDF export parity (web column)

- **Run:** 2026-12-14 with `e2e/e2e/69-web-pdf.spec.ts`. The result was 1 passed, 0 failed.
- **Build:** the deploy-style web export of `apps/student`, made with synthetic `EXPO_PUBLIC_*` values and
  served on port 8160. The export code is `src/report/exportDocument.ts` and `src/report/exportReport.web.ts`,
  the same as on `dev`.
- **Browser:** Chromium (Playwright 1.65) on Windows 11.
- **Data:** fixture-based throughout. Every service is mocked. The report is the `report/fixtures/v2/scored-standard.json`
  contract fixture, sent the way the live grader would send it (`synthetic: false`). All of its text is synthetic.

## How the test works

The app prints the report from a hidden, sandboxed iframe that runs no scripts. The test does three things:

1. It records the page the app writes into that iframe (`srcdoc`).
2. It swaps the iframe's `print()` for a counter, so no dialog opens.
3. It prints the same page to PDF with Chromium at Letter and A4 (`page.pdf`, print media, backgrounds on).
   Chromium's PDF output is what the web dialog's "Save as PDF" uses.

`pdftoppm` (60 dpi) then turns each PDF page into a PNG.

## Results

| Check | Result | Evidence |
|---|---|---|
| P1 · Export opens the browser's print flow | **PASS.** One press of "Export report to device" puts the report page into the `Report export` iframe (`sandbox="allow-modals allow-same-origin"`) and calls that iframe's `print()` exactly once (`printed: 1`). In a real browser this call opens the print dialog | `web-pdf-results.json` |
| P2 · Fonts | **PASS on Windows Chromium.** The font stack is `-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`. Chrome DevTools reports **Segoe UI** for every run of text (3,123 glyphs at both sizes) and no fallback font. No glyph is missing and no empty boxes show in the PNGs. No web font is embedded, so the printing device's system font is used. Other systems were not tested: macOS and iOS should resolve to San Francisco (`-apple-system`) and Android Chrome to Roboto | `web-pdf-results.json`; PNGs |
| P3 · Page breaks | **PASS.** Both Letter and A4 have **2 pages**. Every `section` computes `break-inside: avoid`. Page 1 holds the header, the score and the whole skill profile (radar plus all six category rows). The strengths, next steps, evidence quotes, disclaimer and "About this feedback" all move together to page 2. Nothing is split or clipped, and the card borders and corners are whole at both widths. If a single section were longer than a page, `avoid` would no longer hold. That can't happen with this fixture's length | `web-report-letter-{1,2}.png`, `web-report-a4-{1,2}.png`, `*-print-media.png` |
| P4 · Content | **PASS.** All six categories A–F are present with their weights and levels, along with the overall 3.6/5, the radar, the strengths and next steps with their turn quotes, the disclaimer and the boundary line "For education and practice only. …". Every line of the PDF appears in the report on screen (compared after collapsing whitespace and ignoring case), so the PDF adds nothing the screen doesn't show. The PDF contains **no date**, and neither does the screen: the report carries none (REP-5). The screen's controls (Export, Leave report, Start a new practice) are left out | spec assertions; PNGs |
| P5 · Nothing written to disk by the app | **PASS.** During the export there was no network request and no `download` event. After the export, `localStorage`, `sessionStorage`, IndexedDB and Cache Storage are all empty. A file is written only if the student saves one from the print dialog | `web-storage-after-export.json`, `web-pdf-results.json` |

## Files

The test writes everything in this folder:

- `web-report-letter.pdf` and `web-report-a4.pdf`: the PDFs.
- `web-report-letter-1.png`, `web-report-letter-2.png`, `web-report-a4-1.png`, `web-report-a4-2.png`: the PDF pages as PNGs.
- `web-report-letter-print-media.png` and `web-report-a4-print-media.png`: screenshots of the print-media page at each paper's content width.
- `web-pdf-results.json` and `web-storage-after-export.json`: the recorded results.

## Not covered

- The real dialog in Chrome, Edge, Safari and Firefox, including their "Save as PDF" paper defaults. Headless Chromium can't drive the dialog.
- Fonts on macOS, iOS and Android browsers.
- A narrative-only report and the crisis variants. #42's `42-report-export.spec.ts` covered them for text parity.
- Native `expo-print` and the share sheet. That is #69's native column.
