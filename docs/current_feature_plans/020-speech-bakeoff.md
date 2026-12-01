# Speech provider bake-off and ADR (#20)
Branch: feature/20-speech-bakeoff · Lead run: 2026-12-01 · Status: PR-A open (#157); PR-B after owner O1–O9
Intent: choose the speech provider on measured evidence. ACs: Google + Deepgram pass the #64 contract tests; ≥30-turn device + web p50/p95 against PA-2; the ADR names the choice, its terms status and the CD-1 alternate; the owner approves it.
Change surfaces: speech adapters, possibly a voice-turn route and transport (OQ-01), Terraform IAM/APIs/secret import, a client benchmark harness.
Likely touch points: services/session/cst_session/{speech/adapters,bench,gcp_auth.py,lifecycle.py,main.py,api.py,content_free_log.py}, services/accounts/cst_accounts/content_free_log.py, services/session/scripts/make_bench_clips.py, infra/session-grading, infra/gateway.yaml.template, scripts/ci, .github/workflows, apps/student/src/bench + (student)/_layout.tsx, docs/decisions, docs/ARCHITECTURE.md.
Coordination: none. No other active plans.
