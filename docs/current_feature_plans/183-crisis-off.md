# Crisis-risk scenario off for the MVP (#183)
Branch: feature/183-crisis-off · Lead run: 2026-12-09 00:19 (overnight) · Status: ready
Intent: library serves routine_intake + resistant_client only; crisis_risk start is the unreleased 404; crisis code and tests stay; web library shows two cards.
Change surfaces: scenario config, session tests, persona harness default, docs.
Likely touch points: services/session/cst_session/scenarios/configs/crisis_risk.toml, services/session/tests/, services/session/harness/run.py, READMEs.
Coordination: #36 (Codex, services/grading) and #44 (Gemini, voice recovery) don't touch scenarios; #186 (live-demo runbook) is blocked by this.
