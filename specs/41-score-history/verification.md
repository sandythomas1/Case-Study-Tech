# #41 Score history screen — verification

Branch `feature/41-score-history`, from `dev`. The placeholder at `/history` becomes the real screen
(US-09, SDD Figure 8, captures 25 and 26). It reads `GET /v1/scores`, the `cst.history` document of
report contract v1 §7 that the accounts service builds from the #40 score records. All data here is
synthetic: the contract fixture `report/fixtures/v1/history.json` and a mocked accounts service.

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC1 Only the signed-in student's scores are shown | The app asks for `/v1/scores` with the signed-in student's token and names no student, so the server picks the records from the token (#40, `services/accounts` `GET /v1/scores`). `tests/history/history-screen.test.tsx` "asks the accounts service for the signed-in student's own history". The browser check `e2e/41-score-history.spec.ts` AC1 records exactly one call, `GET /v1/scores` as account "a", and shows a's six sessions. Capture: `screenshots/41-history-desktop.png` |
| AC2 The empty state appears only with zero scores (both cases tested) | `history-screen.test.tsx` "shows the empty card, and no list, when there are no scores" and "never shows the empty card when there are scores" (one entry). A failed or unreadable answer shows an error with Try again, never the empty card (RISK-05). Browser: AC2 (account "b", no scores) and "a failed read shows an error, never the empty card, and recovers". Captures: `screenshots/41-history-empty-desktop.png`, `screenshots/41-history-error-desktop.png` |
| AC3 No session content or replay is available | Each row shows the session number, scenario name, safety result (crisis only), overall score and six category levels. The only buttons are the row toggles, Start a new practice and the tabs (`history-screen.test.tsx` "offers only the row toggles…"). The parser refuses any field outside contract §7, so a transcript or quote can't reach the screen (`tests/history/history-parse.test.ts` "an unknown field"). Browser AC3 reads the whole page: no date, time, percent, replay, transcript or quote. Capture: `screenshots/41-history-mobile.png` |

### Policy decisions (owner, 2026-10-31)

| Decision | Evidence |
|---|---|
| A crisis attempt shows its safety result before its numbers (REP-4) | `history-screen.test.tsx` "shows a crisis attempt's safety result before its numbers" and "reads the safety result before the score to a screen reader". The parser refuses a crisis entry without a safety result, and a safety result on another scenario. Browser AC3 checks the order in the "not demonstrated" row |
| Newest first by the server time; the date is never shown (REP-5) | `history-parse.test.ts` "puts the newest first whatever order arrives". `history-screen.test.tsx` "shows each session newest first" and "shows no date, no percent and no conversation" |
| Overall 1.0 to 5.0 with one decimal, never a percent (SCO-9) | The screen shows the server's `overall.display` as "x / 5". The parser refuses two decimals and a percent. `history-screen.test.tsx` "shows the overall score with one decimal, out of 5" |

## Design notes

- **Strict reading.** One malformed entry makes the whole answer unreadable, and the student sees
  the error state. A partial list could hide a crisis entry or a newer session. The server already
  drops records that fail its own check (#40), so this only fires on a contract break.
- **Synthetic data.** A deploy build refuses a history marked `synthetic: true`, as it does a
  report (contract §2). The accounts service always sends `false`.
- **No comparison or progress claim.** The owner kept D-5's default on 2026-12-13 (records keep no
  provenance), so every comparison is `unknown` (contract §7 "Comparison"). The screen lists scores
  and makes no "improved" claim.
- **Scenario names** come from the library (`GET /v1/scenarios`), best effort. If that read fails,
  the rows show the scores without a scenario name.

## Wording

Taken from captures 25 and 26: the eyebrow, title, intro, "Session N", "Overall score", "x / 5",
"Only overall and category scores are kept.", the empty card and "Browse scenarios". Reused from the
report: the scenario name, the safety results and "Start a new practice" (W3, W15, W16, W63).

**Proposed, waiting for owner approval** (not in the captures):

- Loading: "Loading your scores…"
- Error: "We couldn't load your score history." / "Please try again. If it keeps happening, check
  your internet connection." / "Try again"
- Screen reader: each row reads "Session 3, Crisis-risk scenario with Riley, Safety requirement not
  demonstrated, Overall score 2.1 out of 5", and the screen announces how many sessions loaded.

## Checks

CHECKS_PLACEHOLDER

## Not covered here

- Live data: grading writes no score record until #47 turns numbers on and the owner sets
  `score_records_enabled` (#40). Until then a real account shows the empty card.
- Native iOS and Android were not run on a device. The screen uses the same components as Library
  and the report, and the Jest suite renders it with the native renderer.
