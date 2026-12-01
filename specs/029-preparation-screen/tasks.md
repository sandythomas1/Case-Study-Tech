# Tasks: #29 Preparation screen
Status: done (T1–T8 done; owner decisions D-8 = A, C-1 = A, start hint, button layout and SES-1 inline starts on 2026-11-30)

- [x] T1 @implementer: `src/preparation/startGate.ts`, a pure start gate (R5), with unit tests for every combination.
- [x] T2 @implementer: `src/preparation/copy.ts`, the Fig. 4 words (R3, R6) and the "scenario isn't available" state (R1).
- [x] T3 @implementer: the connectivity seam: a `useConnectivity()` hook behind a provider/context, the web implementation (navigator.onLine plus events), and a fake for tests (R6, R8 web half).
- [x] T4 @implementer: `PreparationScreen`: route param, load/error/not-found/left states, header, objective card, setup panel, content notice, opt-in checkbox, offline banner with Retry (R1–R4, R6). No format choice and no start controls (D-8).
- [x] T5 @implementer: component tests for T4 (AC1, the opt-in reset, offline banner wording) plus web axe/keyboard checks.
- [x] T6 @implementer (D-8 = A): two start buttons, no radios, wired to the gate; in-memory hand-off to #32 (R7); AC2/AC3 component tests on the real buttons.
- [x] T7 @implementer (C-1 = A): native connectivity with expo-network (R8).
- [x] T8 @qa: verification.md, screenshots, Playwright demo GIF (after T6/T7).
