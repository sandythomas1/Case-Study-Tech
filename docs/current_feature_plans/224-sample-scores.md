# #224 Labeled sample scores in score history
Branch: feature/224-sample-scores · Lead run: 2026-12-14 overnight · Status: complete (owner chose A on 2026-12-14; policy re-review PASS WITH FINDINGS, all lead-fixable findings fixed)
Intent: demo student's history shows sample entries labeled "Sample · not a real session"; no other account sees them; cleanup returns the empty state; runbook §6 seed + cleanup steps.
Change surfaces: score record format (`sample: true`), cst.history 1.1.0, accounts `/v1/scores`, grading operator tool, history screen label, runbook.
Likely touch points: services/grading/cst_grading/{ports,score_store}.py, services/grading/tools/sample_scores.py, services/accounts/cst_accounts/domain.py, apps/student/src/history/*, report/report-contract.v1.md, scripts/ci/check_report_contract.py, docs/runbooks/live-demo.md, docs/ARCHITECTURE.md
Coordination: stacked on #41 (PR #225); no other active plan touches history or score records.
