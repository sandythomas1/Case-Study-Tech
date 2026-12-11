# Tasks: 38-report-screen (#38)

Status: done (deliverable 1 merged in PR #194; deliverable 2 on feature/38-report-live, 2026-12-11)

Rules: test-first; TypeScript strict, no `any`; every student-visible string in `src/report/copy.ts`
keyed by ui.md's W-numbers with its source; recommended owner options in `src/report/decisions.ts`;
the display keeps nothing (FR-7). Scope is deliverable 1 (fixture-based presentation). Live #35
integration and the production numerical gate (AC5, the rest of AC6) are deliverable 2.

- [x] T1 @implementer: Report reader `src/report/readReport.ts` and types `src/report/contract.ts` (FR-1,
  contract §9). Accepts `1.x.y` and ignores unknown optional fields and unknown action/limitation codes;
  refuses another major, a non-semver version, an unknown contract or state, `synthetic: true` unless the
  build allows it, and any document it would have to guess about (missing crisis safety, wrong overall
  role, percent or two-decimal display, level off the scale, quote outside the transcript, forbidden
  numbers in `narrative_only` or `insufficient_evidence`, and so on). Tests: `tests/report/read-report.test.ts`.
- [x] T2 @implementer: Copy module `src/report/copy.ts` (FR-9): W1–W84 (W11 omitted: the ring is always
  hidden), the §3 leave-dialog and export-notice words, the ring caption and the no-report card. Domain
  review wording applied to W4, W14, W17, W18, W19, W24, W35–W37, W43 and the crisis/saved dialog body.
  Each string marked `settled: <source>`, `PROPOSED — owner decision n` or `PROPOSED — domain review`.
- [x] T3 @implementer: Owner decisions 1, 3, 4 and 5 as one-line flags in `src/report/decisions.ts`
  (recommended options on); decisions 2, 6 and 7 are wording in the copy module.
- [x] T4 @implementer: Shared presentation fixes (#58 components): `ScoreRing` caption ("of 5", RISK-05),
  `ScoreHero` `labelIsHeading` + `ringCaption`, `CategoryRow` `weightText` ("20% weight") + `spokenLabel`
  (W31). Tests added to `tests/presentation/report.test.tsx`.
- [x] T5 @implementer: Report view `src/report/ReportScreen.tsx`, `ReportBody.tsx`, `failure.ts`,
  `ProfileRadar.tsx` + `radarGeometry.ts` (FR-2–FR-6, FR-8): every state per ui.md §1, safety block first
  on crisis reports (average inside it, secondary), no levels/radar without an overall (D-2), MI note,
  988 resources on every crisis report, disclaimer, limitations, score-saved line, provenance, ETH-1;
  failure table for all eight reasons plus the reader's refusal; h1 focus on arrival and state change.
- [x] T6 @implementer: Actions (ui.md §3): Export shows the polite "not available yet" notice (report and
  dialog); Leave, the back arrow and router/hardware Back open the leave dialog with a
  `score_record_saved`-aware body; "Start a new practice" goes through the dialog; Try again shows
  pending; Start a new text session goes to the scenario's preparation; failure-card new practice goes
  to the library. Tab bar hidden on the report route, like the session.
- [x] T7 @implementer: Route `/library/report` (`src/app/(student)/library/report.tsx`): no handoff exists
  yet, so it shows "No feedback report is open." Dev/preview-only fixture preview via `?preview=<name>`
  (`src/report/preview.ts`, gated in `src/report/build.ts` on `__DEV__ || EXPO_PUBLIC_REPORT_PREVIEW=1`);
  `metro.config.js` lets Metro read `report/fixtures/v1`. Verified: a default web export bundles no
  fixture; a preview export does. Tests: `tests/report/report-screen.test.tsx`,
  `tests/report/report-production.test.tsx`; route tests in `access*.test.tsx` and `navigation.test.tsx` updated.
- [x] T8 @implementer: FR-7 guard `tests/report/report-privacy.test.tsx`: report files import only display
  packages and use no console, network or storage API; a marker in report text never reaches the
  console; copy module covers every W-number, marks every string's source and has no unused key.
- [x] T10 @implementer (policy review 1): the reader refuses a narrative report whose `score_record_saved`
  differs from "has an overall" (contract §3, D-3). Tests in `tests/report/read-report.test.ts`.
- [x] T11 @implementer (policy review 2): a refused report's card no longer says the conversation was
  cleared (W79 dropped; body is W84 only). Test in `tests/report/report-screen.test.tsx`.
- [x] T12 @implementer (policy review 3): web `beforeunload` guard `src/report/useUnloadGuard(.web).ts`, on
  only while a report with written feedback is open, off on leaving and unmount. Tests:
  `tests/web/report-unload-guard.test.tsx` (real DOM event) and the screen's wiring in `report-screen.test.tsx`.
- [x] T13 @implementer (policy review 4): `tests/report/report-export.test.ts` builds real web exports like
  `tests/bench/bench-export.test.ts`: no fixture signature without the flag or with `0`; all present with
  `EXPO_PUBLIC_REPORT_PREVIEW=1` (positive control). Stale comment in `tests/presentation/fixtures.ts` fixed.
- [x] T14 @implementer (policy review 5): `decisions.ts` flags, both on: `crisisResourcesOnCards` (988
  resources on crisis pending and failed cards, never on refused) and `specificMetSentenceOnlyWhenScored`
  (W18 only in `scored`; new PROPOSED `W18Unscored` elsewhere). Tests in `report-screen.test.tsx`.
- [x] T15 @implementer (QA fidelity 1, 5): keep-your-report card in ink with white words; Export and Leave
  side by side when wide, stacked full width on a phone; "Start a new practice" as a white underlined text
  action; white focus ring on the ink card (new `Button` `onDark` prop and `focusStyles.ringOnDark`). The
  chip carries the check icon.
- [x] T16 @implementer (QA fidelity 2, 6): strengths on sage with the sparkle, next steps on lavender with
  the chevron; a safety failure on rose with a red shield and heading (met: sage with a teal shield); support
  resources on white with a rose edge, a red shield and a red underlined 988 link. New contrast pairs in
  `theme/palette.ts`, all passing `tests/palette.test.ts`.
- [x] T17 @implementer (QA fidelity 3, 4): radar letters A–F in list order and a dot on each level
  (`radarGeometry` gains `labels`); `CategoryRow` becomes a divided-list row, level label kept under the level.
- [x] T18 @implementer (QA fidelity 7, 8): `src/report/StateCards.tsx`: failure card centred on amber (rose
  for conduct) with a shield and full-width buttons; pending with no card, centred under a three-bar mark.
- [x] T19 @implementer (QA fidelity 9, 10): the back arrow is named "Back" with the hint "Asks before you
  leave this report." (W13, PROPOSED); the crisis preview states use the crisis fixture's own conversation.
### Deliverable 2 (2026-12-11, branch feature/38-report-live)

- [x] T20 @implementer (FR-10): reader accepts 1.x and 2.x, each by its own rules; `not_determined` only in
  a 2.x crisis `insufficient_evidence` (with the scenario category abstained) or `narrative_only`; refused
  everywhere else and in any 1.x report. Types in `contract.ts`. Tests first in `read-report.test.ts`.
- [x] T21 @implementer (FR-12): `tests/report/contract-conformance.test.ts` reads every file under
  `report/fixtures/v1|v2` (reports accepted; the history fixture skipped) and every report-level case under
  `report/validation-cases/v1|v2/invalid` (refused). Cases the reader rightly can't judge (history, rubric
  text it doesn't own) are listed in the test with a one-line reason each, never silently skipped. Fix the
  reader where a case it should refuse passes.
- [x] T22 @implementer (FR-11): render `not_determined` in crisis `insufficient_evidence` and `narrative_only`
  with ux-language-advocate's PROPOSED strings in `copy.ts`; 988 resources and ETH-1 kept; previews for the
  three v2-only fixtures (metro watchFolders for `report/fixtures/v2`). Screen tests.
- [x] T23 @implementer (FR-13): `specs/38-report-screen/integration/` harness: a Python script that drives
  the real `cst_grading` producer with the test fakes (no network) to emit one report per reachable state,
  under production defaults and with an injected test approval, then a Node check that runs the client
  reader over each and prints state → accepted/refused, numbers shown yes/no. Output recorded in
  verification.md. No generated report is committed.
- [x] T24 @qa: AC5/AC6 evidence, captures of the three `not_determined`/v2 states, axe, the demo GIF.

- [ ] T9 @qa: Web/iOS/Android captures of every state from the preview (AC1), axe pass on the web report,
  focus and screen-reader order checks (safety heading before the average, AC3), leave dialog variants,
  and the demo GIF.
