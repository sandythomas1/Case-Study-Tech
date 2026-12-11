# Build log: 186-live-demo-runbook (#186)

## Phase 0: Intake (2026-12-09, `/build continue building milestone 3`)

- #47 still waits on the owner's card review (REVIEW-SHEET.md blank). #35 and #36 are with Codex. #38's
  deliverable 2 waits on #35. The only startable Milestone 3 Issue is #186 (Ready, HR Reviewed, Deep review).
- The 047 build-log update was committed locally on feature/47 (d433ede, not pushed) so the branch could change.
- Gates: 0 (CLAUDE.md/.claude match origin/dev), 2 (HR Reviewed), 3 (Ready), 4 (#183 closed) passed. Gate 5
  raised scope questions: most Update #3 demo steps aren't merged; `/health` never touches Gemini; the
  library needs an approved student's token; staging is 14 commits behind dev.
- Owner (AskUserQuestion, 2026-12-09), verbatim:
  - Dry run → "Runbook now, partial dry run (Recommended)"
  - Pre-flight → "Read-only model lookup (Recommended)"
  - Account → "New throwaway synthetic account (Recommended)"
- Branch `feature/186-live-demo-runbook` from origin/dev (9e6282d).

## Phase 1: Frame and route

- Spec: `spec.md`. Surfaces: docs (runbook) and ops tooling (a standard-library script that uses the
  operator's gcloud token). No service, contract, rules, UI or student data change.
- Roster:
  - Lead implements (one doc and one small script with tests, following `check_health.py`).
  - security-reviewer (audit): the script handles the owner's access token and makes outbound calls; I
    want independent proof the token can't print or leak to another host.
  - Skipped: architect (no structural change; the owner chose no new endpoint), ux (no app change),
    domain-expert (no domain rules), policy-reviewer (no service, contract, data, scores or access code
    change; the runbook's AGT-6 step goes to the owner's Deep review), qa-tester (the dry run needs the
    owner's sign-in, and the Lead records the script's transcript evidence itself).

## Phase 4: Implement (Lead)

- Live probes (status codes only): the publisher-model lookup `v1beta1/publishers/google/models/{model}`
  on `aiplatform.us.rep.googleapis.com` gives 200 with the owner's login plus `x-goog-user-project`, 403
  without that header, 401 with no token or a bad token, and 404 for an unknown model. The project-scoped
  `v1/projects/.../publishers/...` GET is 404, so it isn't usable. The gateway gives 503 on
  `/v1/sessions/health` for about 13 s from a cold start, then 200, so the script retries 5xx and no answer.
- `scripts/demo_preflight.py` (stdlib, like `check_health.py`): 5 fixed checks, 4 tries on no answer or a 5xx,
  4xx final, the token sent only to the Agent Platform host, redirects never followed
  (`add_unredirected_header` plus a no-redirect opener), bodies never read. A test pins the model to
  `persona_model` in main.tf. 33 tests; ruff and mypy --strict clean; scripts/ci 348 tests OK.
- Live run: 5/5 PASS.
- Found (L1, in the runbook): the deployed web build has no live voice (no `EXPO_PUBLIC_VOICE_DEMO`), so
  #44 is a backup-slide step. The report screen shows "No feedback report is open" until #35 hands it a report.
- `docs/runbooks/live-demo.md` written. The UI labels were checked against `access/copy.ts` and `session/copy.ts`.

## Phase 5: Verify

- Dispatch: security-reviewer (audit). Routing: the script handles the owner's gcloud access token and
  calls the network; I want independent proof that the token can't be printed, logged or sent to another host.
- security-reviewer DONE: FINDINGS, none blocking. Five LOW items, all fixed (the cwd `gcloud` lookup,
  HTTPException, 2SV for the demo account, approval off camera, terminal hygiene). One accepted (the
  ValueError guard). See `review.md`.
- AC3 evidence: `unreachable.py` points one host at a closed local port, so the failure comes from the real
  network path. Transcript GIF recorded by `demo-recording.py` (4.9 MB); frames checked. The recorder
  failed twice on its own assertions (wrapped lines, a dotted module path) and was fixed: L0.
- Checks: 36 tests in the module, the scripts/ci suite at 351 OK, synthetic-fixture check passed,
  ruff and mypy --strict clean.
- AC1 pass 1 needs the owner: promote dev → staging (staging is 14 commits behind), then create and
  approve the demo account. Then the Lead records the dry run over CDP on the owner's signed-in Chrome.

## Phase 6: Ship (partial)

- Owner (AskUserQuestion, 2026-12-09), verbatim: "Draft PR into dev now (Recommended)". The dry-run
  evidence goes into the same PR, which is then marked ready.
