# Live-demo runbook (#186)
Branch: feature/186-live-demo-runbook · Lead run: 2026-12-09 · Status: building
Intent: docs/runbooks/live-demo.md brings the dev web app to a demo-ready state with an owner-approved synthetic student; a pre-flight script fails clearly when the session service or Gemini is unreachable; the dry run is in two passes (now, and after grading merges).
Change surfaces: docs, ops tooling (stdlib script using the operator's gcloud token).
Likely touch points: docs/runbooks/live-demo.md, scripts/demo_preflight.py, scripts/ci/tests/test_demo_preflight.py, docs/CI.md (test listing).
Coordination: none. #35/#36 (Codex) are in services/grading; #47 is in calibration/.
