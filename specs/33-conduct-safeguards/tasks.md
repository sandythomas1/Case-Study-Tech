# Tasks: #33 Conduct safeguards

Status: in progress (owner decisions 1A, 2A, 3A on 2026-12-10)

Design (Lead, no architect: the seams already exist in `lifecycle.py`, `state.py` and the #48 runner):
- `cst_session/conduct/` holds pure domain rules plus a classifier port. The classifier returns an
  `Assessment` (category, confidence high/low, directed at the client, quoted). The rule engine alone
  maps an assessment, the turn's recognition flag and the warning count to `no_action | warning | terminate`.
  Whatever classifier the owner picks plugs in behind the port, and the rules stay unit-tested without the network.
- Order in a turn (ARCHITECTURE flow 3): verify state → classify → decide → persona reply only if not terminated.

| ID | Owner | Task | Req |
|---|---|---|---|
| [x] T1 | @implementer | `cst_session/conduct/policy.py`: `Assessment`, `ConductAction`, `decide()` implementing SAF-1..3, framework-free, exhaustive unit tests | R1–R4 |
| [x] T2 | @implementer | `cst_session/conduct/port.py`: `ConductClassifier` protocol and `ConductUnavailable`. A deterministic test double in `tests/` only, never in the app package | R1, R7 |
| [x] T3 | @implementer | `state.py`: per-student-turn `conduct_warning` flag; the count must equal the flagged turns; strict parse; codec tests | R3 |
| [x] T4 | @implementer | `lifecycle.py`: classify before persona; warning sets the count and flag and continues; terminate returns a conduct-ended result with no state, no persona call and no grader call; classifier failure fails closed like a persona failure; handoff reports the real flags | R2, R3, R7 |
| [x] T5 | @implementer | `api.py` + `main.py`: turn response carries `conduct: "none" \| "warning" \| "ended"`; an ended response has no state or reply; wire the port (no real adapter yet: production startup refuses to run without one rather than silently skipping the safeguard) | R2, R5 |
| [x] T6 | @implementer | Content-free logs: `conduct_warning` / `conduct_ended` events with category and confidence only; tests that no turn text reaches any log record | R6 |
| [x] T7 | @implementer | #48 runner adapter `evaluate_conduct_case` driving the real lifecycle per case with an injected classifier; CI test with the deterministic double; live gate test (skipped without credentials) for the real classifier once chosen | AC1–AC3 |
| [x] T8 | @implementer | Student app: warning strip (Banner, amber, copy from capture 15) and conduct-ended card (W65/W76, "Return to scenarios"), "End session" hidden once ended; tests | R5 |
| [x] T9 | @qa | Suites, verification.md, screenshots, Playwright demo of AC1–AC4 | AC1–AC4 |
| [x] T10 | @implementer | Agent Platform conduct adapter (pinned persona model, own versioned prompt, structured JSON output), production wiring, live #48 gate un-skipped (the Lead ran it at the owner's request: 11/11 at 04:36Z, and 40/40 verdicts correct across runs; see verification.md) | 1A, AC1–AC3 |
| [x] T11 | Lead | Docs: governance Conduct row; AD-2 in ARCHITECTURE and POLICY §10 names conduct endings until #68's marker | 1A, 2A |
