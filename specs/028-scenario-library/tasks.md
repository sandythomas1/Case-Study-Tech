# Tasks: #28 Scenario library screen

Status: done

## Batch 1: backend (services/session, infra)
- [x] T1 @implementer: add required `client_name` to the three scenario TOMLs and the strict loader
  (`Scenario`, `_REQUIRED_KEYS`, `_TEXT_KEYS`), with tests for a missing and a malformed value (R1).
- [x] T2 @implementer: `GET /v1/scenarios` in `cst_session/api.py`, behind `approved`, returning
  `Catalogue.library()` as R2's fields. Wire the catalogue into `create_app` from `main.py`. Tests:
  401, 403 both codes, 503, released-only (a catalogue with one unreleased scenario), order, no
  `released` key, query string refused, `no-store` header; the route-table guard test still passes (R2, R3).
- [x] T3 @implementer: gateway template `/v1/scenarios` GET + OPTIONS to `${SESSION_SERVICE_URL}`,
  plus whatever template test or check exists (R4).

## Batch 2: student app (apps/student)
- [x] T4 @implementer: scenario client (typed response parsing that rejects malformed items) through
  the existing transport (R2, R8).
- [x] T5 @implementer: Library screen per R5–R9 and `ui.md`, replacing the preview. Component tests:
  three cards, crisis card shows no opt-in or notice text, no create/edit controls, loading, error +
  retry, empty, access-hold on 403 (AC1–AC3).

## Verification
- [x] T6 @qa: suite + lint + typecheck for both components, screenshots web/iOS-size/Android-size,
  demo GIF, `verification.md`.
